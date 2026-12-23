import {getStore} from '@netlify/blobs';

const storage=()=>getStore({name:'adhfi-atividades-natal-2026',region:'eu-central-1',consistency:'strong'});
const options=new Set([
'21/12 · Luzes de Natal · 5 €','22/12 · Jogos de tabuleiro · Grátis',
'23/12 · Wonderland · 5 €','28/12 · UBBO · Pista de gelo com apoio de rena e rampa de gelo · 17 €',
'29/12 · Cinema · Valor por confirmar','29/12 · Cinema · 15 € · filme e pipocas','30/12 · Planetário - Fantasma do Universo · 8 €']);
const clean=(x,n=160)=>String(x??'').trim().replace(/\s+/g,' ').slice(0,n);
const norm=x=>clean(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const answer=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
async function digest(s){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function forwardToForms(r,url){
 const f=new URLSearchParams({'form-name':'atividades-dezembro-2026',origem:'adhfi',participante:r.participante,responsavel:r.responsavel,email:r.email,telefone:r.telefone,dados:'sim','bot-field':'',referencia:r.reference,filme_cinema:r.filme_cinema||''});
 for(const a of r.atividades)f.append('atividades',a);
 try{
 const response=await fetch(new URL('/atividades/dezembro/inscricao-recebida/',url),{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:f.toString(),signal:AbortSignal.timeout(6000)});
 if(!response.ok)console.error('Netlify Forms secondary copy failed',response.status);
 }catch(e){console.error('Netlify Forms secondary copy failed',String(e).slice(0,100));}
}
export default async function handler(req){
 const url=new URL(req.url);
 if(req.method==='GET'){
  const ref=clean(url.searchParams.get('ref'),32),proof=clean(url.searchParams.get('proof'),64);
  if(!/^NAT26-[A-F0-9]{8}$/.test(ref)||!/^[a-f0-9]{64}$/.test(proof))return answer({verified:false},400);
  try{const item=await storage().get('inscricoes/'+proof,{type:'json',consistency:'strong'});return item?.reference===ref?answer({verified:true,reference:ref}):answer({verified:false},404);}
  catch{return answer({verified:false},503);}
 }
 if(req.method!=='POST')return answer({error:'Método não permitido.'},405);
 const origin=req.headers.get('origin');
 if(origin&&origin!==url.origin)return answer({error:'Origem inválida.'},403);
 if(Number(req.headers.get('content-length')||0)>10000)return answer({error:'Pedido demasiado grande.'},413);
 let input;try{input=await req.json();}catch{return answer({error:'Dados inválidos.'},400);}
 if(clean(input?.['bot-field']))return answer({error:'Não foi possível validar o envio. Contacta a ADHFI.'},422);
 const participant=clean(input?.participante),guardian=clean(input?.responsavel),email=clean(input?.email,254).toLowerCase(),phone=clean(input?.telefone,25);
 const activities=Array.isArray(input?.atividades)?[...new Set(input.atividades.map(x=>clean(x,180)))]:[];
 const isCinema=activities.some(a=>a.startsWith('29/12 · Cinema'));
 const cinemaFilm=clean(input?.filme_cinema,80);
 const allowedFilms=new Set(['Angry Birds','Hexe – Reino da Magia']);
 const legacyCinema=activities.includes('29/12 · Cinema · Valor por confirmar');
 if(isCinema&&!legacyCinema&&!allowedFilms.has(cinemaFilm))return answer({error:'Escolhe Angry Birds ou Hexe – Reino da Magia para o Cinema.'},422);
 if(!isCinema&&cinemaFilm)return answer({error:'A escolha do filme exige selecionar a atividade Cinema.'},422);
 if(participant.length<2||guardian.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||phone.replace(/\D/g,'').length<9||!activities.length||activities.some(x=>!options.has(x))||input?.dados!=='sim'){
  return answer({error:'Confirma os dados da família, as atividades e a autorização.'},422);
 }
 try{
 const proof=await digest('Natal 2026|'+norm(email)+'|'+norm(participant));
 const key='inscricoes/'+proof,store=storage();
 const existing=await store.get(key,{type:'json',consistency:'strong'});
 if(existing?.reference)return answer({ok:true,reference:existing.reference,proof,alreadyRegistered:true});
 const reference='NAT26-'+crypto.randomUUID().slice(0,8).toUpperCase();
 const record={participant:participant,participante:participant,responsavel:guardian,email,telefone:phone,atividades:activities,filme_cinema:isCinema?(allowedFilms.has(cinemaFilm)?cinemaFilm:'Por escolher'):null,reference,createdAt:new Date().toISOString(),status:'Pedido recebido, vaga por confirmar'};
 const written=await store.setJSON(key,record,{onlyIfNew:true});
 const saved=await store.get(key,{type:'json',consistency:'strong'});
 if(!saved?.reference||saved.participante!==participant)throw Error('Persistência não verificada');
 if(written.modified)await forwardToForms(record,req.url);
 return answer({ok:true,reference:saved.reference,proof,alreadyRegistered:!written.modified});
 }catch(e){console.error('Christmas registration persistence failure',String(e).slice(0,150));return answer({error:'Não foi possível confirmar a gravação. Contacta a ADHFI antes de repetires.'},503);}
}
export const config={path:'/api/atividades-dezembro',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:20}};
