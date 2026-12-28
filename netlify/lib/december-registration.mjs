// Keep the initial request immutable. Additional selections are append-only,
// so concurrent submissions cannot overwrite an earlier activity.
const activityKey = activity => activity.split(' · ').slice(0, 2).join(' · ');
const mergeActivities = activities => [...new Map(activities.map(activity => [activityKey(activity), activity])).values()];

export async function readRegistration(store, proof) {
  const initial = await store.get('inscricoes/' + proof, {type: 'json', consistency: 'strong'});
  if (!initial?.reference) return null;
  const {blobs} = await store.list({prefix: 'acrescimos/' + proof + '/'});
  const additions = (await Promise.all(blobs.map(blob => store.get(blob.key, {type: 'json', consistency: 'strong'}))))
    .filter(item => item?.reference === initial.reference)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  let record = {...initial, atividades: mergeActivities(initial.atividades || [])};
  for (const item of additions) {
    record = {...record,
      atividades: mergeActivities([...record.atividades, ...item.atividades]),
      filme_cinema: item.filme_cinema || record.filme_cinema,
      updatedAt: item.createdAt};
  }
  return record;
}

export async function saveRegistration(store, proof, candidate) {
  let existing = await readRegistration(store, proof);
  if (!existing) {
    const written = await store.setJSON('inscricoes/' + proof, candidate, {onlyIfNew: true});
    if (written.modified) {
      const saved = await readRegistration(store, proof);
      if (saved?.reference !== candidate.reference) throw Error('Persistência não verificada');
      return {record: saved, created: true, updated: false};
    }
    // Another request created the participant while this one was being saved.
    existing = await readRegistration(store, proof);
    if (!existing) throw Error('Pedido inicial não verificado');
  }
  const previous = new Map(existing.atividades.map(activity => [activityKey(activity), activity]));
  const additions = candidate.atividades.filter(activity => previous.get(activityKey(activity)) !== activity);
  const film = candidate.filme_cinema && candidate.filme_cinema !== 'Por escolher'
    && candidate.filme_cinema !== existing.filme_cinema ? candidate.filme_cinema : null;
  if (!additions.length && !film) return {record: existing, created: false, updated: false};

  const id = crypto.randomUUID();
  const amendment = {id, reference: existing.reference, atividades: additions,
    filme_cinema: film, createdAt: new Date().toISOString()};
  const key = 'acrescimos/' + proof + '/' + id;
  const written = await store.setJSON(key, amendment, {onlyIfNew: true});
  const saved = await store.get(key, {type: 'json', consistency: 'strong'});
  if (!written.modified || saved?.id !== id) throw Error('Novas escolhas não verificadas');
  // The persisted amendment itself proves this request was saved, even when
  // another concurrent amendment has not appeared in the listing yet.
  const record = await readRegistration(store, proof);
  record.atividades = mergeActivities([...record.atividades, ...additions]);
  if (film) record.filme_cinema = film;
  return {record, created: false, updated: true};
}
