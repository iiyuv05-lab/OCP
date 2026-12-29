// 제주 라이프 한림 웹 게임판: 파일을 내주고, 같은 방 번호끼리 자리와 놀이 상태를 이어 줌
// 아무것도 저장하지 않음. 켜기: npm install && npm start  (주소는 http://localhost:8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';
const PORT=+process.env.PORT||8080;
const MAX={room:+process.env.ROOM_MAX||6,rooms:500,ip:12,bytes:6000,rate:45};
const TYPE={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.mp3':'audio/mpeg','.woff2':'font/woff2'},ZIP=/\.(html|js|css|json)$/;
// ---------- 파일
// game.pack: 앞 4바이트는 목록 길이, 다음은 목록(이름, 시작, 길이), 그 뒤가 파일들
const PK=fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'game.pack')),HL=PK.readUInt32BE(0),BASE=4+HL,LIST=new Map(JSON.parse(PK.subarray(4,BASE)).map(([n,o,l])=>[n,[o,l]])),VER=createHash('sha1').update(PK).digest('hex').slice(0,10);
const cache=new Map();
function file(p){let f=cache.get(p);if(f)return f;const e=LIST.get(p);if(!e)return null;const b=PK.subarray(BASE+e[0],BASE+e[0]+e[1]);f={b,z:ZIP.test(p)?zlib.gzipSync(b,{level:9}):null,t:TYPE[path.extname(p)]||'application/octet-stream',e:`"${VER}-${e[0].toString(36)}"`};cache.set(p,f);return f}
// 연결 확인: 같은 방에 두 사람이 들어온 것처럼 이어 보고, 서로의 말이 닿는지 봄
const CHECK=`<!doctype html><meta name=viewport content="width=device-width"><title>연결 확인</title><body style="font:18px/1.6 sans-serif;padding:24px"><h1 style="font-size:24px">제주 라이프 한림 연결 확인</h1><p id=o>확인하는 중</p><script>
const u=(location.protocol=='https:'?'wss://':'ws://')+location.host+'/ws?room=check'+Math.random().toString(36).slice(2,7),o=document.getElementById('o'),t=Date.now(),a=new WebSocket(u);let ok=0;
a.onopen=()=>{a.send(JSON.stringify({n:'가'}));const b=new WebSocket(u);b.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='s'&&m.l.length&&m.l[0][1].n=='가')b.send(JSON.stringify({n:'나'}))}};
a.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='u'&&m.d.n=='나'){ok=1;o.textContent='방 연결이 잘 돼요. 둘이 서로를 봤어요('+(Date.now()-t)+'ms)';a.close()}};
setTimeout(()=>{if(!ok)o.textContent='방 연결이 안 돼요'},9000)<\/script>`;
const srv=http.createServer((q,r)=>{
  if(q.url=='/healthz'){r.writeHead(200);return r.end('ok')}
  if(q.url=='/check'){r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return r.end(CHECK)}
  if(q.method!='GET'&&q.method!='HEAD'){r.writeHead(405);return r.end()}
  let p;try{p=decodeURIComponent(q.url.split('?')[0])}catch{r.writeHead(400);return r.end()}
  if(p.endsWith('/'))p+='index.html';
  const f=file(path.posix.normalize(p).replace(/^\/+/,''));
  if(!f){r.writeHead(404,{'content-type':'text/plain; charset=utf-8'});return r.end('없는 파일이에요')}
  const H={'content-type':f.t,etag:f.e,'cache-control':'no-cache','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
  if(q.headers['if-none-match']==f.e){r.writeHead(304,H);return r.end()}
  const z=f.z&&/\bgzip\b/.test(q.headers['accept-encoding']||'');if(z)H['content-encoding']='gzip';const b=z?f.z:f.b;H['content-length']=b.length;
  // 노래 이어 받기
  const m=/^bytes=(\d*)-(\d*)$/.exec(q.headers.range||'');if(m&&!z){const s=m[1]?+m[1]:Math.max(0,b.length-+m[2]),e=m[1]&&m[2]?Math.min(+m[2],b.length-1):b.length-1;if(s<=e&&s<b.length){r.writeHead(206,{...H,'content-range':`bytes ${s}-${e}/${b.length}`,'content-length':e-s+1,'accept-ranges':'bytes'});return r.end(q.method=='HEAD'?undefined:b.subarray(s,e+1))}}
  r.writeHead(200,H);r.end(q.method=='HEAD'?undefined:b);
});
// ---------- 방
const rooms=new Map(),ips=new Map();let nid=1;
const wss=new WebSocketServer({noServer:true,maxPayload:MAX.bytes,perMessageDeflate:false});
srv.on('upgrade',(q,s,h)=>{
  const u=new URL(q.url,'http://x'),room=(u.searchParams.get('room')||'').toLowerCase();
  const o=q.headers.origin;let same=true;try{same=!o||[q.headers.host,q.headers['x-forwarded-host']].includes(new URL(o).host)}catch{same=false}
  if(u.pathname!='/ws'||!/^[a-z0-9]{4,12}$/.test(room)||!same){s.write('HTTP/1.1 400 Bad Request\r\n\r\n');return s.destroy()}
  const ip=(q.headers['x-forwarded-for']||'').split(',')[0].trim()||q.socket.remoteAddress;
  if((ips.get(ip)||0)>=MAX.ip||(!rooms.has(room)&&rooms.size>=MAX.rooms)){s.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');return s.destroy()}
  wss.handleUpgrade(q,s,h,w=>join(w,room,ip));
});
const send=(w,o)=>{if(w.readyState==1&&w.bufferedAmount<262144)w.send(o)};
function join(w,room,ip){
  let R=rooms.get(room);if(!R)rooms.set(room,R=new Map());
  if(R.size>=MAX.room){send(w,'{"t":"full"}');return w.close(4001,'full')}
  const id='p'+(nid++).toString(36);ips.set(ip,(ips.get(ip)||0)+1);const me={w,d:null};
  send(w,JSON.stringify({t:'s',l:[...R].filter(([,v])=>v.d).map(([k,v])=>[k,v.d])}));R.set(id,me);
  let n=0,t0=Date.now();w.alive=true;w.on('pong',()=>{w.alive=true});
  w.on('message',(b,bin)=>{if(bin)return;const t=Date.now();if(t-t0>1000){t0=t;n=0}if(++n>MAX.rate)return;let d;try{d=JSON.parse(b)}catch{return}if(!d||typeof d!='object'||Array.isArray(d))return;me.d=d;const m=JSON.stringify({t:'u',i:id,d});for(const[k,v]of R)if(k!=id)send(v.w,m)});
  const out=()=>{if(R.get(id)!==me)return;R.delete(id);const c=(ips.get(ip)||1)-1;c>0?ips.set(ip,c):ips.delete(ip);const m=JSON.stringify({t:'x',i:id});for(const v of R.values())send(v.w,m);if(!R.size&&rooms.get(room)===R)rooms.delete(room)};
  w.on('close',out);w.on('error',()=>{try{w.terminate()}catch{}out()});
}
setInterval(()=>{for(const w of wss.clients){if(!w.alive){w.terminate();continue}w.alive=false;w.ping()}},25000).unref();
srv.listen(PORT,()=>console.log(`제주 라이프 한림: http://localhost:${PORT}`));
