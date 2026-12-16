import {getStore} from '@netlify/blobs';
import service from '../board.cjs';

function reply(data,status = 200) {
  return Response.json(data, {status, headers:{'Cache-Control':'private, no-store'}});
}

export default async function handler(request) {
  if (request.method !== 'POST') return reply({error:'Use POST.'},405);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({error:'Expected JSON.'},415);
  if (Number(request.headers.get('content-length')) > 32768) return reply({error:'Round too long.'},413);
  try {
    const body = await request.text();
    if (body.length > 32768) return reply({error:'Round too long.'},413);
    const input = JSON.parse(body);
    const store = getStore({name:'fallphabet-az-v1', consistency:'strong'});
    return reply(await service.board(store,input,new Date().toISOString().slice(0,10)));
  } catch (err) {
    if (err instanceof SyntaxError) return reply({error:'Invalid request.'},400);
    if (err instanceof service.BoardError) return reply({error:err.message},err.status);
    console.error('Standings storage failed',err.name,err.status);
    return reply({error:'The leaderboard is unavailable. Try again shortly.'},503);
  }
}
