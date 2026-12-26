"use strict";
const $ = s => document.querySelector(s);
const rs = n => 'Rs ' + Math.round(Number(n)||0).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80) || 'item';
const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
const safeImage = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(s) && s.length <= 500000 ? s : '';
const digits = s => String(s||'').replace(/\D/g,'');
const fmtDT = t => new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Kathmandu',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const DM = {free:'Home delivery (free, within 1 km)',paid:'Home delivery (beyond 1 km)',pickup:'Shop pickup'};
const localRead = (k,fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const localSave = (k,v) => { try { localStorage.setItem(k,JSON.stringify(v)); } catch {} };
function toast(m){const t=document.createElement('div');t.className='toast';t.textContent=m;t.setAttribute('role','status');document.body.appendChild(t);setTimeout(()=>t.remove(),3200)}
const cloud = () => Boolean(CONFIG.OWNER_UID && CONFIG.FIREBASE.apiKey && CONFIG.FIREBASE.databaseURL && CONFIG.FIREBASE.appId && CONFIG.FIREBASE.projectId && CONFIG.FIREBASE.authDomain);
let connection;
const deadline = (p,ms=8000) => { let t; return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(new Error('Connection timed out')),ms)})]).finally(()=>clearTimeout(t)); };
async function connect(role){
  if(!cloud()) throw new Error('Firebase setup is not complete');
  if(!connection) connection=(async()=>{
    const base='https://www.gstatic.com/firebasejs/13.5.1/';
    const [app,auth,db]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-database.js')]);
    const instance=app.initializeApp(CONFIG.FIREBASE,'fdm-'+role), a=auth.getAuth(instance);
    await auth.setPersistence(a, role==='owner'?auth.inMemoryPersistence:auth.browserLocalPersistence);
    await a.authStateReady();
    return {auth,a,db,d:db.getDatabase(instance)};
  })().catch(e=>{connection=null;throw e});
  return connection;
}
let customerLogin;
async function customerSession(){
  if(!customerLogin)customerLogin=(async()=>{
    const c=await connect('customer');
    if(!c.a.currentUser) await c.auth.signInAnonymously(c.a);
    if(!c.a.currentUser?.isAnonymous) throw new Error('Customer session unavailable');
    return c;
  })().finally(()=>{customerLogin=null});
  return customerLogin;
}
const dbGet = async(c,path) => (await c.db.get(c.db.ref(c.d,path))).val();
const dbSet = async(c,path,data) => c.db.set(c.db.ref(c.d,path),data);
const priceFor = (p,q) => (p.bulkPrice>0 && p.bulkMin>0 && q>=p.bulkMin) ? p.bulkPrice : p.price;
const productMap = raw => Object.fromEntries(Object.entries(raw||{}).filter(([id,p])=>safeId(id)&&p&&typeof p.name==='string'&&typeof p.price==='number'&&p.price>=0).map(([id,p])=>[id,{...p,id}]));
function productImage(p){
  const img=safeImage(p.image);
  return img?'<img src="'+esc(img)+'" alt="'+esc(p.name)+'" loading="lazy">':esc(p.emoji||'🥛');
}

