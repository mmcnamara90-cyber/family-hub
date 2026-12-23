// Shared storage for the hub. The link's private code plus the family password give this
// device a token, which the database checks on every read and write. Nothing about the
// trip is kept in this repository.
{
const URL_='https://zmkbjjgscesskcfwbdlp.supabase.co/rest/v1/rpc/',KEY='sb_publishable_xN2DXNaOWeOt3LbNGsQYTw_Joh2tWm9';
const m=/^#([A-Za-z0-9]{20,64})(\/|$)/.exec(location.hash);
let code=m?m[1]:'';
try{if(code)localStorage.setItem('hub-code',code);else code=localStorage.getItem('hub-code')||''}catch{}
if(code){window.HUB_PRE=code+'/';
 if(!m||!m[2])history.replaceState(null,'','#'+code+'/'+(m?'':location.hash.slice(1)))}

let token='';const TK='hub-token-'+code.slice(0,8);
const keep=t=>{token=t;try{t?localStorage.setItem(TK,t):localStorage.removeItem(TK)}catch{}};
try{token=localStorage.getItem(TK)||''}catch{}

const call=async(fn,body)=>{
 let r;try{r=await fetch(URL_+fn,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify(body)})}
 catch{throw {code:'unavailable'}}
 if(r.ok)return r.status===204?null:r.json();
 const e=await r.json().catch(()=>({}));
 throw {code:e.message==='bad_key'?'revoked':e.message==='full'?'quota_exceeded':['bad_request','not_allowed','missing'].includes(e.message)?'invalid_argument':'unavailable'}};

let version=0,role=null,docs={},subs=[],busy=null,again=false;
const snap=c=>({docs:Object.entries(docs[c]||{}).map(([id,d])=>({id,exists:true,data:()=>d})),metadata:{fromCache:false}});
async function pull(){
 const s=await call('hub_read',{k:token,since:version});role=s.role;
 if(!s.docs)return;
 const old=docs,first=!version;version=s.version;docs={};
 for(const x of s.docs)(docs[x.c]??={})[x.i]=x.d;
 for(const [c,next] of subs)if(first||JSON.stringify(old[c]||{})!==JSON.stringify(docs[c]||{}))next(snap(c))}
// one read at a time; a request made during a read runs once more after it
const sync=()=>busy?(again=true,busy):busy=(async()=>{try{do{again=false;await pull()}while(again)}finally{busy=null}})();
const write=async(op,p,d)=>{const [c,i]=p.split('/');await call('hub_write',{k:token,op,c,i,...(d?{d}:{})});sync().catch(()=>{})};
const doc=p=>({set:d=>write('set',p,d),update:d=>write('update',p,d),delete:()=>write('delete',p)});
const db={doc,collection:c=>({
 add:d=>doc(c+'/'+crypto.randomUUID()).set(d),
 onSnapshot:next=>{subs.push([c,next]);if(version)setTimeout(()=>next(snap(c)))}})};
const user={can:async()=>true,isOwner:async()=>role==='owner'};

// ---- the password screen ----
const loaded=new Promise(r=>document.readyState==='loading'?addEventListener('DOMContentLoaded',r):r());
const SAY={wrong:'That password is not right. Check it and try again.',locked:'Too many wrong tries. Please wait 15 minutes, then try again.',length:'Use at least 8 characters, and no more than 72.',offline:'Could not connect. Check your connection and try again.',not_allowed:'That could not be changed from this device.',match:'The two passwords do not match.'};
const pwField=(id,label,kind)=>`<label for="${id}">${label}<input id="${id}" type="password" autocomplete="${kind}" required maxlength="72"></label>`;
const choose=pwField('p1','New password','new-password')+pwField('p2','Type it again','new-password');
// runs one form until the database accepts it; resolves with the answer
const ask=(form,send)=>new Promise(done=>{form.onsubmit=async e=>{e.preventDefault();e.stopPropagation();
 const say=t=>form.querySelector('[role=alert]').textContent=t,b=form.querySelector('.b'),p2=form.querySelector('#p2');
 if(p2&&p2.value!==form.querySelector('#p1').value)return say(SAY.match);
 b.disabled=true;say('');let a;try{a=await send(form.querySelector('#p1').value)}catch{a={error:'offline'}}
 b.disabled=false;if(a.error)say(SAY[a.error]||SAY.offline);else done(a)}});
async function unlock(){
 let a;for(let n=0;;n++)try{a=await call('hub_login',{link:code});break}catch{await new Promise(r=>setTimeout(r,Math.min(2000*(n+1),15000)))}
 if(a.error==='bad_link')return false;
 await loaded;document.body.classList.add('locked');window.HUB_GATE=true;
 const v=document.getElementById('view');document.getElementById('msg').textContent='';
 if(a.error==='not_ready'){v.innerHTML='<h2>Almost ready</h2><p class="gap">The trip organizer has not finished setting up this hub. Please try again later.</p>';return new Promise(()=>{})}
 const first=a.error==='choose';
 v.innerHTML=`<form class="gatef"><h2>${first?'Choose a family password':'Enter the family password'}</h2><p class="gap" style="margin-top:12px">${first?'Everyone types this once on each device. Pick something you do not use anywhere else, and share it separately from the link.':'You only need to do this once on this device. If you do not have it, ask the trip organizer.'}</p>${first?choose:pwField('p1','Password','current-password')}<p role="alert" class="late" style="margin-top:12px">${a.error==='locked'?SAY.locked:''}</p><div class="acts"><button class="b">${first?'Save password':'Open the hub'}</button></div></form>`;
 const f=v.firstChild;f.querySelector('#p1').focus({preventScroll:true});
 keep((await ask(f,pw=>first?call('hub_set_password',{k:code,pw}):call('hub_login',{link:code,pw}))).token);
 v.innerHTML='<p class="sub">Loading the trip…</p>';document.body.classList.remove('locked');window.HUB_GATE=false;return true}

// ---- for the owner: change the password, replace the family link ----
window.HUB_ADMIN='<section><h3>Who can get in</h3><p class="sub" style="margin:4px 0 12px">Only you see this. Either button signs the family out until they use the new password or link.</p><div class="picks"><button class="g" data-hub="pw">Change the password</button><button class="g" data-hub="link">Replace the family link</button></div></section>';
document.addEventListener('click',async e=>{const w=e.target.closest?.('[data-hub]')?.dataset.hub;if(!w)return;
 const d=document.body.appendChild(document.createElement('dialog'));d.addEventListener('close',()=>d.remove());
 d.innerHTML=`<form><h2 style="font-size:26px">${w==='pw'?'Change the password':'Replace the family link?'}</h2>${w==='pw'?choose:'<p class="gap" style="margin-top:12px">The current family link stops working right away. You will get a new one to send, and the password stays the same.</p>'}<p role="alert" class="late" style="margin-top:12px"></p><div class="acts"><button class="b">${w==='pw'?'Save password':'Replace the link'}</button><button type="button" class="g">Cancel</button></div></form>`;
 const f=d.firstChild;f.querySelector('.g').onclick=()=>d.close();d.showModal();
 if(w==='pw'){keep((await ask(f,pw=>call('hub_set_password',{k:token,pw}))).token);d.innerHTML='<h2 style="font-size:26px">Password changed</h2><p class="gap">Tell your family the new one.</p><div class="acts"><button class="b">Done</button></div>'}
 else{const a=await new Promise(done=>{f.onsubmit=async x=>{x.preventDefault();try{const r=await call('hub_new_family_link',{k:token});if(!r.error)return done(r)}catch{}f.querySelector('[role=alert]').textContent=SAY.offline}});
  d.innerHTML='<h2 style="font-size:26px">New family link</h2><p class="gap" style="margin-top:12px">Copy this now. It is not shown again.</p><label>Family link<textarea rows="3" readonly></textarea></label><div class="acts"><button class="b">Done</button></div>';
  const t=d.querySelector('textarea');t.value=location.origin+location.pathname+'#'+a.link;t.select()}
 d.querySelector('.b').onclick=()=>d.close()});

let start;
const ready=()=>start??=(async()=>{
 if(!code)return false;
 if(!token&&!await unlock())return false;
 for(let n=0;;n++)try{await sync();break}catch(e){if(e.code==='revoked'){keep('');if(!await unlock())return false;n=0}else await new Promise(r=>setTimeout(r,Math.min(2000*(n+1),15000)))}
 // signed out elsewhere (new password or link): ask again
 const tick=()=>{if(!document.hidden)sync().catch(e=>{if(e.code==='revoked'){keep('');location.reload()}})};
 setInterval(tick,10000);document.addEventListener('visibilitychange',tick);
 return true})();
window.claude={use:async n=>await ready()?(n==='db'?db:n==='user'?user:null):null};
}
addEventListener('hashchange',()=>{const n=/^#([A-Za-z0-9]{20,64})(\/|$)/.exec(location.hash);if(n&&window.HUB_PRE!==n[1]+'/')location.reload()});
