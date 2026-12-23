// Shared storage for the hub. The private code after # in the link is checked by the
// database on every read and write; nothing about the trip is kept in this repository.
{
const URL_='https://zmkbjjgscesskcfwbdlp.supabase.co/rest/v1/rpc/',KEY='sb_publishable_xN2DXNaOWeOt3LbNGsQYTw_Joh2tWm9';
const m=/^#([A-Za-z0-9]{20,64})(\/|$)/.exec(location.hash);
let code=m?m[1]:'';
try{if(code)localStorage.setItem('hub-code',code);else code=localStorage.getItem('hub-code')||''}catch{}
if(code){window.HUB_PRE=code+'/';
 if(!m||!m[2])history.replaceState(null,'','#'+code+'/'+(m?'':location.hash.slice(1)))}

const call=async(fn,body)=>{
 let r;try{r=await fetch(URL_+fn,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({k:code,...body})})}
 catch{throw {code:'unavailable'}}
 if(r.ok)return r.status===204?null:r.json();
 const e=await r.json().catch(()=>({}));
 throw {code:e.message==='bad_key'?'revoked':e.message==='full'?'quota_exceeded':['bad_request','not_allowed','missing'].includes(e.message)?'invalid_argument':'unavailable'}};

let version=0,role=null,docs={},subs=[],busy=null,again=false;
const snap=c=>({docs:Object.entries(docs[c]||{}).map(([id,d])=>({id,exists:true,data:()=>d})),metadata:{fromCache:false}});
async function pull(){
 const s=await call('hub_read',{since:version});role=s.role;
 if(!s.docs)return;
 const old=docs,first=!version;version=s.version;docs={};
 for(const x of s.docs)(docs[x.c]??={})[x.i]=x.d;
 for(const [c,next] of subs)if(first||JSON.stringify(old[c]||{})!==JSON.stringify(docs[c]||{}))next(snap(c))}
// one read at a time; a request made during a read runs once more after it
const sync=()=>busy?(again=true,busy):busy=(async()=>{try{do{again=false;await pull()}while(again)}finally{busy=null}})();
const write=async(op,p,d)=>{const [c,i]=p.split('/');await call('hub_write',{op,c,i,...(d?{d}:{})});sync().catch(()=>{})};
const doc=p=>({set:d=>write('set',p,d),update:d=>write('update',p,d),delete:()=>write('delete',p)});
const db={doc,collection:c=>({
 add:d=>doc(c+'/'+crypto.randomUUID()).set(d),
 onSnapshot:next=>{subs.push([c,next]);if(version)setTimeout(()=>next(snap(c)))}})};
const user={can:async()=>true,isOwner:async()=>role==='owner'};

let start;
const ready=()=>start??=(async()=>{
 if(!code)return false;
 for(let n=0;;n++)try{await sync();break}catch(e){if(e.code==='revoked')return false;await new Promise(r=>setTimeout(r,Math.min(2000*(n+1),15000)))}
 setInterval(()=>{if(!document.hidden)sync().catch(()=>{})},10000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync().catch(()=>{})});
 return true})();
window.claude={use:async n=>await ready()?(n==='db'?db:n==='user'?user:null):null};
}
addEventListener('hashchange',()=>{const n=/^#([A-Za-z0-9]{20,64})(\/|$)/.exec(location.hash);if(n&&window.HUB_PRE!==n[1]+'/')location.reload()});
