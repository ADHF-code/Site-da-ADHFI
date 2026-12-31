import {getStore} from '@netlify/blobs';
import {saveRegistration} from '../lib/december-registration.mjs';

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
 const f=new URLSearchParams({'form-name':'atividades-dezembro-2026',origem:'adhfi',participante:r.participante,responsavel:r.responsavel,email:r.email,telefone:r.telefone,dados:'sim','bot-field':'',referencia:r.reference,filme_cinema:r.filme_cinema||'',tipo_pedido:r.tipo_pedido||'inscricao'});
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
 return answer({ok:false,error:'As inscrições nas atividades de dezembro de 2026 estão encerradas.'},410);
}
export const config={path:'/api/atividades-dezembro',rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:20}};
