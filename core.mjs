// 제주 라이프 한림 웹 게임판: 파일을 내주고, 같은 방 번호끼리 자리와 놀이 상태를 이어 줌
// 아무것도 저장하지 않음. server.mjs(지킴이)가 켜 줌. 켜기: npm install && npm start  (주소는 http://localhost:8080)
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
const HERE=process.env.APP_DIR||path.dirname(fileURLToPath(import.meta.url));
function open(pk,meta,from){const base=4+pk.readUInt32BE(0),L=JSON.parse(pk.subarray(4,base));for(const[n,o,l]of L)if(typeof n!='string'||!(o>=0)||!(l>=0)||base+o+l>pk.length)throw new Error('묶음이 깨졌어요');const list=new Map(L.map(([n,o,l])=>[n,[o,l]]));if(!list.has('index.html'))throw new Error('첫 쪽이 없어요');return{pk,base,list,ver:createHash('sha1').update(pk).digest('hex').slice(0,10),cache:new Map(),n:meta.n,at:meta.at,from}}
let G;{let m={n:0,at:''};try{m=JSON.parse(fs.readFileSync(path.join(HERE,'game.json')))}catch{}G=open(fs.readFileSync(path.join(HERE,'game.pack')),m,'함께 올린 판')}
function file(p){const g=G;let f=g.cache.get(p);if(f)return f;const e=g.list.get(p);if(!e)return null;const b=g.pk.subarray(g.base+e[0],g.base+e[0]+e[1]);f={b,z:ZIP.test(p)?zlib.gzipSync(b,{level:9}):null,t:TYPE[path.extname(p)]||'application/octet-stream',e:`"${g.ver}-${e[0].toString(36)}"`};g.cache.set(p,f);return f}
// ---------- 새 판 받기
// 이 저장소의 정해진 가지에 더 높은 번호의 묶음이 올라오면 스스로 받아 바꿈. 여기서는 게임 파일만 받음. 서버 코드는 지킴이가 받음
// 크기와 지문(sha256)이 맞지 않거나 받다가 끊기면 쓰던 판을 그대로 씀. 끄려면 환경 변수 PULL_FROM=off
const SRC=process.env.PULL_FROM||'https://raw.githubusercontent.com/iiyuv05-lab/OCP/jeju-life-web',SRV=2,BIG=60e6,EVERY=+process.env.PULL_EVERY||18e4,pull={t:0,s:'아직'};
async function grab(u,max){const r=await fetch(u,{signal:AbortSignal.timeout(6e4),redirect:'error',headers:{'cache-control':'no-cache'}});if(!r.ok)throw new Error('응답 '+r.status);const C=[];let n=0;for await(const c of r.body){n+=c.length;if(n>max)throw new Error('너무 커요');C.push(c)}return Buffer.concat(C)}
async function fresh(){if(SRC=='off'||pull.on)return;pull.on=1;try{const m=JSON.parse(await grab(SRC+'/game.json?'+Math.floor(Date.now()/EVERY),4e3));
  if(!Number.isSafeInteger(m.n)||!/^[0-9a-f]{64}$/.test(m.sha256)||!(m.bytes>0&&m.bytes<BIG))throw new Error('안내가 이상해요');
  if(m.n<=G.n)pull.s='최신';else if(m.srv>SRV)pull.s='서버를 새로 올려야 해요';else{const b=await grab(SRC+'/game.pack?'+m.n,m.bytes);if(b.length!=m.bytes||createHash('sha256').update(b).digest('hex')!=m.sha256)throw new Error('지문이 달라요');G=open(b,{n:m.n,at:String(m.at||'').slice(0,40)},'받아 온 판');pull.s='새로 받음';console.log(`새 판 ${m.n}`);for(const w of wss.clients)send(w,JSON.stringify({t:'v',n:m.n}))}}catch(e){pull.s='못 받음: '+(e?.message||e)}pull.on=0;pull.t=Date.now()}
// 연결 확인: 같은 방에 두 사람이 들어온 것처럼 이어 보고, 서로의 말이 닿는지 봄
const CHECK=`<!doctype html><meta name=viewport content="width=device-width"><title>연결 확인</title><body style="font:18px/1.6 sans-serif;padding:24px"><h1 style="font-size:24px">제주 라이프 한림 연결 확인</h1><p id=o>확인하는 중</p><p id=v></p><script>
fetch('/version').then(r=>r.json()).then(v=>{document.getElementById('v').textContent='지금 판 '+v.n+' ('+v.at+'), '+v.from+'. 새 판 확인: '+v.pull});
const u=(location.protocol=='https:'?'wss://':'ws://')+location.host+'/ws?room=check'+Math.random().toString(36).slice(2,7),o=document.getElementById('o'),t=Date.now(),a=new WebSocket(u);let ok=0;
a.onopen=()=>{a.send(JSON.stringify({n:'가'}));const b=new WebSocket(u);b.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='s'&&m.l.length&&m.l[0][1].n=='가')b.send(JSON.stringify({n:'나'}))}};
a.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='u'&&m.d.n=='나'){ok=1;o.textContent='방 연결이 잘 돼요. 둘이 서로를 봤어요('+(Date.now()-t)+'ms)';a.close()}};
setTimeout(()=>{if(!ok)o.textContent='방 연결이 안 돼요'},9000)<\/script>`;
const srv=http.createServer((q,r)=>{
  if(q.url=='/healthz'){r.writeHead(200);return r.end('ok')}
  if(q.url=='/version'){r.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});return r.end(JSON.stringify({n:G.n,at:G.at,from:G.from,files:G.list.size,server:SRV,code:(process.env.CODE_SHA||'').slice(0,8),pull:pull.s,checked:pull.t?new Date(pull.t).toISOString():null}))}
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
  send(w,JSON.stringify({t:'s',n:G.n,l:[...R].filter(([,v])=>v.d).map(([k,v])=>[k,v.d])}));R.set(id,me);
  let n=0,t0=Date.now();w.alive=true;w.on('pong',()=>{w.alive=true});
  w.on('message',(b,bin)=>{if(bin)return;const t=Date.now();if(t-t0>1000){t0=t;n=0}if(++n>MAX.rate)return;let d;try{d=JSON.parse(b)}catch{return}if(!d||typeof d!='object'||Array.isArray(d))return;me.d=d;const m=JSON.stringify({t:'u',i:id,d});for(const[k,v]of R)if(k!=id)send(v.w,m)});
  const out=()=>{if(R.get(id)!==me)return;R.delete(id);const c=(ips.get(ip)||1)-1;c>0?ips.set(ip,c):ips.delete(ip);const m=JSON.stringify({t:'x',i:id});for(const v of R.values())send(v.w,m);if(!R.size&&rooms.get(room)===R)rooms.delete(room)};
  w.on('close',out);w.on('error',()=>{try{w.terminate()}catch{}out()});
}
setInterval(()=>{for(const w of wss.clients){if(!w.alive){w.terminate();continue}w.alive=false;w.ping()}},25000).unref();
// 막 깨어났을 때는 새 판을 먼저 받아 보고 문을 엶(길어도 12초). 옛 판과 새 판의 파일이 섞이지 않게
await Promise.race([fresh(),new Promise(f=>setTimeout(f,12e3))]);
srv.listen(PORT,()=>{console.log(`제주 라이프 한림: http://localhost:${PORT}`);process.send?.({t:'up'})});
setInterval(fresh,EVERY).unref();
// 지킴이에게 지금 몇 명인지 알려 줌. 지킴이가 사라지면 함께 꺼짐
process.on('message',m=>{if(m?.t=='n')process.send({t:'n',n:wss.clients.size})});
process.on('disconnect',()=>process.exit());
process.on('SIGTERM',()=>{for(const w of wss.clients)w.close(1012,'새 서버');srv.close(()=>process.exit());setTimeout(()=>process.exit(),1500).unref()});
