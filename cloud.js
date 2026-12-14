'use strict';
const API='https://gvjqyokyuasoqrjymcuh.supabase.co', KEY='sb_publishable_HrHATTVxrXN2jIIf0gZB0A_qW95N3Dq';
const SESSION='blinds-cloud-session', META='blinds-cloud-meta';
let session=null, meta=null, busy=false, conflict=null, timer=null, applying=false;
try{session=JSON.parse(localStorage.getItem(SESSION));meta=JSON.parse(localStorage.getItem(META));}catch(e){}
const statusCloud=t=>document.getElementById('cloudStatus').textContent=t;
const stateCloud=()=>JSON.parse(JSON.stringify({settings,order,archive}));
const canonicalCloud=v=>Array.isArray(v)?v.map(canonicalCloud):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonicalCloud(v[k])])):v;
const normalizeCloud=v=>v&&v.settings&&Array.isArray(v.archive)?{settings:{...defaults(),...v.settings,stock:v.settings.stock||[]},archive:v.archive}:v;
const sameCloud=(a,b)=>JSON.stringify(canonicalCloud(a))===JSON.stringify(canonicalCloud(b));
const sharedCloud=v=>{const n=normalizeCloud(v);if(!n||!n.settings||!Array.isArray(n.archive))throw Error('Некорректная копия');const ids=new Set();for(const x of n.archive){if(!x||!x.id||ids.has(x.id))throw Error('Некорректный или повторный ID заказа');ids.add(x.id);}return {...n,archive:[...n.archive].sort((a,b)=>String(a.id).localeCompare(String(b.id)))};};
const digestCloud=async v=>v===undefined?null:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonicalCloud(v))))),x=>x.toString(16).padStart(2,'0')).join('');
async function fingerprintCloud(v){v=sharedCloud(v);return {settings:await digestCloud(v.settings),orders:await Promise.all(v.archive.map(async x=>[x.id,await digestCloud(x)]))};}
async function mergeHashesCloud(base,local,remote){local=sharedCloud(local);remote=sharedCloud(remote);const lm=new Map(local.archive.map(x=>[x.id,x])),rm=new Map(remote.archive.map(x=>[x.id,x])),bm=new Map(base.orders);const choose=async(b,l,r)=>{const [lh,rh]=await Promise.all([digestCloud(l),digestCloud(r)]);if(lh===rh)return l;if(lh===b)return r;if(rh===b)return l;throw Error('Concurrent changes');};const archive=[];for(const id of new Set([...lm.keys(),...rm.keys(),...bm.keys()])){const x=await choose(bm.get(id)||null,lm.get(id),rm.get(id));if(x!==undefined)archive.push(x);}return sharedCloud({settings:await choose(base.settings,local.settings,remote.settings),archive});}
function clearConflict(){conflict=null;document.getElementById('cloudConflict').hidden=true;}
function protectCloud(){const raw=localStorage.getItem('blinds-v1');if(raw){localStorage.setItem('blinds-before-sync',raw);if(localStorage.getItem('blinds-before-sync')!==raw)throw Error('Не удалось сохранить защитную копию');}}

function pristineCloud(local){return !local.archive.length&&sameCloud(sharedCloud(local).settings,{...defaults(),stock:[]});}
function mergeCloud(base,local,remote){
  base=sharedCloud(base);local=sharedCloud(local);remote=sharedCloud(remote);
  const choose=(b,l,r)=>{if(sameCloud(l,r))return l;if(sameCloud(l,b))return r;if(sameCloud(r,b))return l;throw Error('Concurrent changes');};
  const maps=[base,local,remote].map(v=>new Map(v.archive.map(x=>[x.id,x])));
  const ids=new Set([...maps[1].keys(),...maps[2].keys(),...maps[0].keys()]);
  const archive=[];for(const id of ids){const x=choose(...maps.map(m=>m.get(id)));if(x!==undefined)archive.push(x);}
  const settings=choose(base.settings,local.settings,remote.settings);
  return sharedCloud({settings,archive});
}
function cloudToast(t){if(window.showToast)window.showToast(t);}
function saveSession(s){session=s;if(s)localStorage.setItem(SESSION,JSON.stringify(s));else localStorage.removeItem(SESSION);document.getElementById('cloudLogin').hidden=!!s;}
async function saveMeta(row){const next={user:session.user.id,revision:row.revision,hashes:await fingerprintCloud(row.data)};localStorage.setItem(META,JSON.stringify(next));meta=next;}
async function requestCloud(path,method='GET',body,token,prefer){let headers={apikey:KEY,'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;if(prefer)headers.Prefer=prefer;const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);let r,t;try{r=await fetch(API+path,{method,headers,signal:controller.signal,body:body===undefined?undefined:JSON.stringify(body)});t=await r.text();}finally{clearTimeout(timeout);}let v=t?JSON.parse(t):null;if(!r.ok)throw Error(v?.msg||v?.message||v?.error_description||v?.error||('HTTP '+r.status));return v;}
async function cloudToken(){if(!session)throw Error('Сначала войдите');if(session.expires_at>Date.now()/1000+60)return session.access_token;let s=await requestCloud('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh_token});saveSession(s);return s.access_token;}
async function cloudAuth(signup){if(busy)return;busy=true;try{let email=document.getElementById('cloudEmail').value.trim(),password=document.getElementById('cloudPassword').value;if(!email||!password)throw Error('Введите почту и пароль');let s=await requestCloud(signup?'/auth/v1/signup':'/auth/v1/token?grant_type=password','POST',{email,password});document.getElementById('cloudPassword').value='';if(!s.access_token){statusCloud('Подтвердите почту, затем войдите.');return;}saveSession(s);statusCloud('Вход выполнен');}catch(e){statusCloud(e.message);}finally{busy=false;}if(session)cloudSync();}
async function applyCloud(row){if(!row.data||!Array.isArray(row.data.archive)||!row.data.settings)throw Error('Некорректные данные облака');protectCloud();applying=true;try{settings=sharedCloud(row.data).settings;archive=row.data.archive;render();persist();await saveMeta(row);}finally{applying=false;}}
function showConflict(row){conflict=row;document.getElementById('cloudConflict').hidden=false;statusCloud('Конфликт версий — автоматическая запись остановлена');}
async function cloudSync(){
 if(!session||busy)return;
 if(!navigator.onLine){statusCloud('Без интернета — данные сохранены на устройстве');return;}
 busy=true;
 try{
  const token=await cloudToken(),id=session.user.id,path='/rest/v1/blinds_state?user_id=eq.'+encodeURIComponent(id),rows=await requestCloud(path,'GET',undefined,token),remote=rows[0],local=stateCloud(),base=meta?.user===id?meta:null;
  if(!remote){if(base){showConflict({revision:0,data:null});return;}const r=await requestCloud('/rest/v1/blinds_state','POST',{user_id:id,data:local,revision:1,updated_at:new Date().toISOString()},token,'return=representation');await saveMeta(r[0]);}
  else {
   let merged;
   if(!base){if(sameCloud(sharedCloud(local),sharedCloud(remote.data)))merged=sharedCloud(local);else if(pristineCloud(local))merged=sharedCloud(remote.data);else{showConflict(remote);return;}}
   else {try{if(!base.hashes){await saveMeta({revision:base.revision,data:base.data});}merged=await mergeHashesCloud(base.hashes||await fingerprintCloud(base.data),local,remote.data);}catch(e){showConflict(remote);return;}}
   clearConflict();let row=remote;
   if(!sameCloud(merged,sharedCloud(remote.data))){
    const r=await requestCloud(path+'&revision=eq.'+remote.revision,'PATCH',{data:{...merged,order:remote.data.order||local.order},revision:remote.revision+1,updated_at:new Date().toISOString()},token,'return=representation');
    if(!r.length){statusCloud('Облако изменилось, повторная проверка');return;}row=r[0];cloudToast('Синхронизировано с облаком');
   }
   // Edits made while the network request was pending must survive.
   const now=stateCloud();let next;
   try{next=mergeCloud(local,now,row.data);}catch(e){showConflict(row);return;}
   if(!sameCloud(sharedCloud(now),sharedCloud(next))){protectCloud();applying=true;try{settings=next.settings;archive=next.archive;render();persist();if(!sameCloud(sharedCloud(JSON.parse(localStorage.getItem('blinds-v1'))),sharedCloud(next)))throw Error('Не удалось сохранить локальные данные');}finally{applying=false;}}
   await saveMeta(row);
  }
  clearConflict();statusCloud('Синхронизировано · '+new Date().toLocaleTimeString('ru-RU'));
 }catch(e){statusCloud('Синхронизация не выполнена: '+e.message);}finally{busy=false;}
}
async function cloudResolve(keep){if(!conflict||busy)return;if(!confirm(keep?'Заменить облачные данные локальными?':'Заменить локальные данные облачными?'))return;busy=true;try{let token=await cloudToken(),id=session.user.id,row=conflict;if(keep){let local=stateCloud(),r;if(row.data?.order)local.order=row.data.order;if(row.revision===0)r=await requestCloud('/rest/v1/blinds_state','POST',{user_id:id,data:local,revision:1},token,'return=representation');else r=await requestCloud('/rest/v1/blinds_state?user_id=eq.'+encodeURIComponent(id)+'&revision=eq.'+row.revision,'PATCH',{data:local,revision:row.revision+1,updated_at:new Date().toISOString()},token,'return=representation');if(!r.length)throw Error('Облако снова изменилось. Повторите синхронизацию.');await saveMeta(r[0]);}else{if(!row.data)throw Error('Облачная копия отсутствует');await applyCloud(row);}statusCloud('Конфликт разрешён');conflict=null;document.getElementById('cloudConflict').hidden=true;cloudToast('Синхронизировано с облаком');}catch(e){statusCloud('Синхронизация не выполнена: '+e.message); }finally{busy=false;}}
async function cloudLogout(){if(busy)return;if(!confirm('Выйти? Локальные данные останутся на этом устройстве.'))return;busy=true;try{if(session&&navigator.onLine)await requestCloud('/auth/v1/logout','POST',{},await cloudToken());}catch(e){}finally{saveSession(null);conflict=null;document.getElementById('cloudConflict').hidden=true;statusCloud('Локальный режим');busy=false;}}
window.cloudChanged=()=>{if(applying||!session)return;clearTimeout(timer);timer=setTimeout(cloudSync,1800);};
if(session){document.getElementById('cloudLogin').hidden=true;cloudSync();}window.addEventListener('online',cloudSync);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')cloudSync();});window.addEventListener('offline',()=>statusCloud('Без интернета — локальный режим'));setInterval(cloudSync,15000);
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(e=>statusCloud('Офлайн-кэш не установлен: '+e.message));
