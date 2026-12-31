// 제주 라이프 웹 게임판: 파일을 내주고, 같은 방 번호끼리 자리와 놀이 상태를 이어 줌
// 서버에는 아무것도 남기지 않음. server.mjs(지킴이)가 켜 줌. 켜기: npm install && npm start  (주소는 http://localhost:8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {createHash,randomBytes,hkdfSync,createCipheriv,createDecipheriv} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';
const PORT=+process.env.PORT||8080;
const MAX={room:+process.env.ROOM_MAX||6,plaza:12,rooms:500,ip:12,bytes:6000,rate:45};
const TYPE={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.mp3':'audio/mpeg','.woff2':'font/woff2','.webmanifest':'application/manifest+json; charset=utf-8'},ZIP=/\.(html|js|css|json|webmanifest)$/;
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
async function fresh(){if(SRC=='off'||pull.on)return;pull.on=1;try{const m=JSON.parse(await grab(SRC+'/game.json?'+(pull.bad?Date.now():Math.floor(Date.now()/EVERY)),4e3));
  if(!Number.isSafeInteger(m.n)||!/^[0-9a-f]{64}$/.test(m.sha256)||!(m.bytes>0&&m.bytes<BIG))throw new Error('안내가 이상해요');
  if(m.n<=G.n)pull.s='최신';else if(m.srv>SRV)pull.s='서버를 새로 올려야 해요';else{const b=await grab(SRC+'/'+(/^game-\d{6,12}\.pack$/.test(m.pack||'')?m.pack:'game.pack')+'?'+m.n+(pull.bad?'.'+Date.now():''),m.bytes);if(b.length!=m.bytes||createHash('sha256').update(b).digest('hex')!=m.sha256)throw new Error('지문이 달라요');G=open(b,{n:m.n,at:String(m.at||'').slice(0,40)},'받아 온 판');pull.s='새로 받음';console.log(`새 판 ${m.n}`);for(const w of wss.clients)send(w,JSON.stringify({t:'v',n:m.n}))}pull.bad=0}catch(e){pull.s='못 받음: '+(e?.message||e);pull.bad=(pull.bad||0)+1;if(pull.bad<12)setTimeout(fresh,Math.min(6e4,1500*pull.bad**1.6)).unref()}pull.on=0;pull.t=Date.now()}
// 연결 확인: 같은 방에 두 사람이 들어온 것처럼 이어 보고, 서로의 말이 닿는지 봄
const CHECK=`<!doctype html><meta name=viewport content="width=device-width"><title>연결 확인</title><body style="font:18px/1.6 sans-serif;padding:24px"><h1 style="font-size:24px">제주 라이프 연결 확인</h1><p id=o>확인하는 중</p><p id=v></p><script>
fetch('/version').then(r=>r.json()).then(v=>{document.getElementById('v').textContent='지금 판 '+v.n+' ('+v.at+'), '+v.from+'. 새 판 확인: '+v.pull});
const u=(location.protocol=='https:'?'wss://':'ws://')+location.host+'/ws?room=check'+Math.random().toString(36).slice(2,7),o=document.getElementById('o'),t=Date.now(),a=new WebSocket(u);let ok=0;
a.onopen=()=>{a.send(JSON.stringify({n:'가'}));const b=new WebSocket(u);b.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='s'&&m.l.length&&m.l[0][1].n=='가')b.send(JSON.stringify({n:'나'}))}};
a.onmessage=e=>{const m=JSON.parse(e.data);if(m.t=='u'&&m.d.n=='나'){ok=1;o.textContent='방 연결이 잘 돼요. 둘이 서로를 봤어요('+(Date.now()-t)+'ms)';a.close()}};
setTimeout(()=>{if(!ok)o.textContent='방 연결이 안 돼요'},9000)<\/script>`;
// ---------- 계정
// 저장소를 따로 두지 않음. 구글로 로그인하면 기록은 그 사람 구글 드라이브의 ‘앱 전용 칸’(이 게임만 볼 수 있음)에 둠
// 받는 것: 구글이 준 이름과 식별 번호뿐. 이메일은 청하지 않음. 이어 주는 열쇠는 암호로 잠가 그 사람 브라우저의 쿠키에만 둠
// 켜기: Render 환경 변수 AUTH_GOOGLE_CLIENT_ID, AUTH_GOOGLE_CLIENT_SECRET. 돌아올 주소는 https://<주소>/api/auth/callback/google
// 네이버와 Apple은 자리만 있음. 기록 둘 곳이 정해지면 이어 붙임
const E=process.env,GID=E.AUTH_GOOGLE_CLIENT_ID||'',GSEC=E.AUTH_GOOGLE_CLIENT_SECRET||'',TB=E.NODE_ENV=='test'?E.AUTH_TEST_BASE||'':'';
const GU={auth:TB?TB+'/auth':'https://accounts.google.com/o/oauth2/v2/auth',token:TB?TB+'/token':'https://oauth2.googleapis.com/token',revoke:TB?TB+'/revoke':'https://oauth2.googleapis.com/revoke',drive:TB||'https://www.googleapis.com'};
const DSC='https://www.googleapis.com/auth/drive.appdata',SAVE='jeju-life.json',DAY=864e5,BODY=3e5;
const KEY=GSEC?Buffer.from(hkdfSync('sha256',E.AUTH_SECRET||GSEC,'jeju-life','cookie-v1',32)):null;
const seal=o=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',KEY,iv),b=Buffer.concat([c.update(JSON.stringify(o)),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64url')};
const unseal=s=>{try{const b=Buffer.from(s,'base64url'),d=createDecipheriv('aes-256-gcm',KEY,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]))}catch{return null}};
const cookies=q=>Object.fromEntries((q.headers.cookie||'').split(';').map(c=>{const i=c.indexOf('=');return[c.slice(0,i).trim(),c.slice(i+1).trim()]}));
const ck=(n,v,age)=>`${n}=${v}; Path=/api; Max-Age=${age}; HttpOnly; SameSite=Lax${TB?'':'; Secure'}`;
const home=q=>TB?`http://${q.headers.host}`:'https://'+(q.headers['x-forwarded-host']||q.headers.host);
const J=(r,c,o,h={})=>{r.writeHead(c,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...h});r.end(JSON.stringify(o))};
const go=(r,u,c)=>{r.writeHead(302,{location:u,'cache-control':'no-store','referrer-policy':'no-referrer',...(c?{'set-cookie':c}:{})});r.end()};
const body=(q,max)=>new Promise((ok,no)=>{const C=[];let n=0;q.on('data',c=>{n+=c.length;if(n>max){no(new Error('big'));q.destroy()}else C.push(c)});q.on('end',()=>ok(Buffer.concat(C)));q.on('error',no)});
// 같은 화면에서 온 것만 받음
const mine=q=>{const s=q.headers['sec-fetch-site'];if(s&&s!='same-origin')return false;const o=q.headers.origin;try{return!!o&&[q.headers.host,q.headers['x-forwarded-host']].includes(new URL(o).host)}catch{return false}};
const form=o=>({method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(o),signal:AbortSignal.timeout(15e3)});
const acc=new Map();// 짧은 접근 열쇠는 기억에만(한 시간)
async function access(s){const k=createHash('sha256').update(s.r).digest('base64url'),a=acc.get(k);if(a&&a.x>Date.now()+6e4)return a.t;const r=await fetch(GU.token,form({client_id:GID,client_secret:GSEC,refresh_token:s.r,grant_type:'refresh_token'}));if(!r.ok){const e=new Error('signed_out');e.code=r.status<500?401:502;throw e}const j=await r.json();if(acc.size>500)acc.clear();acc.set(k,{t:j.access_token,x:Date.now()+(j.expires_in||3600)*1e3});return j.access_token}
async function drive(s,p,o={}){const t=await access(s),r=await fetch(GU.drive+p,{...o,headers:{authorization:'Bearer '+t,...o.headers},signal:AbortSignal.timeout(2e4)});if(!r.ok){const e=new Error('drive '+r.status);e.code=r.status==401||r.status==403?403:502;throw e}return r}
const find=async s=>(await(await drive(s,`/drive/v3/files?spaces=appDataFolder&fields=files(id,modifiedTime)&q=${encodeURIComponent(`name='${SAVE}'`)}&orderBy=modifiedTime%20desc&pageSize=1`)).json()).files?.[0];
// 다른 기기로 옮기기: 번호 여덟 자리. 10분 안에 한 번만 꺼낼 수 있고 기억에만 있음
const said=[],HOOK=/^https:\/\//.test(process.env.SAY_WEBHOOK||'')?process.env.SAY_WEBHOOK:'',KD={idea:'건의',fix:'고칠 것',stop:'멈춤, 튕김',good:'좋았던 점'};
// 게임에서 온 건의: 서버 기록(Render의 Logs)에 한 줄로 남기고, SAY_WEBHOOK(디스코드, 슬랙, 구글 챗)이 있으면 알림도 보냄. 주소(IP)와 이름은 남기지 않음
const say=async v=>{const S=(x,n)=>String(x??'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').slice(0,n),c=v.c&&typeof v.c=='object'?v.c:null,m={id:S(v.id,24),k:KD[v.k]?v.k:'idea',t:S(v.t,600).trim()};if(m.t.length<2||!/^[a-z0-9]{6,24}$/.test(m.id))throw Object.assign(new Error('bad'),{code:400});if(said.includes(m.id))return;if(c)m.c={at:S(c.at,40),xy:S(c.xy,40),scr:S(c.scr,40),ua:S(c.ua,30),low:c.low?1:0,lv:+c.lv||0,err:(Array.isArray(c.err)?c.err:[]).slice(0,5).map(e=>S(e,160))};if(HOOK){const tx=`[제주 라이프] ${KD[m.k]}\n${m.t}`+(m.c?`\n(${[m.c.at,m.c.scr,m.c.ua,...m.c.err].filter(Boolean).join(', ')})`:''),dc=/discord(app)?\.com$/.test(new URL(HOOK).hostname);const r=await fetch(HOOK,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(dc?{content:tx.slice(0,1900),allowed_mentions:{parse:[]}}:{text:tx}),signal:AbortSignal.timeout(8e3)}).catch(()=>null);if(!r?.ok)console.log('건의 알림을 못 보냄')}console.log('건의 '+JSON.stringify(m));said.push(m.id);if(said.length>500)said.shift()};
const moves=new Map(),hits=new Map(),AL='ABCDEFGHJKMNPQRSTUVWXYZ23456789';setInterval(()=>{const n=Date.now();for(const[k,v]of moves)if(v.x<n)moves.delete(k);for(const[k,v]of hits)if(v.t<n-6e4)hits.delete(k)},3e4).unref();
const many=(q,max)=>{const ip=(q.headers['x-forwarded-for']||'').split(',')[0].trim()||q.socket.remoteAddress,h=hits.get(ip)||{t:Date.now(),n:0};if(Date.now()-h.t>6e4){h.t=Date.now();h.n=0}h.n++;hits.set(ip,h);return h.n>max};
// 제주 소식: 언론사가 내놓은 RSS에서 제목, 주소, 때만 받아 20분 동안 다시 씀. 본문과 사진은 받지 않음
const FEED=[['제주의소리','https://cdn.jejusori.net/rss/gn_rss_allArticle.xml','www.jejusori.net'],['뉴스제주','https://cdn.newsjeju.net/rss/gn_rss_allArticle.xml','www.newsjeju.net'],['헤드라인제주','https://cdn.headlinejeju.co.kr/rss/gn_rss_allArticle.xml','www.headlinejeju.co.kr']],nws={at:0,l:[],p:null};
export const rss=(x,s,host)=>{const o=[],ent=t=>t.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;|&#34;/g,'"').replace(/&#0?39;|&apos;/g,"'").replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/[\u0000-\u001f<>]/g,' ').replace(/\s+/g,' ').trim(),g=(b,t)=>(new RegExp('<'+t+'[^>]*>([\\s\\S]*?)</'+t+'>').exec(b)||[])[1]||'';for(const m of x.matchAll(/<item[\s>][\s\S]*?<\/item>/g)){if(o.length>=16)break;const t=ent(g(m[0],'title')),d=Date.parse(ent(g(m[0],'pubDate')).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/,'$1T$2+09:00'));let u;try{u=new URL(ent(g(m[0],'link')))}catch{continue}if(!t||!d||d>Date.now()+36e5||u.hostname.replace(/^www\./,'')!=host.replace(/^www\./,'')||/부고|\[인사|\[포토|광고|운세/.test(t))continue;u.protocol='https:';o.push({t:t.slice(0,90),u:u.href,s,d})}return o};
const news=()=>nws.p||(nws.p=(async()=>{const R=await Promise.allSettled(FEED.map(async([s,u,ho])=>{const a=await fetch(u,{signal:AbortSignal.timeout(9000),headers:{accept:'application/rss+xml, application/xml'}});if(!a.ok)throw 0;const b=await a.text();return rss(b.slice(0,6e5),s,ho)}));const L=R.flatMap(q=>q.value||[]).sort((a,b)=>b.d-a.d),k=new Set();if(L.length)nws.l=L.filter(q=>{const n=q.t.replace(/\W|_/g,'').slice(0,14)||q.t.replace(/\s/g,'').slice(0,14);if(k.has(n))return false;k.add(n);return true}).slice(0,30);nws.at=Date.now();nws.p=null})());
// 화면 주석: 모두가 보고, Claude가 /api/notes에서 읽음. 서버에는 데이터베이스가 없어 파일과 접속한 사람들의 기기에 나눠 두고, 비면 되돌려 받음
const NF=path.join(process.env.TMPDIR||'/tmp','jeju-notes.json'),nt={l:new Map(),x:new Set()};try{const j=JSON.parse(fs.readFileSync(NF));for(const n of j.l)nt.l.set(n.id,n);for(const i of j.x)nt.x.add(i)}catch{}
let ntT=0;const ntSave=()=>{clearTimeout(ntT);ntT=setTimeout(()=>fs.writeFile(NF,JSON.stringify({l:[...nt.l.values()],x:[...nt.x]}),()=>{}),800)};
export const note=(v,o)=>{const S=(x,n)=>String(x??'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').slice(0,n),N=(x,a,b)=>typeof x=='number'&&isFinite(x)?Math.max(a,Math.min(b,x)):0;if(!v||typeof v!='object'||!/^[a-z0-9]{8,20}$/.test(v.id||''))return null;const t=S(v.t,400).trim();if(!t)return null;return{id:v.id,t,n:S(v.n,12)||'이웃',k:['fix','idea','good'].includes(v.k)?v.k:'fix',s:S(v.s,60),w:S(v.w,60),p:S(v.p,220),e:S(v.e,60),x:N(v.x,0,1),y:N(v.y,0,1),...(Array.isArray(v.g)?{g:v.g.slice(0,2).map(n=>Math.round(N(n,-9e3,9e3)))}:{}),vw:N(v.vw,0,9e3)|0,vh:N(v.vh,0,9e3)|0,v:N(v.v,0,999)|0,d:Math.min(Date.now()+6e4,N(v.d,1.7e12,4e12)),o:o||S(v.o,24)}};
const notes=b=>{const me=/^[a-z0-9]{20,40}$/.test(b.k||'')?createHash('sha256').update('note|'+b.k).digest('hex').slice(0,16):'';if(b.del){const n=nt.l.get(b.del);if(n&&n.o==me&&me){nt.l.delete(n.id);nt.x.add(n.id)}else if(!n&&/^[a-z0-9]{8,20}$/.test(b.del))nt.x.add(b.del)}for(const i of(Array.isArray(b.x)?b.x:[]).slice(0,60))if(/^[a-z0-9]{8,20}$/.test(i)&&!nt.l.has(i))nt.x.add(i);const my=new Set(Array.isArray(b.my)?b.my:(b.l||[]).map(n=>n?.id));for(const v of(Array.isArray(b.l)?b.l:[]).slice(0,40)){const n=note(v,my.has(v?.id)?me:'');if(!n||nt.x.has(n.id)||nt.l.has(n.id))continue;nt.l.set(n.id,n);if(nt.l.size>500)nt.l.delete(nt.l.keys().next().value)}while(nt.x.size>400)nt.x.delete(nt.x.values().next().value);ntSave()};
const ntOut=()=>({l:[...nt.l.values()].sort((a,b)=>b.d-a.d),x:[...nt.x]});
// ---------- 실시간 값
// 서버가 받아 두고 게임은 /api/live 만 읽음. 찾는 사람이 있을 때만 받으므로 잠든 서버를 깨우지 않음. 기억에만 두고, 잠들었다 깨면 처음부터 다시 받음
// 값마다 ob(잰 때)와 got(받은 때)를 함께 줌. st: ok 새 값, old 오래된 값(잰 때를 꼭 보여 줌), none 없음(d는 비움. 지어낸 값을 주지 않음)
// 끄기: 환경 변수 LIVE=off. 출처를 늘릴 때는 LV에 한 칸을 더함. 키가 드는 출처의 키는 환경 변수에만 둠
const LVT=E.NODE_ENV=='test'?E.LIVE_TEST_BASE||'':'',KT=1852/3600,num=(v,a,b)=>typeof v=='number'&&isFinite(v)&&v>=a&&v<=b?v:null;
// 제주공항 관측 전문(METAR). 미국 기상청 항공기상센터가 다시 내주는 공개 자료, 키 없음. 보통 한 시간에 한 번, 날씨가 급히 바뀌면 더 자주 나옴
export const metar=j=>{const L=(Array.isArray(j)?j:[]).filter(m=>m?.icaoId=='RKPC'&&num(m.obsTime,1.7e9,4e9)&&m.obsTime*1e3<Date.now()+6e5).sort((a,b)=>b.obsTime-a.obsTime),m=L[0];if(!m)return null;const w=num(m.wspd,0,200),g=num(m.wgst,0,250),x=String(m.wxString||'').toUpperCase(),v=/^\d+\+$/.test(m.visib)?1e4:num(+m.visib,0,99)==null||m.visib==null||m.visib===''?null:Math.min(1e4,Math.round(+m.visib*1609/100)*100);
  return{ob:m.obsTime*1e3,d:{t:num(m.temp,-40,50),wd:num(m.wdir,0,360),ws:w==null?null:Math.round(w*KT*10)/10,wg:g==null?null:Math.round(g*KT*10)/10,vis:v,rain:/RA|DZ/.test(x)?1:0,snow:/SN|SG|PL/.test(x)?1:0,ts:/TS/.test(x)?1:0,shear:/\bWS (ALL RWY|R(WY)?\d\d)/.test(m.rawOb||'')?1:0}}};
const LV={apt:{n:'제주공항 관측',src:'제주공항 METAR, NOAA/NWS Aviation Weather Center',u:'https://aviationweather.gov/api/data/metar?ids=RKPC&format=json&hours=3',parse:metar,every:6e5,ok:1e2*6e4,old:3*36e5}};
for(const k in LV)Object.assign(LV[k],{v:null,got:0,next:0,bad:0,p:null});
const lvPull=k=>{const s=LV[k];return s.p||(s.p=(async()=>{try{const r=await fetch(LVT?LVT+'/'+k:s.u,{signal:AbortSignal.timeout(8e3),redirect:'error',headers:{accept:'application/json','user-agent':'game-weather-cache/1.0'}});if(!r.ok)throw new Error('응답 '+r.status);const b=await r.text();if(b.length>2e5)throw new Error('너무 커요');const v=s.parse(JSON.parse(b));if(!v)throw new Error('값이 비었어요');if(!s.v||v.ob>=s.v.ob)s.v=v;s.got=Date.now();s.bad=0;s.next=s.got+s.every}catch(e){s.bad++;s.next=Date.now()+Math.min(18e5,6e4*2**Math.min(5,s.bad));if(s.bad==1||s.bad%10==0)console.log(`실시간 ${k} 못 받음(${s.bad}번째): ${e?.message||e}`)}finally{s.p=null}})())};
const live=async()=>{if(E.LIVE=='off')return{now:Date.now(),v:{}};const K=Object.keys(LV),W=K.filter(k=>Date.now()>=LV[k].next).map(k=>{const s=LV[k],p=lvPull(k);return s.v&&Date.now()-s.v.ob<s.ok?null:p}).filter(Boolean);if(W.length)await Promise.race([Promise.all(W),new Promise(f=>setTimeout(f,6e3))]);const now=Date.now(),v={};for(const k of K){const s=LV[k],a=s.v?now-s.v.ob:1/0,st=a<s.ok?'ok':a<s.old?'old':'none';v[k]={st,n:s.n,src:s.src,ob:s.v?.ob||null,got:s.got||null,d:st=='none'?null:s.v.d}}return{now,v}};
async function api(q,r){const u=new URL(q.url,'http://x'),p=u.pathname,C=cookies(q),me=KEY&&C.jl_s?unseal(C.jl_s):null,ok=me&&me.x>Date.now()?me:null;try{
  if(p=='/api/notes'&&q.method!='POST')return J(r,200,ntOut());
  if(p=='/api/news'){if(many(q,30))return J(r,429,{e:'many'});if(Date.now()-nws.at>(nws.l.length?12e5:12e4))await news();return J(r,200,{at:nws.at,l:nws.l})}
  if(p=='/api/live'){if(many(q,30))return J(r,429,{e:'many'});return J(r,200,await live())}
  if(p=='/api/auth/providers')return J(r,200,{providers:[{id:'google',enabled:!!(GID&&GSEC)},{id:'naver',enabled:false},{id:'apple',enabled:false}],move:true});
  if(p=='/api/auth/me')return J(r,200,ok?{ok:true,name:ok.n,p:ok.p,save:!!ok.d}:{ok:false});
  if(p=='/api/auth/start/google'){if(!KEY||!GID)return go(r,'/?auth_error=unavailable');const st=randomBytes(18).toString('base64url'),v=randomBytes(32).toString('base64url'),no=randomBytes(18).toString('base64url'),rm=(u.searchParams.get('room')||'').toLowerCase();return go(r,GU.auth+'?'+new URLSearchParams({client_id:GID,redirect_uri:home(q)+'/api/auth/callback/google',response_type:'code',scope:'openid profile '+DSC,access_type:'offline',prompt:'consent',include_granted_scopes:'false',state:st,nonce:no,code_challenge:createHash('sha256').update(v).digest('base64url'),code_challenge_method:'S256'}),ck('jl_o',seal({st,v,no,rm:/^[a-z0-9]{4,12}$/.test(rm)?rm:'',x:Date.now()+6e5}),600))}
  if(p=='/api/auth/callback/google'){const o=KEY&&C.jl_o?unseal(C.jl_o):null,bk=(e,c=[])=>go(r,'/?'+(e?'auth_error='+e:'signed=1')+(o?.rm?'#r-'+o.rm:''),[ck('jl_o','',0),...c]);if(!o||o.x<Date.now()||o.st!=u.searchParams.get('state'))return bk('expired');if(u.searchParams.get('error'))return bk('cancelled');
    const t=await fetch(GU.token,form({client_id:GID,client_secret:GSEC,code:u.searchParams.get('code')||'',code_verifier:o.v,redirect_uri:home(q)+'/api/auth/callback/google',grant_type:'authorization_code'}));if(!t.ok)return bk('provider');const j=await t.json();let c;try{c=JSON.parse(Buffer.from(j.id_token.split('.')[1],'base64url'))}catch{return bk('provider')}
    if(!['https://accounts.google.com','accounts.google.com'].includes(c.iss)||c.aud!=GID||c.exp*1e3<Date.now()||c.nonce!=o.no||!j.refresh_token)return bk('provider');
    return bk('',[ck('jl_s',seal({p:'google',n:String(c.given_name||c.name||'').slice(0,20),u:createHash('sha256').update('google|'+c.sub).digest('base64url').slice(0,22),r:j.refresh_token,d:(j.scope||'').includes(DSC)?1:0,x:Date.now()+90*DAY}),90*86400)])}
  if(q.method=='POST'||q.method=='PUT'){if(!mine(q))return J(r,403,{e:'origin'});
    if(p=='/api/auth/logout')return J(r,200,{ok:true},{'set-cookie':ck('jl_s','',0)});
    // 끊기: 드라이브의 기록을 지우고, 구글에 준 허락도 거둠
    if(p=='/api/auth/leave'){if(!ok)return J(r,401,{e:'signed_out'});if(ok.d)try{const f=await find(ok);if(f)await drive(ok,'/drive/v3/files/'+f.id,{method:'DELETE'})}catch{}await fetch(GU.revoke,form({token:ok.r})).catch(()=>{});return J(r,200,{ok:true},{'set-cookie':ck('jl_s','',0)})}
    if(p=='/api/save'){if(!ok)return J(r,401,{e:'signed_out'});const b=await body(q,BODY);JSON.parse(b);const f=await find(ok);if(f)await drive(ok,`/upload/drive/v3/files/${f.id}?uploadType=media`,{method:'PATCH',headers:{'content-type':'application/json'},body:b});else{const m='jl'+randomBytes(9).toString('hex');await drive(ok,'/upload/drive/v3/files?uploadType=multipart',{method:'POST',headers:{'content-type':'multipart/related; boundary='+m},body:`--${m}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:SAVE,parents:['appDataFolder']})}\r\n--${m}\r\ncontent-type: application/json\r\n\r\n${b}\r\n--${m}--`})}return J(r,200,{ok:true,at:Date.now()})}
    if(p=='/api/say'){if(many(q,8))return J(r,429,{e:'many'});await say(JSON.parse(await body(q,6e3)));return J(r,200,{ok:true})}
    if(p=='/api/notes'){if(many(q,40))return J(r,429,{e:'many'});notes(JSON.parse(await body(q,6e4)));return J(r,200,ntOut())}
    if(p=='/api/move'){if(many(q,8))return J(r,429,{e:'many'});if(moves.size>=300)return J(r,503,{e:'full'});const b=await body(q,1e5);JSON.parse(b);let k;do k=[...randomBytes(8)].map(n=>AL[n%AL.length]).join('');while(moves.has(k));moves.set(k,{b,x:Date.now()+6e5});return J(r,200,{code:k,min:10})}
    return J(r,404,{e:'none'})}
  if(p=='/api/save'){if(!ok)return J(r,401,{e:'signed_out'});const f=await find(ok);if(!f)return J(r,200,{none:true});const b=Buffer.from(await(await drive(ok,`/drive/v3/files/${f.id}?alt=media`)).arrayBuffer());r.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});return r.end(b)}
  const m=/^\/api\/move\/([A-Z2-9]{8})$/.exec(p.toUpperCase().replace('/API/MOVE/','/api/move/'));if(m){if(many(q,12))return J(r,429,{e:'many'});const v=moves.get(m[1]);if(!v||v.x<Date.now())return J(r,404,{e:'none'});moves.delete(m[1]);r.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});return r.end(v.b)}
  return J(r,404,{e:'none'})}catch(e){const c=e.message=='big'?413:e.code||(e instanceof SyntaxError?400:502);if(!r.headersSent)J(r,c,{e:c==401?'signed_out':c==403?'scope':c==413?'big':'later'},c==401?{'set-cookie':ck('jl_s','',0)}:{})}}
const LEGAL={'/privacy':"<!doctype html><html lang=ko><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\"><title>제주 라이프 한림 개인정보처리방침</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:20px;color:#222}h1{font-size:24px}h2{font-size:19px;margin-top:28px}.t{overflow-x:auto}table{border-collapse:collapse;font-size:14px}th,td{border:1px solid #ccc;padding:6px 8px;vertical-align:top;text-align:left}a{color:#0a6}</style><body><h1>제주 라이프 한림 개인정보처리방침</h1><p>강지윤(이하 &#x27;운영자&#x27;)는 웹 게임 &#x27;제주 라이프 한림&#x27;(이하 &#x27;게임&#x27;)을 운영하면서 「개인정보 보호법」에 따라 이용자의 개인정보를 다음과 같이 처리합니다.</p><h2>1. 처리하는 개인정보와 목적</h2><div class=t><table><tr><th>언제</th><th>처리하는 항목</th><th>목적</th><th>보관</th></tr><tr><td>구글로 로그인할 때(선택)</td><td>구글 계정 고유번호를 바꾼 값, 구글 계정의 이름(별명), 구글이 발급한 갱신 토큰</td><td>로그인 유지, 다른 기기에서 기록 잇기</td><td>운영자 서버에 저장하지 않습니다. 암호로 잠근 쿠키에 담아 이용자 브라우저에만 두며, 90일이 지나거나 로그아웃하면 지워집니다</td></tr><tr><td>로그인한 이용자의 게임 기록</td><td>게임 진행 기록(이름, 단계, 게임 속 돈, 도감, 설정 등)</td><td>기록 저장과 잇기</td><td>이용자 본인 구글 드라이브의 이 게임 전용 칸(appDataFolder)에 저장합니다. 운영자 서버에는 남기지 않습니다</td></tr><tr><td>로그인하지 않은 이용자</td><td>게임 진행 기록</td><td>기록 저장</td><td>이용자 브라우저에만 저장합니다</td></tr><tr><td>함께하기(같은 방)</td><td>게임 속 이름, 게임 속 자리와 놀이 상태</td><td>같은 방 친구에게 보여 주기</td><td>접속해 있는 동안만 서버를 거쳐 전달하고 저장하지 않습니다</td></tr><tr><td>기기 옮기기 번호</td><td>게임 진행 기록</td><td>다른 기기로 기록 옮기기</td><td>서버 메모리에 10분 동안만 두고, 한 번 쓰면 지웁니다</td></tr><tr><td>&#x27;개발자에게&#x27; 보내기</td><td>이용자가 적은 글과 게임 상태</td><td>오류 수정과 건의 확인</td><td>운영 기록에 남고, 처리 후 1년 안에 지웁니다</td></tr></table></div><p>운영자는 이메일, 전화번호, 생년월일, 실명을 받지 않습니다. 게임은 구글 드라이브에서 이 게임 전용 칸 밖의 파일을 볼 수 없습니다.</p><h2>2. 만 14세 미만 아동</h2><p>로그인은 만 14세 이상만 이용할 수 있습니다. 만 14세 미만은 로그인 없이 게임을 이용해 주세요. 만 14세 미만 아동의 개인정보가 처리된 것을 알게 되면 바로 지웁니다.</p><h2>3. 제3자 제공</h2><p>운영자는 이용자의 개인정보를 제3자에게 제공하지 않습니다. 법령에 따른 요청이 있을 때는 예외로 합니다.</p><h2>4. 처리 위탁과 국외 이전</h2><div class=t><table><tr><th>받는 곳</th><th>나라</th><th>하는 일</th><th>항목</th><th>기간</th></tr><tr><td>Render Services, Inc.</td><td>서버는 싱가포르, 회사는 미국</td><td>게임 서버 운영</td><td>접속 정보, 로그인 쿠키, 함께하기 정보가 서버를 거쳐 감</td><td>서비스 이용 동안, 저장하지 않음</td></tr><tr><td>Google LLC</td><td>미국 등</td><td>구글 로그인, 구글 드라이브 저장</td><td>구글 계정 식별 정보, 게임 기록</td><td>이용자가 구글에서 지우거나 계정 연결을 끊을 때까지</td></tr></table></div><p>이전은 이용자가 게임에 접속하거나 로그인할 때 인터넷으로 이루어집니다. 국외 이전을 원하지 않으면 로그인하지 않고 이용할 수 있습니다.</p><h2>5. 파기</h2><p>로그아웃하면 로그인 쿠키를 지웁니다. 게임 안 &#x27;계정 끊고 저장한 기록 지우기&#x27;를 누르면 구글 드라이브의 게임 기록을 지우고 구글에 준 권한을 거둡니다. 구글 계정 설정의 &#x27;타사 앱 및 서비스&#x27;에서도 연결을 끊을 수 있습니다.</p><h2>6. 이용자의 권리</h2><p>이용자는 언제든지 자신의 개인정보를 열람, 정정, 삭제하거나 처리 정지를 요구할 수 있습니다. 게임 안 계정 화면에서 바로 하거나 아래 연락처로 요청하면 지체 없이 처리합니다.</p><h2>7. 쿠키</h2><p>게임은 로그인 유지를 위해 쿠키(jl_s)를, 로그인 과정의 보안을 위해 10분짜리 쿠키(jl_o)를 씁니다. 광고나 추적 쿠키는 쓰지 않습니다. 브라우저 설정에서 쿠키를 막을 수 있지만, 그러면 로그인을 쓸 수 없습니다.</p><h2>8. 안전성 확보 조치</h2><p>로그인 쿠키는 AES-256-GCM으로 암호화하고 HTTPS로만 주고받습니다. 운영자 서버에는 개인정보를 저장하지 않으며, 비밀 키는 서버 환경 설정에만 둡니다.</p><h2>9. 개인정보 보호책임자</h2><ul><li>책임자: 강지윤</li><li>연락처: iiyuv05@naver.com</li></ul><p>개인정보 침해에 대한 상담은 개인정보침해신고센터(국번 없이 118), 개인정보 분쟁조정위원회(1833-6972)에도 할 수 있습니다.</p><h2>10. 바뀔 때</h2><p>이 방침이 바뀌면 시행 7일 전에 게임 안에서 알립니다.</p><ul><li>시행일: 2027년 1월 1일</li></ul><p><a href=\"/\">게임으로 돌아가기</a> · <a href=\"/privacy\">개인정보처리방침</a> · <a href=\"/terms\">이용약관</a></p>",'/terms':"<!doctype html><html lang=ko><meta charset=utf-8><meta name=viewport content=\"width=device-width,initial-scale=1\"><title>제주 라이프 한림 이용약관</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:20px;color:#222}h1{font-size:24px}h2{font-size:19px;margin-top:28px}.t{overflow-x:auto}table{border-collapse:collapse;font-size:14px}th,td{border:1px solid #ccc;padding:6px 8px;vertical-align:top;text-align:left}a{color:#0a6}</style><body><h1>제주 라이프 한림 이용약관</h1><h2>1. 목적</h2><p>이 약관은 강지윤(이하 &#x27;운영자&#x27;)가 운영하는 웹 게임 &#x27;제주 라이프 한림&#x27;(이하 &#x27;게임&#x27;)을 이용하는 조건을 정합니다.</p><h2>2. 이용</h2><ul><li>게임은 로그인 없이 누구나 무료로 이용할 수 있습니다.</li><li>구글 로그인은 다른 기기에서 기록을 잇기 위한 선택 기능이며, 만 14세 이상만 이용할 수 있습니다.</li><li>로그인하면 이 약관과 개인정보처리방침에 동의한 것으로 봅니다.</li></ul><h2>3. 게임 기록과 게임 속 재화</h2><ul><li>로그인한 이용자의 기록은 이용자 본인 구글 드라이브의 이 게임 전용 칸에, 로그인하지 않은 이용자의 기록은 이용자 브라우저에 저장됩니다.</li><li>브라우저 정리, 기기 분실, 구글 계정 문제로 생긴 기록 손실은 운영자가 되살려 줄 수 없습니다.</li><li>게임 속 돈과 아이템은 게임 안에서만 쓰며, 현금이나 상품권으로 바꿀 수 없고 다른 사람에게 팔 수 없습니다.</li></ul><h2>4. 함께하기 예절</h2><ul><li>다른 이용자를 괴롭히거나, 불쾌한 이름을 쓰거나, 게임을 고의로 망가뜨리면 이용을 제한할 수 있습니다.</li><li>방 번호를 아는 사람은 누구나 그 방에 들어올 수 있으니, 아는 사람에게만 알려 주세요.</li></ul><h2>5. 서비스 변경과 중단</h2><p>운영자는 게임 내용을 바꾸거나 점검할 수 있고, 운영을 마칠 때는 30일 전에 게임 안에서 알립니다.</p><h2>6. 책임</h2><p>게임은 무료로 있는 그대로 제공됩니다. 운영자는 고의나 중대한 과실이 없는 한 게임 이용으로 생긴 손해를 책임지지 않습니다. 게임 속 날씨와 바다 정보는 놀이용이며, 실제 물놀이나 뱃일 판단에 쓰면 안 됩니다.</p><h2>7. 지도와 자료 출처</h2><p>지도 자료는 © OpenStreetMap 기여자, Overture Maps, Copernicus, 날씨는 Open-Meteo(CC BY 4.0)를 씁니다.</p><h2>8. 문의와 분쟁</h2><ul><li>문의: iiyuv05@naver.com</li><li>이 약관은 대한민국 법을 따릅니다.</li><li>시행일: 2027년 1월 1일</li></ul><p><a href=\"/\">게임으로 돌아가기</a> · <a href=\"/privacy\">개인정보처리방침</a> · <a href=\"/terms\">이용약관</a></p>"};
const srv=http.createServer((q,r)=>{
  if(q.url=='/healthz'){r.writeHead(200);return r.end('ok')}
  if(q.url=='/version'){r.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});return r.end(JSON.stringify({n:G.n,at:G.at,from:G.from,files:G.list.size,server:SRV,code:(process.env.CODE_SHA||'').slice(0,8),pull:pull.s,checked:pull.t?new Date(pull.t).toISOString():null}))}
  // 개인정보처리방침과 이용약관: 구글 로그인 동의 화면과 게임 로그인 창이 이 주소를 가리킴
  {const lp=q.url.split('?')[0];if(lp=='/privacy'||lp=='/terms'){r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'});return r.end(q.method=='HEAD'?undefined:LEGAL[lp])}}
  if(q.url=='/check'){r.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});return r.end(CHECK)}
  if(q.url.startsWith('/api/'))return api(q,r);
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
  if(R.size>=(/^hallim\d$/.test(room)?MAX.plaza:MAX.room)){send(w,'{"t":"full"}');return w.close(4001,'full')}
  const id='p'+(nid++).toString(36);ips.set(ip,(ips.get(ip)||0)+1);const me={w,d:null};
  send(w,JSON.stringify({t:'s',n:G.n,l:[...R].filter(([,v])=>v.d).map(([k,v])=>[k,v.d])}));R.set(id,me);
  let n=0,t0=Date.now();w.alive=true;w.on('pong',()=>{w.alive=true});
  w.on('message',(b,bin)=>{if(bin)return;const t=Date.now();if(t-t0>1000){t0=t;n=0}if(++n>MAX.rate)return;let d;try{d=JSON.parse(b)}catch{return}if(!d||typeof d!='object'||Array.isArray(d))return;me.d=d;const m=JSON.stringify({t:'u',i:id,d});for(const[k,v]of R)if(k!=id)send(v.w,m)});
  const out=()=>{if(R.get(id)!==me)return;R.delete(id);const c=(ips.get(ip)||1)-1;c>0?ips.set(ip,c):ips.delete(ip);const m=JSON.stringify({t:'x',i:id});for(const v of R.values())send(v.w,m);if(!R.size&&rooms.get(room)===R)rooms.delete(room)};
  w.on('close',out);w.on('error',()=>{try{w.terminate()}catch{}out()});
}
setInterval(()=>{for(const w of wss.clients){if(!w.alive){w.terminate();continue}w.alive=false;w.ping()}},25000).unref();
// 막 깨어났을 때는 새 판을 먼저 받아 보고 문을 엶(길어도 20초). 못 받으면 조금씩 띄워 다시 받아 봄. 옛 판과 새 판의 파일이 섞이지 않게
await Promise.race([(async()=>{for(let i=0;i<5;i++){await fresh();if(!pull.bad)return;await new Promise(f=>setTimeout(f,1200))}})(),new Promise(f=>setTimeout(f,2e4))]);
srv.listen(PORT,()=>{console.log(`제주 라이프: http://localhost:${PORT}`);process.send?.({t:'up'})});
setInterval(fresh,EVERY).unref();
// 지킴이에게 지금 몇 명인지 알려 줌. 지킴이가 사라지면 함께 꺼짐
process.on('message',m=>{if(m?.t=='n')process.send({t:'n',n:wss.clients.size})});
process.on('disconnect',()=>process.exit());
process.on('SIGTERM',()=>{for(const w of wss.clients)w.close(1012,'새 서버');srv.close(()=>process.exit());setTimeout(()=>process.exit(),1500).unref()});
