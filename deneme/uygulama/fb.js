/* Parapoly · Firebase bağlantısı
   Oyunun çevrimiçi kodu window.claude.use('room'|'db'|'user') arayüzünü kullanır.
   Bu dosya aynı arayüzü Firebase Realtime Database + anonim giriş üzerinde kurar. */
(()=>{
'use strict';
const CFG=window.PARAPOLY_FB;
if(!CFG||!CFG.apiKey||!CFG.databaseURL||/BURAYA/.test(CFG.apiKey))return;
const V='10.12.2',CDN='https://www.gstatic.com/firebasejs/'+V+'/';
const load=src=>new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.async=false;s.onload=res;s.onerror=rej;document.head.appendChild(s)});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const sdkP=(window.firebase&&window.firebase.database?Promise.resolve():Promise.all(['firebase-app-compat.js','firebase-auth-compat.js','firebase-database-compat.js'].map(f=>load(CDN+f)))).then(()=>true,()=>false);

let rt=null,UID=null,OFF=0,CONN=false,TS=null;
const PEER=Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-3);
const connL=[];
const now=()=>Date.now()+OFF;
const J=v=>{try{return JSON.stringify(v===undefined?null:v)}catch(e){return null}};
const P=s=>{if(typeof s!='string')return null;try{return JSON.parse(s)}catch(e){return null}};
const enc=p=>String(p).split('/').map(s=>s.replace(/[.#$\[\]]/g,'_')).join('/');

const readyP=sdkP.then(async ok=>{
 if(!ok||!window.firebase)return null;
 try{
  const app=firebase.apps&&firebase.apps.length?firebase.app():firebase.initializeApp(CFG);
  const auth=firebase.auth(app);rt=firebase.database(app);TS=firebase.database.ServerValue.TIMESTAMP;
  try{await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)}catch(e){}
  const uid=await Promise.race([new Promise(res=>{let asked=false,un=null;un=auth.onAuthStateChanged(u=>{if(u){if(un)un();res(u.uid)}else if(!asked){asked=true;auth.signInAnonymously().catch(e=>{console.warn('[fb] giriş',e&&e.code);res(null)})}})}),wait(15000).then(()=>null)]);
  if(!uid)return null;UID=uid;
  rt.ref('.info/serverTimeOffset').on('value',s=>{OFF=+s.val()||0});
  rt.ref('.info/connected').on('value',s=>{CONN=!!s.val();connL.slice().forEach(f=>{try{f(CONN)}catch(e){}})});
  await Promise.race([new Promise(r=>{const f=s=>{if(s.val()){rt.ref('.info/connected').off('value',f);r()}};rt.ref('.info/connected').on('value',f)}),wait(6000)]);
  return uid}catch(e){console.warn('[fb]',e);return null}});

/* ---------- bağlantı yöneticisi: yalnızca gerektiğinde sunucuya bağlı kal ----------
   Firebase ücretsiz planı aynı anda 100 bağlantıya izin verir. Botlarla oynayan ya da menüde
   bekleyen oyuncu bağlantı harcamasın diye: çevrimiçi ekranlarda (oyun hold(true) der) ya da
   masadayken bağlı kalınır; kayıt/okuma gibi kısa işlemlerde bağlanılır, 20 sn boşta kalınca kopulur. */
let OFFM=false,HOLD=false,BUSY=0,LAST=Date.now();const IDLE=20000;
function wake(){LAST=Date.now();if(OFFM&&rt&&typeof rt.goOnline=='function'){OFFM=false;try{rt.goOnline()}catch(e){}}}
function idleChk(){if(!rt||OFFM||HOLD||BUSY>0||typeof rt.goOffline!='function')return;if(Object.keys(rooms).some(n=>n!=='lobby6'&&rooms[n].alive))return;if(Date.now()-LAST<IDLE)return;OFFM=true;try{rt.goOffline()}catch(e){OFFM=false}}
setInterval(idleChk,4000);
const op=f=>{wake();BUSY++;let pr;try{pr=Promise.resolve(f())}catch(e){pr=Promise.reject(e)}return pr.finally(()=>{BUSY=Math.max(0,BUSY-1);LAST=Date.now()})};
const waitConn=ms=>CONN?Promise.resolve(true):new Promise(r=>{const t0=Date.now(),i=setInterval(()=>{if(CONN||Date.now()-t0>ms){clearInterval(i);r(CONN)}},100)});
window.PARAPOLY_NET={off:()=>OFF,ping(){if(!rt||OFFM)return Promise.resolve(-1);if(!CONN)return Promise.resolve(9999);const a=Date.now();return Promise.race([rt.ref('cfg/minVer').once('value').then(()=>Date.now()-a,()=>-1),wait(4000).then(()=>4000)])},hold(b){b=!!b;if(b&&!HOLD){HOLD=true;wake()}else if(!b&&HOLD){HOLD=false;LAST=Date.now()}},state:()=>({online:!OFFM,conn:CONN,hold:HOLD,busy:BUSY})};

/* ---------- oda (anlık mesaj + kimler burada) ---------- */
const rooms={};
function mkRoom(name){wake();
 const base=rt.ref('rooms/'+enc(name)),pref=base.child('peers/'+PEER),mref=base.child('msgs');
 const R={lis:{},pl:[],pe:[],cl:[],peers:[],pres:{},alive:true,seen:new Set(),mine:new Set()};
 const writeMe=()=>{if(!R.alive)return Promise.resolve();try{pref.onDisconnect().remove()}catch(e){}return pref.set({by:UID,p:J(R.pres)||'{}',t:TS})};
 const onConn=c=>{if(c&&R.alive)writeMe().catch(()=>{});R.cl.slice().forEach(f=>{try{f(c)}catch(e){}})};
 connL.push(onConn);
 const t0=now()-2000,q=mref.orderByChild('t').startAt(t0);
 const onMsg=s=>{if(!R.alive||R.seen.has(s.key))return;R.seen.add(s.key);if(R.seen.size>3000)R.seen=new Set(Array.from(R.seen).slice(-1500));const m=s.val();if(!m||typeof m.topic!='string')return;
  const msg={topic:m.topic,data:P(m.d),peer:m.peer,by:m.by,isMe:m.by===UID,sameTab:m.peer===PEER,kind:'viewer',guest:false};
  (R.lis[m.topic]||[]).slice().forEach(f=>{try{f(msg)}catch(e){console.error(e)}})};
 q.on('child_added',onMsg,e=>console.warn('[fb] mesaj',e&&e.code));
 const onPeersV=s=>{if(!R.alive)return;const v=s.val()||{},n=now();
  const list=Object.keys(v).filter(k=>v[k]&&typeof v[k].by=='string'&&!(+v[k].t&&n-v[k].t>95000)).map(k=>Object.freeze({peer:k,by:v[k].by,presence:Object.freeze(P(v[k].p)||{}),isMe:v[k].by===UID,sameTab:k===PEER,kind:'viewer',guest:false,updatedAt:+v[k].t||n}));
  const old=R.peers,joined=list.filter(p=>!old.some(o=>o.peer===p.peer)),left=old.filter(o=>!list.some(p=>p.peer===o.peer)),updated=list.filter(p=>{const o=old.find(o=>o.peer===p.peer);return o&&J(o.presence)!==J(p.presence)});
  R.peers=list;if(joined.length||left.length||updated.length)R.pl.slice().forEach(f=>{try{f({peers:list,joined,left,updated})}catch(e){console.error(e)}})};
 const onPeersE=e=>{R.pe.slice().forEach(f=>{try{f(e)}catch(_){}})};
 base.child('peers').on('value',onPeersV,onPeersE);
 const hb=setInterval(()=>{if(R.alive&&CONN)pref.child('t').set(TS).catch(()=>{})},30000);
 const gc=setInterval(()=>{if(!R.alive||!CONN)return;mref.orderByChild('t').endAt(now()-120000).limitToFirst(40).once('value').then(s=>{const u={};s.forEach(c=>{u[c.key]=null});if(Object.keys(u).length)return mref.update(u)}).catch(()=>{})},47000);
 writeMe().catch(()=>{});
 R.api={name,
  emit(topic,data){if(!R.alive)return Promise.reject({code:'invalid_argument',message:'room closed'});const d=J(data);if(d==null)return Promise.reject({code:'invalid_argument'});if(d.length>8000)return Promise.reject({code:'invalid_argument',message:'too big'});const r=mref.push({topic:String(topic),d,peer:PEER,by:UID,t:TS});R.mine.add(r.key);if(R.mine.size>600)R.mine=new Set(Array.from(R.mine).slice(-400));try{r.onDisconnect().remove().catch(()=>{})}catch(e){}if(topic==='rtc')setTimeout(()=>{r.remove().catch(()=>{});R.mine.delete(r.key)},20000);return r.then(()=>{})},
  on(topic,fn){(R.lis[topic]=R.lis[topic]||[]).push(fn);return()=>{R.lis[topic]=(R.lis[topic]||[]).filter(f=>f!==fn)}},
  presence(patch){for(const k in patch||{}){if(patch[k]===null||patch[k]===undefined)delete R.pres[k];else R.pres[k]=patch[k]}return writeMe()},
  peers(){return R.peers},
  onPeers(fn,err){R.pl.push(fn);if(err)R.pe.push(err);if(R.peers.length)setTimeout(()=>{if(R.pl.includes(fn))fn({peers:R.peers,joined:R.peers,left:[],updated:[]})},0);return()=>{R.pl=R.pl.filter(f=>f!==fn)}},
  connected(){return CONN},
  onConnection(fn){R.cl.push(fn);setTimeout(()=>fn(CONN),0);return()=>{R.cl=R.cl.filter(f=>f!==fn)}},
  leave(){if(!R.alive)return Promise.resolve();R.alive=false;clearInterval(hb);clearInterval(gc);q.off('child_added',onMsg);base.child('peers').off('value',onPeersV);const i=connL.indexOf(onConn);if(i>=0)connL.splice(i,1);delete rooms[name];try{pref.onDisconnect().cancel()}catch(e){}const ups={};R.mine.forEach(k=>{ups[k]=null});R.mine.clear();return(Object.keys(ups).length?mref.update(ups).catch(()=>{}):Promise.resolve()).then(()=>pref.remove()).then(()=>base.child('peers').once('value')).then(s=>{if(!s.exists())return mref.remove()}).catch(()=>{})}};
 rooms[name]=R;return R}
let lobby=null;
const lobbyApi=()=>{if(!lobby){lobby=mkRoom('lobby6');lobby.api.join=async n=>{n=String(n);const r=rooms[n]&&rooms[n].alive?rooms[n]:mkRoom(n);await wait(120);return r.api}}return lobby.api};

/* ---------- veritabanı (belge / koleksiyon) ---------- */
const D=p=>rt.ref('db/'+enc(p));
const snapOf=(id,v)=>{const d=v&&typeof v.j=='string'?P(v.j):null;if(d&&typeof d=='object'&&typeof v.lp=='number')d.lp=v.lp;return{id,exists:d!=null,data:()=>d==null?undefined:d,metadata:{fromCache:false,hasPendingWrites:false}}};
const wrap=d=>{const o={j:J(d)};if(d&&typeof d.lp=='number'&&isFinite(d.lp))o.lp=Math.max(0,Math.min(100000,Math.floor(d.lp)));if(d&&typeof d.u=='string')o.u=d.u;if(d&&typeof d.k=='string')o.k=d.k;if(d&&typeof d.t=='number')o.t=d.t;if(d&&typeof d.ts=='number')o.ts=d.ts;return o};
async function frIndex(uid,oldD,newD){const a=new Set((oldD&&Array.isArray(oldD.fr)?oldD.fr:[]).filter(x=>typeof x=='string')),b=new Set((newD&&Array.isArray(newD.fr)?newD.fr:[]).filter(x=>typeof x=='string'));const u={};
 b.forEach(t=>{if(!a.has(t))u['frIdx/'+enc(t)+'/'+uid]=true});a.forEach(t=>{if(!b.has(t))u['frIdx/'+enc(t)+'/'+uid]=null});if(Object.keys(u).length)await rt.ref().update(u).catch(e=>console.warn('[fb] fr',e&&e.code))}
const isPlayer=p=>/^players\/[^/]+$/.test(p);
/* LP kaydı (lpst): sunucu kuralı LP artışını sunucu saatine göre sınırlar (en çok 60 LP birikir, 8 sn'de 1 LP). */
let LPS=null;const LPR=8000,LPC=60;
async function lpsGet(){if(LPS)return LPS;try{const v=(await rt.ref('lpst/'+enc(UID)).once('value')).val();LPS=v&&typeof v.lp=='number'&&typeof v.st=='number'?{lp:v.lp,st:v.st,b:+v.b||0}:false}catch(e){LPS=false}return LPS}
const r2=x=>Math.max(0,Math.floor(x*100)/100);
function lpsPlan(want,cur,base){want=Math.max(0,Math.min(100000,Math.floor(+want||0)));
 if(!cur){const cap=Math.max(100,Math.min(3000,(typeof base=='number'?Math.floor(base):0)+100));return{lp:Math.min(want,cap),b:0}}
 const cr=Math.min(LPC,cur.b+Math.max(0,(now()-cur.st-3000)/LPR)),g=want-cur.lp;
 if(g<=cr)return{lp:want,b:Math.min(LPC,r2(cr-g))};const k=Math.floor(cr);return{lp:cur.lp+k,b:r2(cr-k)}}
async function pubPlayer(r,nd){if(typeof nd.lp!='number'||!isFinite(nd.lp)){await r.set(wrap(nd));return}
 for(let i=0;i<2;i++){const cur=await lpsGet();let base=null;if(!cur){try{base=(await r.child('lp').once('value')).val()}catch(e){}}
  const pl=lpsPlan(nd.lp,cur,base),d=Object.assign({},nd,{lp:pl.lp}),up={};up['db/players/'+enc(UID)]=wrap(d);up['lpst/'+enc(UID)]={lp:pl.lp,st:TS,b:pl.b};
  try{await rt.ref().update(up);LPS={lp:pl.lp,st:now(),b:pl.b};window.PARAPOLY_LPOK=pl.lp;return}catch(e){LPS=null;if(i){try{await r.set(wrap(nd))}catch(e2){throw e}}}}}
const lpCap=v=>{v=Math.max(0,Math.min(100000,+v|0));return LPS?Math.min(v,LPS.lp+300):v};
function docRef(path){const id=path.split('/').pop(),r=D(path);
 return{id,path,
  get:()=>op(()=>r.once('value').then(s=>snapOf(id,s.val()))),
  set(d){return op(()=>this._set(d))},
  async _set(d){if(isPlayer(path)&&id===UID){const pr=rt.ref('db/data/users/'+enc(UID)+'/fr');let old=null;try{const v=(await pr.once('value')).val();old=typeof v=='string'?P(v):null}catch(e){}if(!Array.isArray(old)){try{const o=snapOf(id,(await r.once('value')).val()).data();old=o&&Array.isArray(o.fr)?o.fr:[]}catch(e){old=[]}}const nd=Object.assign({},d),fr=Array.isArray(nd.fr)?nd.fr.filter(x=>typeof x=='string').slice(0,200):[];delete nd.fr;await pubPlayer(r,nd);await pr.set(J(fr)).catch(()=>{});frIndex(UID,{fr:old},{fr});return}await r.set(wrap(d))},
  update(d){return op(async()=>{const c=snapOf(id,(await r.once('value')).val()).data();if(c==null)throw{code:'not_found'};return this._set(Object.assign({},c,d))})},
  delete:()=>op(()=>r.remove()),
  acquire(o){const h=(o&&o.holder)||UID,ttl=(o&&o.ttlMs)||30000,n=now();return op(()=>rt.ref('lease/'+enc(path)).transaction(c=>{if(!c||!(+c.e>n)||c.h===h)return{h,e:n+ttl};return undefined}).then(x=>({acquired:!!x.committed}),()=>({acquired:false})))},
  onSnapshot(n,e){const f=s=>n(snapOf(id,s.val()));r.on('value',f,e);return()=>r.off('value',f)},
  collection:p=>colRef(path+'/'+p)}}
async function fetchIds(path,ids){ids=Array.from(new Set(ids.map(String))).slice(0,100);const ss=await Promise.all(ids.map(id=>D(path+'/'+id).once('value').then(s=>s.val(),()=>null)));return ss.map((v,i)=>snapOf(ids[i],v))}
const test=(d,[a,o,v])=>{const x=d[a];return o=='=='?x===v:o=='!='?x!==v:o=='>='?x>=v:o=='<='?x<=v:o=='>'?x>v:o=='<'?x<v:o=='in'?Array.isArray(v)&&v.includes(x):o=='array-contains'?Array.isArray(x)&&x.includes(v):true};
async function runQ(path,f,lim){let docs=[];const ac=f.find(x=>x[1]=='array-contains'&&x[0]=='fr'),inn=f.find(x=>x[1]=='in'),eq=f.find(x=>x[1]=='==');
 if(ac){const s=await rt.ref('frIdx/'+enc(String(ac[2]))).once('value');docs=await fetchIds(path,Object.keys(s.val()||{}))}
 else if(inn){docs=await fetchIds(path,Array.isArray(inn[2])?inn[2]:[])}
 else{const rg=f.find(x=>['>=','<=','>','<'].includes(x[1]))||eq;let r=D(path);
  if(rg){const k=rg[0];r=r.orderByChild(k);if(eq)r=r.equalTo(eq[2]);else{const lo=f.find(x=>x[0]==k&&(x[1]=='>='||x[1]=='>')),hi=f.find(x=>x[0]==k&&(x[1]=='<='||x[1]=='<'));if(lo)r=r.startAt(lo[2]);if(hi)r=r.endAt(hi[2])}}
  if(lim)r=r.limitToFirst(Math.min(lim*3,300));const s=await r.once('value');s.forEach(c=>{docs.push(snapOf(c.key,c.val()))})}
 docs=docs.filter(d=>d.exists&&f.every(c=>(ac&&c===ac)||test(d.data(),c)));if(lim)docs=docs.slice(0,lim);
 return{docs,size:docs.length,empty:!docs.length,forEach:fn=>docs.forEach(fn),docChanges:()=>[],metadata:{fromCache:false}}}
function subQ(path,f,lim,n,e){let alive=true;const ev=()=>{if(alive&&!OFFM)runQ(path,f,lim).then(s=>{if(alive)n(s)},err=>{if(alive&&e)e(err)})};const ac=f.find(x=>x[1]=='array-contains'&&x[0]=='fr');
 if(ac){const ref=rt.ref('frIdx/'+enc(String(ac[2]))),h=()=>ev();ref.on('value',h,err=>{if(e)e(err)});const t=setInterval(ev,60000);return()=>{alive=false;ref.off('value',h);clearInterval(t)}}
 ev();const t=setInterval(ev,20000);return()=>{alive=false;clearInterval(t)}}
function colRef(path){const q=(f,lim)=>({where:(a,o,v)=>q(f.concat([[a,o,v]]),lim),orderBy:()=>q(f,lim),limit:n=>q(f,n),get:()=>op(()=>runQ(path,f,lim)),onSnapshot:(n,e)=>subQ(path,f,lim,n,e)});
 return Object.assign(q([],0),{path,doc:id=>docRef(path+'/'+(id||rt.ref().push().key)),add:async d=>{const r=docRef(path+'/'+rt.ref().push().key);await r.set(d);return r}})}
const dbApi={doc:p=>docRef(String(p)),collection:p=>colRef(String(p))};

const userApi={id:async()=>UID,me:async()=>({id:UID,name:''}),isOwner:async()=>false,canEdit:async()=>false,can:async()=>true,profiles:async()=>({})};

/* ---------- şikayet, uzaklaştırma, hesap silme ---------- */
const str=(v,n)=>String(v==null?'':v).slice(0,n);
window.PARAPOLY_X={
 async report(o){if(!await readyP)throw{code:'offline'};o=o||{};await op(()=>rt.ref('reports').push({by:UID,about:str(o.about,64),nm:str(o.nm,20),from:str(o.from,20),why:str(o.why,40),txt:str(o.txt,2000),t:TS}));return true},
 /* hata kaydı: errs/<kayıt> = {k tür, m mesaj, s yer, v oyun sürümü, ch kanal, d telefon modeli, a Android, w web motoru, sc ekran, t}. Kimlik yazılmaz.
    errT/<kimlik> yalnızca son gönderme zamanıdır: kural 10 dakikada bir kayda izin verir. */
 async errSend(o){if(!await readyP)return false;o=o||{};const ua=navigator.userAgent||'';let d='',a='',w=(/(?:Chrome|CriOS)\/(\d+)/.exec(ua)||/Version\/(\d+)/.exec(ua)||[])[1]||'';const m=/Android ([\d.]+)(?:; ([^;)]+?))?(?: Build\/[^;)]*)?(?:; wv)?\)/.exec(ua);if(m){a=m[1];d=m[2]||''}else{const i=/(iPhone|iPad).*? OS (\d+[_\d]*)/.exec(ua);if(i){d=i[1];a='iOS '+i[2].replace(/_/g,'.')}else d=/Windows|Macintosh|Linux/.exec(ua)||'';d=String(d)}
  try{const u=navigator.userAgentData;if(u&&u.getHighEntropyValues&&(!d||d==='K')){const h=await u.getHighEntropyValues(['model','platformVersion']);if(h.model)d=h.model;if(h.platform==='Android'&&h.platformVersion)a=h.platformVersion}}catch(e){}
  const k=rt.ref('errs').push().key,up={};up['errs/'+k]={k:str(o.k,10),m:str(o.m,200),s:str(o.s,500),v:Math.max(0,Math.min(1e6,o.v|0)),ch:str(window.PARAPOLY_CH||(window.Capacitor?'apk':'web'),8),d:str(d,40),a:str(a,16),w:str(w,8),sc:Math.round(screen.width)+'x'+Math.round(screen.height),t:TS};up['errT/'+enc(UID)]=TS;
  return op(()=>rt.ref().update(up)).then(()=>true,()=>false)},
 async errList(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('errs').orderByChild('t').limitToLast(300).once('value')).val()||{},old=now()-90*864e5,L=Object.keys(v).map(id=>Object.assign({id},v[id]));const dl=L.filter(r=>+r.t<old).map(r=>r.id);if(dl.length)this.errDel(dl).catch(()=>{});return L.filter(r=>+r.t>=old).sort((a,b)=>(+b.t||0)-(+a.t||0))})},
 async errDel(ids){if(!await readyP)throw{code:'offline'};const u={};(ids||[]).forEach(i=>{u['errs/'+enc(i)]=null});if(Object.keys(u).length)await op(()=>rt.ref().update(u));return true},
 async banned(){if(!await readyP)return false;try{return (await op(()=>rt.ref('ban/'+enc(UID)).once('value'))).val()===true}catch(e){return false}},
 async deleteMe(o){if(!await readyP)throw{code:'offline'};wake();BUSY++;try{if(!await waitConn(8000))throw{code:'offline'};return await this._del(o)}finally{BUSY=Math.max(0,BUSY-1);LAST=Date.now()}},
 async _del(o){o=o||{};const up={};
  (Array.isArray(o.fr)?o.fr:[]).filter(t=>typeof t=='string'&&t).slice(0,300).forEach(t=>{up['frIdx/'+enc(t)+'/'+UID]=null});
  up['db/players/'+enc(UID)]=null;up['db/data/users/'+enc(UID)]=null;up['lpst/'+enc(UID)]=null;
  try{await rt.ref().update(up)}catch(e){await Promise.all(Object.keys(up).map(k=>rt.ref(k).remove().catch(()=>{})))}
  const chk=await rt.ref('db/players/'+enc(UID)).once('value');if(chk.exists())throw{code:'not_deleted'};
  if(o.nk){try{const r=rt.ref('db/names/'+enc(o.nk)),v=(await r.once('value')).val();if(v&&v.u===UID)await r.remove()}catch(e){}}
  try{await rt.ref('frIdx/'+enc(UID)).remove()}catch(e){}
  try{await rt.ref('quit/'+enc(UID)).remove()}catch(e){}
  try{await rt.ref('errT/'+enc(UID)).remove()}catch(e){}
  try{await rt.ref('reviews/'+enc(UID)).remove()}catch(e){}
  if(o.cl){try{const cc=String(o.cl).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);await rt.ref('clanReq/'+cc+'/'+enc(UID)).set(null);await rt.ref('clanDon/'+cc+'/'+enc(UID)).set(null)}catch(e){}}
  try{await rt.ref('clanInv/'+enc(UID)).remove()}catch(e){}
  if(o.ca){try{await rt.ref('clanApp/'+String(o.ca).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4)+'/'+enc(UID)).remove()}catch(e){}}
  if(o.cl){try{await rt.ref('clanMem/'+String(o.cl).toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4)+'/'+enc(UID)).remove()}catch(e){}}
  try{const inv=(await rt.ref('refBy/'+enc(UID)).once('value')).val();if(typeof inv=='string'&&inv)await rt.ref('refs/'+enc(inv)+'/'+enc(UID)).remove()}catch(e){}
  Object.keys(rooms).forEach(n=>{try{rooms[n].api.leave()}catch(e){}});
  try{const u=firebase.auth().currentUser;if(u)await u.delete()}catch(e){try{await firebase.auth().signOut()}catch(_){}}
  return true}};
/* ---------- yönetici ve hediye kodları ----------
   Yönetici: Firebase'de admins/<oyuncu kimliği> = true (yalnızca konsoldan eklenir).
   Kodlar: codes/<KOD> = {c: altın, g: elmas, max: kişi, used, t, exp}; kim kullandı: codeUse/<KOD>/<kimlik>. */
const normCode=c=>String(c||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20);
Object.assign(window.PARAPOLY_X,{
 uid:()=>UID,
 now:()=>now(),
 /* maçtan çıkma kaydı: quit/<kimlik> = {g: maç, t: son görülme (sunucu saati), lg: lig maçı mı, np: oyuncu sayısı, n: üst üste çıkma, b: bekleme bitişi} */
 async qGet(){if(!await readyP)return null;return op(async()=>(await rt.ref('quit/'+enc(UID)).once('value')).val())},
 async qSet(o){if(!await readyP)return false;o=o||{};const u={},N=(v,a,b)=>Math.max(a,Math.min(b,Math.floor(+v||0)));
  if('g' in o){if(o.g==null){u.g=null;u.t=null;u.lg=null;u.np=null}else{u.g=N(o.g,1,4294967296);u.lg=o.lg?1:0;u.np=N(o.np,2,4)}}
  if(o.t)u.t=TS;if('n' in o)u.n=N(o.n,0,99);if(+o.b>0)u.b=N(o.b,0,9e15);
  return op(()=>rt.ref('quit/'+enc(UID)).update(u)).then(()=>true,e=>{console.warn('[fb] quit',e&&e.code);return false})},
 async isAdmin(){if(!await readyP)return false;try{return (await op(()=>rt.ref('admins/'+enc(UID)).once('value'))).val()===true}catch(e){return false}},
 async redeem(code){if(!await readyP)throw{code:'offline'};code=normCode(code);if(code.length<4)throw{code:'bad'};
  return op(async()=>{for(let i=0;i<3;i++){let v;try{v=(await rt.ref('codes/'+code).once('value')).val()}catch(e){throw{code:'bad'}}
   if(!v||typeof v!='object')throw{code:'bad'};if(v.exp&&now()>+v.exp)throw{code:'expired'};
   let mine=false;try{mine=(await rt.ref('codeUse/'+code+'/'+UID).once('value')).val()===true}catch(e){}if(mine)throw{code:'used'};
   const n=+v.used||0;if(n>=(+v.max||0))throw{code:'full'};
   const up={};up['codes/'+code+'/used']=n+1;up['codeUse/'+code+'/'+UID]=true;
   try{await rt.ref().update(up);return{code,c:Math.max(0,Math.floor(+v.c||0)),g:Math.max(0,Math.floor(+v.g||0))}}catch(e){await wait(300+Math.random()*500)}}
   throw{code:'busy'}})},
 async makeCode(o){if(!await readyP)throw{code:'offline'};o=o||{};let code=normCode(o.code);if(!code){const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';code='';for(let i=0;i<8;i++)code+=A[Math.floor(Math.random()*A.length)]}
  if(code.length<4)throw{code:'short'};const d={c:Math.max(0,Math.min(1e6,Math.floor(+o.c||0))),g:Math.max(0,Math.min(1e5,Math.floor(+o.g||0))),max:Math.max(1,Math.min(1e5,Math.floor(+o.max||1))),used:0,t:TS};
  if(+o.days>0)d.exp=now()+Math.min(365,+o.days)*864e5;if(o.nm)d.nm=String(o.nm).slice(0,40);
  return op(async()=>{const r=rt.ref('codes/'+code);if((await r.once('value')).exists())throw{code:'exists'};await r.set(d);return code})},
 async listCodes(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('codes').once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({code:k},v[k])).sort((a,b)=>(+b.t||0)-(+a.t||0))})},
 /* hızlı oyun eşleştirme */
 async mmList(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('mm').orderByChild('t').startAt(now()-120000).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({c:k},v[k])).filter(x=>x&&x.by!==UID)})},
 async mmSet(code,o){if(!await readyP)return;code=String(code||'').replace(/[^a-z0-9]/g,'').slice(0,6);if(code.length<4)return;o=o||{};return op(()=>rt.ref('mm/'+code).set({by:UID,t:TS,n:Math.max(0,Math.min(4,+o.n|0)),m:Math.max(2,Math.min(4,+o.m|0)),lv:Math.max(0,Math.min(999,+o.lv|0)),pw:Math.max(0,Math.min(200,+o.pw|0)),pv:Math.max(0,Math.min(99,+o.pv|0))})).catch(()=>{})},
 async mmDel(code){if(!await readyP)return;code=String(code||'').replace(/[^a-z0-9]/g,'').slice(0,6);if(code.length<4)return;return op(()=>rt.ref('mm/'+code).remove()).catch(()=>{})},
 /* arkadaş daveti */
 async refSet(inv){if(!await readyP)throw{code:'offline'};inv=str(inv,64);if(!inv||inv===UID)throw{code:'bad'};return op(async()=>{const r=rt.ref('refBy/'+enc(UID)),v=(await r.once('value')).val();if(v)throw{code:'already'};await r.set(inv);return true})},
 async refGet(){if(!await readyP)return null;return op(async()=>(await rt.ref('refBy/'+enc(UID)).once('value')).val())},
 async refPing(o){if(!await readyP)return;o=o||{};return op(async()=>{const inv=(await rt.ref('refBy/'+enc(UID)).once('value')).val();if(!inv)return;await rt.ref('refs/'+enc(inv)+'/'+enc(UID)).set({t:TS,g:Math.max(0,Math.min(100000,+o.g|0)),nm:str(o.nm,20)})}).catch(()=>{})},
 async refList(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('refs/'+enc(UID)).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({u:k},v[k]))})},
 /* klanlar */
 async clanTop(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('clans').orderByChild('pt').limitToLast(50).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({id:k},v[k])).sort((a,b)=>(+b.pt||0)-(+a.pt||0))})},
 async clanGet(id){if(!await readyP)return null;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);if(id.length<2)return null;return op(async()=>{const c=(await rt.ref('clans/'+id).once('value')).val();if(!c)return null;const m=(await rt.ref('clanMem/'+id).once('value')).val()||{};let ro={};try{ro=(await rt.ref('clanRole/'+id).once('value')).val()||{}}catch(e){}return Object.assign({id},c,{ro,mem:Object.keys(m).map(k=>Object.assign({u:k,r:ro[k]||''},m[k]))})})},
 async clanMake(o){if(!await readyP)throw{code:'offline'};o=o||{};const id=String(o.tag||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);if(id.length<2)throw{code:'tag'};return op(async()=>{const r=rt.ref('clans/'+id);if((await r.once('value')).exists())throw{code:'exists'};await r.set({nm:str(o.nm,18),tag:id,by:UID,t:TS,ds:str(o.ds,120),em:Math.max(0,Math.min(19,+o.em|0)),pt:0,n:1});await rt.ref('clanMem/'+id+'/'+enc(UID)).set({nm:str(o.me,20),t:TS,lp:lpCap(o.lp),lv:Math.max(0,Math.min(999,+o.lv|0)),w:0});return id})},
 async clanJoin(id,o){if(!await readyP)throw{code:'offline'};o=o||{};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const c=(await rt.ref('clans/'+id).once('value')).val();if(!c)throw{code:'gone'};const m=(await rt.ref('clanMem/'+id).once('value')).val()||{};if(Object.keys(m).length>=Math.max(20,Math.min(30,+o.max||20))&&!m[UID])throw{code:'full'};await rt.ref('clanMem/'+id+'/'+enc(UID)).set({nm:str(o.me,20),t:TS,lp:lpCap(o.lp),lv:Math.max(0,Math.min(999,+o.lv|0)),w:Math.max(0,Math.min(100000,+o.w|0))});return true})},
 async clanMe(id,o){if(!await readyP)return;o=o||{};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const r=rt.ref('clanMem/'+id+'/'+enc(UID));if(!(await r.once('value')).exists())return false;await r.update({nm:str(o.me,20),lp:lpCap(o.lp),lv:Math.max(0,Math.min(999,+o.lv|0)),w:Math.max(0,Math.min(100000,+o.w|0)),s:TS});return true}).catch(()=>false)},
 async clanLeave(id){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{try{await rt.ref('clanRole/'+id+'/'+enc(UID)).remove()}catch(e){}await rt.ref('clanMem/'+id+'/'+enc(UID)).remove();return true})},
 async clanKick(id,u){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{try{await rt.ref('clanRole/'+id+'/'+enc(String(u))).remove()}catch(e){}await rt.ref('clanMem/'+id+'/'+enc(String(u))).remove()})},
 async clanSetRole(id,u,r){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);r=r==='v'||r==='e'?r:null;return op(()=>rt.ref('clanRole/'+id+'/'+enc(String(u))).set(r))},
 async clanMyRole(id){if(!await readyP)return'';id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>(await rt.ref('clanRole/'+id+'/'+enc(UID)).once('value')).val()||'').catch(()=>'')},
 async clanUpd(id,o){if(!await readyP)return;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);o=o||{};return op(async()=>{const r=rt.ref('clans/'+id),c=(await r.once('value')).val();if(!c||c.by!==UID)return false;const u={pt:Math.max(0,Math.min(2000000,+o.pt|0)),n:Math.max(0,Math.min(30,+o.n|0))};if(o.bp!=null)u.bp=Math.max(+c.bp||0,Math.min(2000000,+o.bp|0));if(typeof o.ds=='string')u.ds=str(o.ds,120);await r.update(u);return true}).catch(()=>false)},
 async clanDel(id){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const r=rt.ref('clans/'+id),c=(await r.once('value')).val();if(!c||c.by!==UID)throw{code:'owner'};const m=(await rt.ref('clanMem/'+id).once('value')).val()||{};const up={};Object.keys(m).forEach(k=>{up['clanMem/'+id+'/'+k]=null});up['clans/'+id]=null;try{await rt.ref('clanRole/'+id).remove()}catch(e){}try{await rt.ref('clanApp/'+id).remove()}catch(e){}await rt.ref().update(up);return true})},
 async clanApply(id,o){if(!await readyP)throw{code:'offline'};o=o||{};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const c=(await rt.ref('clans/'+id).once('value')).val();if(!c)throw{code:'gone'};await rt.ref('clanApp/'+id+'/'+enc(UID)).set({nm:str(o.me,20),t:TS,lp:lpCap(o.lp),lv:Math.max(0,Math.min(999,+o.lv|0)),w:Math.max(0,Math.min(100000,+o.w|0))});return true})},
 async clanUnapply(id){if(!await readyP)return;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(()=>rt.ref('clanApp/'+id+'/'+enc(UID)).remove()).catch(()=>{})},
 async clanMyApp(id){if(!await readyP)return null;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const a=(await rt.ref('clanApp/'+id+'/'+enc(UID)).once('value')).exists();const m=(await rt.ref('clanMem/'+id+'/'+enc(UID)).once('value')).exists();const c=m?(await rt.ref('clans/'+id).once('value')).val():null;return{app:a,mem:m,nm:c&&c.nm||''}})},
 async clanApps(id){if(!await readyP)return[];id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const v=(await rt.ref('clanApp/'+id).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({u:k},v[k])).sort((a,b)=>(+a.t||0)-(+b.t||0))})},
 async clanAccept(id,u){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);u=enc(String(u));return op(async()=>{const a=(await rt.ref('clanApp/'+id+'/'+u).once('value')).val();if(!a)throw{code:'gone'};const up={};up['clanMem/'+id+'/'+u]={nm:str(a.nm,20),t:TS,lp:Math.max(0,Math.min(100000,+a.lp|0)),lv:Math.max(0,Math.min(999,+a.lv|0)),w:Math.max(0,Math.min(100000,+a.w|0))};up['clanApp/'+id+'/'+u]=null;try{await rt.ref().update(up)}catch(e){up['clanMem/'+id+'/'+u].lp=0;await rt.ref().update(up)}return true})},
 async clanReject(id,u){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(()=>rt.ref('clanApp/'+id+'/'+enc(String(u))).remove())},
 async clanInvite(u,id,o){if(!await readyP)throw{code:'offline'};o=o||{};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(()=>rt.ref('clanInv/'+enc(String(u))+'/'+id).set({by:UID,nm:str(o.me,20),cn:str(o.cn,18),t:TS}))},
 async clanInvs(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('clanInv/'+enc(UID)).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({id:k},v[k])).sort((a,b)=>(+b.t||0)-(+a.t||0))}).catch(()=>[])},
 async clanInvDel(id){if(!await readyP)return;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(()=>rt.ref('clanInv/'+enc(UID)+'/'+id).remove()).catch(()=>{})},
 async clanHead(id){if(!await readyP)return null;id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>(await rt.ref('clans/'+id).once('value')).val()).catch(()=>null)},
 async creqMake(id,o){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);o=o||{};return op(async()=>{const up={};up['clanReqT/'+enc(UID)]=TS;up['clanReq/'+id+'/'+enc(UID)]={k:o.k==='d'?'d':'c',id:str(o.id,4),c:Math.max(0,Math.min(2,o.c|0)),mx:Math.max(1,Math.min(4,o.mx|0)),cl:0,nm:str(o.nm,20),t:TS};await rt.ref().update(up);return true})},
 async creqList(id){if(!await readyP)return{r:{},d:{}};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{const r=(await rt.ref('clanReq/'+id).once('value')).val()||{};const dn=(await rt.ref('clanDon/'+id).once('value')).val()||{};return{r,d:dn}})},
 async creqLast(){if(!await readyP)return 0;return op(async()=>+(await rt.ref('clanReqT/'+enc(UID)).once('value')).val()||0).catch(()=>0)},
 async creqClaim(id,cl){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(()=>rt.ref('clanReq/'+id+'/'+enc(UID)+'/cl').set(Math.max(0,Math.min(4,cl|0))))},
 async creqGive(id,u,rq){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);u=enc(String(u));return op(async()=>{const r=rt.ref('clanDon/'+id+'/'+u+'/'+enc(UID)),v=(await r.once('value')).val();const n=v&&v.rq===rq?(v.n|0)+1:1;if(n>2)throw{code:'max'};await r.set({n,rq,t:TS});return n})},
 async clanOwner(id,u){if(!await readyP)throw{code:'offline'};id=String(id||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);return op(async()=>{try{await rt.ref('clanRole/'+id+'/'+enc(String(u))).remove()}catch(e){}await rt.ref('clans/'+id+'/by').set(String(u));return true})},
 /* lig sıralaması */
 async top(n){if(!await readyP)return[];return op(async()=>{const v=(await D('players').orderByChild('lp').limitToLast(Math.max(1,Math.min(100,n|0||50))).once('value')).val()||{};return Object.keys(v).map(k=>snapOf(k,v[k]).data()).filter(Boolean)})},
 async review(o){if(!await readyP)throw{code:'offline'};o=o||{};const s=Math.max(1,Math.min(5,Math.floor(+o.s||0)));return op(()=>rt.ref('reviews/'+enc(UID)).set({s,c:str(o.c,300),nm:str(o.nm,20),lv:Math.max(0,Math.min(999,+o.lv|0)),g:Math.max(0,Math.min(1e6,+o.g|0)),v:Math.max(0,Math.min(1e6,+o.v|0)),t:TS}))},
 async listReviews(){if(!await readyP)return[];return op(async()=>{const v=(await rt.ref('reviews').orderByChild('t').limitToLast(200).once('value')).val()||{};return Object.keys(v).map(k=>Object.assign({u:k},v[k])).sort((a,b)=>(+b.t||0)-(+a.t||0))})},
 /* isimsiz kart sayacı: stats/c|d/<kart>/{g:maç,w:galibiyet,o:çevrimiçi maç}, stats/oc|od/<kart> = kaç oyuncuda var. Kimlik yazılmaz. */
 async stAdd(o){if(!await readyP)return false;o=o||{};const ok=x=>typeof x=='string'&&/^[a-z]{2,3}$/.test(x),u={},I=n=>firebase.database.ServerValue.increment(n);
  [['c',o.c],['d',o.d]].forEach(([t,id])=>{if(!ok(id))return;u['stats/'+t+'/'+id+'/g']=I(1);if(o.w)u['stats/'+t+'/'+id+'/w']=I(1);if(o.on)u['stats/'+t+'/'+id+'/o']=I(1)});
  (Array.isArray(o.oc)?o.oc:[]).filter(ok).slice(0,40).forEach(x=>{u['stats/oc/'+x]=I(1)});(Array.isArray(o.od)?o.od:[]).filter(ok).slice(0,40).forEach(x=>{u['stats/od/'+x]=I(1)});
  if(!Object.keys(u).length)return true;return op(()=>rt.ref().update(u)).then(()=>true,e=>{console.warn('[fb] sayaç',e&&e.code);return false})},
 async stRead(){if(!await readyP)return null;return op(async()=>(await rt.ref('stats').once('value')).val()||{})},
 /* zorunlu güncelleme: cfg/minVer = bu yapı numarasının altındaki uygulamalar açılmaz (0 = kapalı) */
 async minVer(){if(!await readyP)return 0;try{const v=(await op(()=>rt.ref('cfg/minVer').once('value'))).val();return Math.max(0,Math.floor(+v||0))}catch(e){return 0}},
 async lpk(){if(!await readyP)return false;try{return (await op(()=>rt.ref('cfg/lpk').once('value'))).val()===true}catch(e){return false}},
 async setLpk(b){if(!await readyP)throw{code:'offline'};await op(()=>rt.ref('cfg/lpk').set(!!b));return !!b},
 async setMinVer(n){if(!await readyP)throw{code:'offline'};n=Math.max(0,Math.min(100000,Math.floor(+n||0)));await op(()=>rt.ref('cfg/minVer').set(n));return n},
 async delCode(code){if(!await readyP)throw{code:'offline'};code=normCode(code);return op(async()=>{await rt.ref('codes/'+code).remove();try{await rt.ref('codeUse/'+code).remove()}catch(e){}return true})}
});
window.PARAPOLY_ONLINE=readyP;
window.claude={use:async n=>{const u=await readyP;if(!u)return null;return n=='room'?lobbyApi():n=='db'?dbApi:n=='user'?userApi:null}};
/* ---------- kalıcı hesap: kullanıcı adı / e-posta + şifre ----------
   İsimsiz oturum, Firebase E-posta/Şifre kimliğine bağlanır (uid değişmez). Kullanıcı adı "ad@parapoly.app" e-postasına çevrilir.
   Firebase konsolunda Authentication > Sign-in method > Email/Password açık olmalı. */
(function(){const toEmail=u=>{u=String(u||'').trim().toLowerCase();return u.includes('@')?u.slice(0,80):u.replace(/[^a-z0-9_.-]/g,'').slice(0,24)+'@parapoly.app'};
 const who=u=>u&&u.email?(/@parapoly\.app$/.test(u.email)?u.email.replace(/@parapoly\.app$/,''):u.email):'';
 window.PARAPOLY_ACC={
  async info(){if(!await readyP)return null;const u=firebase.auth().currentUser;return u?{uid:u.uid,anon:!!u.isAnonymous,name:who(u),real:!!(u.email&&!/@parapoly\.app$/.test(u.email))}:null},
  async register(user,pass){if(!await readyP)throw{code:'offline'};const u=firebase.auth().currentUser;if(!u)throw{code:'no-user'};const c=firebase.auth.EmailAuthProvider.credential(toEmail(user),String(pass||''));await op(()=>u.linkWithCredential(c));return who(firebase.auth().currentUser)},
  async login(user,pass){if(!await readyP)throw{code:'offline'};const a=firebase.auth();await op(()=>a.signInWithEmailAndPassword(toEmail(user),String(pass||'')));return a.currentUser.uid},
  async logout(){if(!await readyP)return;Object.keys(rooms).forEach(n=>{try{rooms[n].api.leave()}catch(e){}});await firebase.auth().signOut()},
  async reset(mail){if(!await readyP)throw{code:'offline'};mail=String(mail||'').trim();if(!mail.includes('@'))throw{code:'auth/invalid-email'};await firebase.auth().sendPasswordResetEmail(mail);return true}};
})();
})();
