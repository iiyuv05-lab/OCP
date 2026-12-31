// 지킴이: 실제 서버(core.mjs)를 켜고, 저장소의 정해진 가지에 새 서버 코드가 올라오면 스스로 받아 바꿔 켬
// 이 덕분에 게임 파일도 서버 코드도 다시 올리는 단추를 누를 필요가 없음
// 새 코드가 켜지지 않으면 쓰던 코드로 돌아감. 사람이 놀고 있으면 모두 나갈 때까지(길어도 6시간) 기다림
import fs from 'node:fs';
import path from 'node:path';
import {fork} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url)),SRC=process.env.PULL_FROM||'https://raw.githubusercontent.com/iiyuv05-lab/OCP/jeju-life-web',EVERY=+process.env.PULL_EVERY||18e4,WAIT=+process.env.SWAP_WAIT||216e5,UP=+process.env.UP_WAIT||3e4;
const sha=b=>createHash('sha256').update(b).digest('hex'),nap=t=>new Promise(f=>setTimeout(f,t)),RUN=path.join(HERE,'run');
let base={f:path.join(HERE,'core.mjs'),n:0};base.sha=sha(fs.readFileSync(base.f));try{base.n=JSON.parse(fs.readFileSync(path.join(HERE,'game.json'))).n||0}catch{}
let cur=base,kid=null,next=null,nt=0,busy=0,off=0;const bad=new Set();
async function grab(u,max,ms){const r=await fetch(u,{signal:AbortSignal.timeout(ms),redirect:'error',headers:{'cache-control':'no-cache'}});if(!r.ok)throw new Error('응답 '+r.status);const b=Buffer.from(await r.arrayBuffer());if(b.length>max)throw new Error('너무 커요');return b}
async function look(ms=2e4){if(SRC=='off')return null;try{const m=JSON.parse(await grab(SRC+'/game.json?c'+Math.floor(Date.now()/EVERY),4e3,ms)),c=m.code;if(!c||!/^[0-9a-f]{64}$/.test(c.sha256)||!Number.isSafeInteger(m.n)||m.n<=cur.n||c.sha256==cur.sha||bad.has(c.sha256))return null;
  const b=await grab(SRC+'/core.mjs?'+c.sha256.slice(0,12),4e5,ms);if(sha(b)!=c.sha256)throw new Error('지문이 달라요');fs.mkdirSync(RUN,{recursive:true});const f=path.join(RUN,c.sha256.slice(0,16)+'.mjs');fs.writeFileSync(f,b);return{f,sha:c.sha256,n:m.n}}catch(e){console.log('새 서버 코드 못 받음: '+(e?.message||e));return null}}
const ask=()=>new Promise(f=>{const k=kid;if(!k?.connected)return f(0);const g=m=>{if(m?.t=='n'){k.off('message',g);f(m.n)}};k.on('message',g);k.send({t:'n'});setTimeout(()=>{k.off('message',g);f(0)},3e3)});
// 켜기: 정해진 시간 안에 문이 열리면 성공
function start(c){return new Promise(f=>{const k=kid=fork(c.f,[],{env:{...process.env,APP_DIR:HERE,CODE_SHA:c.sha}});let up=0;const t=setTimeout(()=>{if(!up){k.kill('SIGKILL')}},UP);k.on('message',m=>{if(m?.t=='up'){up=1;clearTimeout(t);cur=c;console.log('켜짐 '+c.sha.slice(0,8));f(true)}});k.on('exit',()=>{clearTimeout(t);if(kid!==k||off)return f(false);if(!up)return f(false);console.log('꺼져서 다시 켬');nap(1e3).then(()=>kid===k&&!off&&begin(c))})})}
const stop=()=>new Promise(f=>{const k=kid;kid=null;if(!k||k.exitCode!=null)return f();k.once('exit',f);k.kill('SIGTERM');setTimeout(()=>k.kill('SIGKILL'),4e3).unref()});
async function begin(c){if(await start(c))return;if(off)return;if(c!==base){bad.add(c.sha);const p=c.was||base;console.log('새 코드가 켜지지 않아 되돌림');return begin(p)}await nap(3e3);return begin(base)}
async function tick(){if(busy)return;busy=1;try{const n=await look();if(n&&n.sha!=next?.sha){next=n;nt=Date.now()}if(next&&(await ask()==0||Date.now()-nt>WAIT)){const c={...next,was:cur};next=null;await stop();await begin(c)}}finally{busy=0}}
for(const s of['SIGTERM','SIGINT'])process.on(s,()=>{off=1;stop().then(()=>process.exit())});
busy=1;const first=await look(8e3);await begin(first?{...first,was:base}:base);busy=0;
setInterval(tick,Math.min(EVERY,6e4));
