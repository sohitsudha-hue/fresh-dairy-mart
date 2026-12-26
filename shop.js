"use strict";
const S={products:{},settings:{...DEF_SETTINGS,qr:{...DEF_SETTINGS.qr}},cart:localRead('fdm_cart_v2',{}),cat:'All',q:'',loading:true,blockCheckout:false,warning:'',submitting:false};
const prods=()=>Object.values(S.products).sort((a,b)=>(a.sort||0)-(b.sort||0));
const saveCart=()=>localSave('fdm_cart_v2',S.cart);
const wa=()=>CONFIG.WHATSAPP;
async function boot(){
  if(!cloud()){
    S.products=defaultsMap();
    S.warning='Confirm today’s prices on WhatsApp. Online order tracking is not connected yet.';
  } else {
    try{
      const c=await deadline(connect('customer'));
      const [p,s]=await deadline(Promise.all([dbGet(c,'products'),dbGet(c,'settings')]));
      S.products=productMap(p);
      S.settings={...DEF_SETTINGS,...(s||{}),qr:{...DEF_SETTINGS.qr,...(s?.qr||{})}};
      if(!Object.keys(S.products).length) S.warning='The shop is updating its catalogue. Please contact us on WhatsApp.';
    }catch(e){S.blockCheckout=true;S.warning='Live product prices are unavailable. Please contact us on WhatsApp.';}
  }
  S.loading=false;
  if(!S.cart || typeof S.cart !== 'object' || Array.isArray(S.cart))S.cart={};
  for(const id of Object.keys(S.cart))if(!S.products[id]||S.products[id].avail===false||!(S.products[id].price>0))delete S.cart[id];
  saveCart(); renderAll();
  if(cloud()&&!S.blockCheckout)deadline(customerSession(),15000).catch(err=>{S.warning=saveError(err);renderAll();});
}
/* ---------- shop ---------- */
function renderAll(){
  const n = $('#notice'); n.hidden = !S.settings.notice && !S.warning; n.textContent = [S.warning,S.settings.notice].filter(Boolean).join(' • ');
  const cats = ['All',...new Set(prods().map(p=>p.cat))];
  $('#cats').innerHTML = cats.map(c=>`<button class="${S.cat===c?'on':''}" onclick="setCat(this.dataset.c)" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  const q = S.q.toLowerCase();
  const list = prods().filter(p=>(S.cat==='All'||p.cat===S.cat)&&(!q||(p.name+p.desc+p.cat).toLowerCase().includes(q)));
  $('#grid').innerHTML = list.length ? list.map(card).join('') : '<div class="empty">No products found.</div>';
  const lines = cartLines().length;
  $('#cartBtn').textContent = `🛒 Cart (${lines})`;
}
function card(p){
  const q = Number(S.cart[p.id])||0, ok = p.avail!==false;
  let act;
  if(!ok) act = '<button disabled>Out of stock today</button>';
  else if(!(p.price>0)) act = `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${wa()}?text=${encodeURIComponent('Hello, I want a quote for: '+p.name)}">💬 Ask price</a>`;
  else if(q>0) act = `<div class="step"><button onclick="chg('${p.id}',-1)">−</button><b>${q} ${esc(p.unit)}</b><button onclick="chg('${p.id}',1)">+</button></div>`;
  else act = `<button onclick="chg('${p.id}',1)">Add to cart</button>`;
  return `<div class="card"><div class="ph">${productImage(p)}</div><h3>${esc(p.name)}</h3><div class="d">${esc(p.desc||'')}</div>
  <div class="pr">${p.price>0?`<b>${rs(p.price)}</b> <span>/ ${esc(p.unit)}</span>`:'<b>On request</b>'}</div>
  ${p.bulkPrice>0&&p.bulkMin>0?`<div class="bk">Bulk ${esc(p.bulkMin)}+ ${esc(p.unit)}: ${rs(p.bulkPrice)}</div>`:''}
  <div class="act">${act}</div></div>`;
}
function setCat(c){S.cat=c;renderAll()}
$('#q').addEventListener('input',e=>{S.q=e.target.value;renderAll()});
function chg(id,d){
  const p=S.products[id]; if(!p || p.avail===false || !(p.price>0)) return;
  let q=Math.round(((Number(S.cart[id])||0)+d*(p.step||1))*100)/100;
  if(q<=0) delete S.cart[id]; else S.cart[id]=Math.min(10000,q);
  saveCart(); renderAll(); if(!$('#modal').hidden && S.view==='cart') openCart();
}

/* ---------- modal ---------- */
function openM(html,wide){$('#sheet').className='sheet'+(wide?' wide':'');$('#sheet').innerHTML=html;$('#modal').hidden=false}
function closeM(){if(S.submitting)return;$('#modal').hidden=true;S.view=''}
$('#modal').addEventListener('mousedown',e=>{if(e.target.id==='modal'&&!S.submitting)closeM()});

/* ---------- cart ---------- */
function cartLines(){
  return Object.keys(S.cart).map(id=>{const p=S.products[id];if(!p||p.avail===false||!(p.price>0))return null;const q=Number(S.cart[id]),pr=priceFor(p,q);if(!Number.isFinite(q)||q<=0||q>10000)return null;return{id,name:p.name,unit:p.unit,qty:q,price:pr,bulk:pr!==p.price,amt:Math.round(pr*q)}}).filter(Boolean);
}
function openCart(){
  S.view='cart'; const L=cartLines(), sub=L.reduce((a,l)=>a+l.amt,0);
  openM(`<div class="row"><h2>🛒 Your cart</h2><button class="ghost" onclick="closeM()">✕</button></div>
  ${L.length?L.map(l=>`<div class="line"><div><b>${esc(l.name)}</b><div class="small">${rs(l.price)} / ${esc(l.unit)}${l.bulk?' • bulk price applied ✅':''}</div></div>
   <div class="step"><button onclick="chg('${l.id}',-1)">−</button><b>${l.qty}</b><button onclick="chg('${l.id}',1)">+</button></div><b>${rs(l.amt)}</b></div>`).join('')
   +`<div class="tot big"><span>Subtotal</span><span>${rs(sub)}</span></div><p class="small" style="margin:6px 0 12px">Delivery is chosen at checkout. Free within 1 km of Malangwa.</p>
   <button style="width:100%" onclick="openCheckout()">Proceed to checkout</button>`
   :'<div class="empty">Your cart is empty.</div>'}`);
}

/* ---------- checkout ---------- */
function openCheckout(){
  if(S.submitting)return;
  if(pendingOrders().length){openTrack();return toast('Retry or contact the shop about your pending order before creating another.');}
  if(S.loading || S.blockCheckout) return toast('Live prices unavailable. Please contact us on WhatsApp.');
  S.view='checkout'; const mine={};
  openM(`<div class="row"><h2>Checkout</h2><button class="ghost" onclick="openCart()">← Cart</button></div>
  <form id="cf" onsubmit="submitOrder(event)">
  <label>Your name *</label><input name="name" maxlength="100" autocomplete="name" required value="${esc(mine.name||'')}">
  <label>Mobile number *</label><input name="phone" required inputmode="tel" autocomplete="tel" maxlength="16" placeholder="98XXXXXXXX" value="${esc(mine.phone||'')}">
  <label>Delivery address / landmark *</label><textarea name="address" rows="2" maxlength="400" autocomplete="street-address" required>${esc(mine.address||'')}</textarea>
  <label>Order type</label><select name="type"><option value="Retail">Retail (home use)</option><option value="Bulk">Bulk / Wholesale</option><option value="Event">Marriage / Birthday / Festival</option></select>
  <label>Needed on (date & time, for cakes & events)</label><input type="datetime-local" name="when">
  <label>Delivery</label><select name="dm" onchange="payPanel()">
    <option value="free">🚚 Home delivery – within 1 km of Malangwa (FREE)</option>
    <option value="paid">🏍️ Home delivery – beyond 1 km (${rs(S.settings.feeOutside)})</option>
    <option value="pickup">🏪 Pick up from shop (FREE)</option></select>
  <label>Payment method</label><select name="pm" onchange="payPanel()">
    <option value="COD">💵 Cash on delivery</option><option value="eSewa">eSewa</option><option value="Khalti">Khalti</option><option value="Bank">Bank transfer (QR)</option></select>
  <div id="pp"></div>
  <label>Note (cake name/message, flavour, special request)</label><textarea name="note" rows="2" maxlength="600"></textarea>
  <div id="sum" style="margin-top:12px"></div>
  <button class="ok" style="width:100%;margin-top:10px" id="placeBtn">Place online order</button>
  <p class="small" style="margin-top:6px">Your order is sent to the shop online. WhatsApp is optional after a successful save. Prices, delivery distance and payment are confirmed by the shop.</p></form>`);
  payPanel();
}
function feeFor(dm){return dm==='paid'?Number(S.settings.feeOutside)||0:0}
function payPanel(){
  const f=$('#cf'); if(!f) return; const pm=f.elements.pm.value, dm=f.elements.dm.value, L=cartLines();
  const sub=L.reduce((a,l)=>a+l.amt,0), fee=feeFor(dm), tot=sub+fee, s=S.settings;
  $('#sum').innerHTML=`<div class="tot"><span>Subtotal</span><span>${rs(sub)}</span></div><div class="tot"><span>Delivery</span><span>${fee?rs(fee):'FREE'}</span></div><div class="tot big"><span>Total</span><span>${rs(tot)}</span></div>`;
  const oldTxn=f.elements.txn?.value||''; let h='';
  if(pm!=='COD'){
    const key=pm.toLowerCase(), img=safeImage(s.qr[key]), id=pm==='eSewa'?s.esewaId:pm==='Khalti'?s.khaltiId:'';
    h=`<div class="pp"><b>${pm} • ${rs(tot)}</b>${img?`<div style="margin:8px 0"><img src="${esc(img)}" alt="${pm} QR"></div>`:'<p class="small">No QR added yet. Confirm payment details with the shop before paying.</p>'}
    ${id?`<div>${pm} ID: <b>${esc(id)}</b></div>`:''}
    ${pm==='Bank'&&(s.bankAcc||s.bankName)?`<div>${esc(s.bankName)}<br>A/C: <b>${esc(s.bankAcc)}</b><br>${esc(s.bankHolder)}</div>`:''}
    <label>Transaction / reference ID (optional)</label><input name="txn" maxlength="100" placeholder="Paste after paying">
    <p class="small" style="margin-top:6px">After paying, enter the reference above before placing the order. The shop verifies payment manually; a reference is not proof of receipt.</p></div>`;
  }
  $('#pp').innerHTML=h; if(f.elements.txn) f.elements.txn.value=oldTxn;
}
function makeOrder(v,L){
  const phone=digits(v.phone).replace(/^977(?=9[78]\d{8}$)/,'');
  if(!/^9[78]\d{8}$/.test(phone)) throw new Error('Enter a valid Nepal mobile number');
  if(!v.name.trim()||!v.address.trim()) throw new Error('Enter your name and address');
  if(!L.length) throw new Error('Your cart is empty');
  const sub=L.reduce((a,l)=>a+l.amt,0),fee=feeFor(v.dm);
  const id='FDM-'+crypto.randomUUID();
  return {id,ts:Date.now(),name:v.name.trim(),phone,address:v.address.trim(),type:v.type,when:v.when||'',note:(v.note||'').trim(),
    dm:v.dm,items:L.map(({id,name,unit,qty,price,amt})=>({id,name,unit,qty,price,amt})),sub,fee,total:sub+fee,
    pm:v.pm,txn:(v.txn||'').trim(),status:'new',payStatus:'unpaid',paidAmt:0};
}
function waText(o){
  return 'New order – '+CONFIG.SHOP_NAME+'\nOrder ID: '+o.id+'\nName: '+o.name+'\nPhone: '+o.phone+'\nAddress: '+o.address+'\nType: '+o.type+(o.when?'\nNeeded: '+o.when.replace('T',' '):'')+'\nDelivery: '+DM[o.dm]+'\n\nItems:\n'+o.items.map(i=>'• '+i.name+' – '+i.qty+' '+i.unit+' × '+rs(i.price)+' = '+rs(i.amt)).join('\n')+'\n\nSubtotal: '+rs(o.sub)+'\nDelivery: '+(o.fee?rs(o.fee):'FREE')+'\nTotal: '+rs(o.total)+'\nPayment: '+o.pm+(o.txn?' (Reference: '+o.txn+')':'')+(o.note?'\nNote: '+o.note:'')+'\nPlease confirm availability, price, delivery and payment.';
}
// Pending requests are stored on this device only until Firebase confirms the write.
// Never assign a new ID to a retry: a timed-out write may already have reached the server.
const PENDING_KEY='fdm_pending_orders_v1', HISTORY_KEY='fdm_order_history_v2';
let pendingMemory=[];
function pendingOrders(){
  const raw=localRead(PENDING_KEY,[]);
  const stored=Array.isArray(raw)?raw.filter(o=>o&&safeId(o.id)&&Array.isArray(o.items)):[];
  return [...pendingMemory,...stored.filter(o=>!pendingMemory.some(p=>p.id===o.id))];
}
function rememberPending(o){
  pendingMemory=[o,...pendingOrders().filter(p=>p.id!==o.id)];
  localSave(PENDING_KEY,pendingMemory);
}
function forgetPending(id){pendingMemory=pendingOrders().filter(o=>o.id!==id);localSave(PENDING_KEY,pendingMemory)}
function resolvePending(id){
  if(S.submitting||!pendingOrders().some(p=>p.id===id))return;
  if(!confirm('Only continue if the shop has confirmed this order or told you to cancel it. This removes the local retry, not any order or payment in Firebase. Continue?'))return;
  forgetPending(id);S.cart={};saveCart();renderAll();openTrack();
}
function rememberHistory(o,saved,syncError=''){
  const raw=localRead(HISTORY_KEY,[]), old=Array.isArray(raw)?raw:[];
  localSave(HISTORY_KEY,[{id:o.id,ts:o.ts,items:o.items.map(i=>i.name+' × '+i.qty+' '+i.unit).join(', '),total:o.total,saved,syncError,pm:o.pm,txn:o.txn||''},...old.filter(p=>p.id!==o.id)].slice(0,50));
}
function saveError(err){
  const code=String(err?.code||err?.message||'').toLowerCase();
  if(/operation-not-allowed|admin-restricted-operation/.test(code))return 'Customer sign-in is disabled. Enable Anonymous authentication in Firebase.';
  if(/unauthorized-domain|app-not-authorized/.test(code))return 'Firebase does not allow this website. The shop must check Firebase Authentication settings.';
  if(/permission.denied|permission_denied|http-403|http-401/.test(code))return 'Firebase refused this order. The shop must check the published Realtime Database rules.';
  if(/api.key|invalid.api/.test(code))return 'The shop must check its Firebase web configuration.';
  if(/too-many-requests|quota/.test(code))return 'Firebase is temporarily limiting requests. Contact the shop; do not pay again.';
  if(/timed out|timeout|network|offline|failed to fetch|unavailable|abort/.test(code))return 'The connection to Firebase was interrupted. Retry this same order or contact the shop.';
  if(/session changed/.test(code))return 'Customer session changed. Contact the shop using this order ID.';
  return 'Online saving could not be confirmed. Contact the shop using this order ID.';
}
// HTTPS fallback for networks that block or interrupt the Firebase SDK transport.
// Uses the same customer Firebase ID token and the same database rules, never an admin key.
async function restOrderRequest(c,id,method,data){
  if(!safeId(id)||!['GET','PUT'].includes(method))throw new Error('Invalid order request');
  const token=await deadline(c.a.currentUser.getIdToken(),8000);
  const url=CONFIG.FIREBASE.databaseURL.replace(/\/$/,'')+'/orders/'+encodeURIComponent(id)+'.json?auth='+encodeURIComponent(token);
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const options={method,cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal};
    if(method==='PUT'){options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(data);}
    const response=await fetch(url,options);
    if(!response.ok){const e=new Error('Firebase database request failed');e.code=response.status===401||response.status===403?'database/permission-denied':'database/http-'+response.status;throw e;}
    return await response.json();
  }catch(e){if(e?.name==='AbortError'){const x=new Error('Connection timed out');x.code='database/network-timeout';throw x;}throw e;}
  finally{clearTimeout(timer);}
}
const transportError=e=>/timed out|timeout|network|offline|failed to fetch|unavailable|abort/.test(String(e?.code||e?.message||'').toLowerCase());
async function saveOnline(o){
  if(!cloud())throw new Error('Firebase setup is not complete');
  const c=await deadline(customerSession(),15000), uid=c.a.currentUser.uid;
  if(o.customerUid&&o.customerUid!==uid)throw new Error('Customer session changed');
  o.customerUid=uid;
  rememberPending(o);
  const readExisting=async()=>{
    let found;
    try{found=await deadline(dbGet(c,'orders/'+o.id),5000);}
    catch(e){
      if(!transportError(e))return false; // Missing private order reads can be denied before creation.
      try{found=await restOrderRequest(c,o.id,'GET');}catch{return false;}
    }
    return found?.id===o.id&&found.customerUid===uid;
  };
  if(await readExisting())return;
  try{await deadline(dbSet(c,'orders/'+o.id,o),15000);}
  catch(err){
    if(await readExisting())return; // The first write may have succeeded but lost its acknowledgement.
    if(transportError(err)){
      try{await restOrderRequest(c,o.id,'PUT',o);return;}
      catch(restError){if(await readExisting())return;throw restError;}
    }
    throw err;
  }
}
// Read-only diagnostic: no test order and no payment is created.
async function checkOnlineConnection(){
  const el=$('#syncDiagnostic');if(!el)return;
  el.textContent='Checking Firebase sign-in and catalogue…';
  try{
    if(!cloud())throw new Error('Firebase setup is not complete');
    const c=await deadline(customerSession(),15000);
    const p=await deadline(dbGet(c,'products'),10000);
    if(!p||typeof p!=='object')throw new Error('Catalogue is empty');
    el.textContent='Customer sign-in and catalogue connected. Order writes still depend on the published order rules.';
  }catch(e){el.textContent=saveError(e)+' Error: '+String(e?.code||'connection').replace(/[^a-zA-Z0-9_/-]/g,'');}
}
async function processOrder(o){
  if(S.submitting)return;
  S.submitting=true;
  rememberPending(o);rememberHistory(o,false);
  let saved=false,error='';
  try{await saveOnline(o);saved=true;rememberHistory(o,true);forgetPending(o.id);}
  catch(err){error=saveError(err);rememberHistory(o,false,error);console.warn('Online order save not confirmed',err?.code||err?.message);}
  finally{S.submitting=false;}
  if(saved){S.cart={};saveCart();renderAll();}
  showDone(o,saved,error);
}
async function submitOrder(e){
  e.preventDefault();if(S.submitting)return;
  if(pendingOrders().length){openTrack();return;}
  const v=Object.fromEntries(new FormData(e.target));
  let o;try{o=makeOrder(v,cartLines())}catch(err){return toast(err.message)}
  const button=$('#placeBtn');button.disabled=true;button.textContent='Saving order online…';
  await processOrder(o);
}
async function retryOrder(id){
  if(S.submitting)return;
  const o=pendingOrders().find(p=>p.id===id);
  if(!o)return toast('Pending order not found. Contact the shop with its order ID.');
  openM('<h2>Checking online order…</h2><p>Please wait. Do not pay again.</p>');
  await processOrder(o);
}
function showDone(o,saved,error=''){
  S.view='done';
  const url='https://wa.me/'+wa()+'?text='+encodeURIComponent(waText(o));
  openM('<div style="text-align:center"><h2>'+(saved?'Order sent to shop':'Online order not confirmed')+'</h2><p style="overflow-wrap:anywhere">Order ID: '+esc(o.id)+'</p><p><b>'+rs(o.total)+'</b></p><p style="margin:12px 0">'+(saved?'Your online order request is saved. The shop will confirm it.':esc(error)+' <b>Do not place or pay for the same order again. Keep this order ID before closing the page.</b>')+'</p>'+(o.txn?'<p>Reference: '+esc(o.txn)+' (awaiting shop verification)</p>':'')+(!saved?'<button class="ok" style="width:100%" onclick="retryOrder(\''+esc(o.id)+'\')">Retry online save</button>':'')+'<div class="stack"><a class="btn" href="'+esc(url)+'">'+(saved?'Contact shop on WhatsApp':'Send same order on WhatsApp')+'</a><button class="ghost" onclick="openTrack()">My orders</button><button class="ghost" onclick="closeM()">Close</button></div></div>');
}
async function openTrack(){
  if(S.submitting)return;
  S.view='track';
  openM('<div class="row"><h2>My orders</h2><button class="ghost" onclick="closeM()">✕</button></div><p class="small">History is private to this browser. Online requests are not confirmed sales until the shop accepts them. Never pay twice. If you switch devices, contact the shop with your order ID.</p><div id="tr" style="margin:12px 0">Loading…</div><button class="ghost" onclick="checkOnlineConnection()">Check online connection</button><p class="small" id="syncDiagnostic" role="status"></p><div class="stack"><a class="btn" href="https://wa.me/'+wa()+'">Contact shop</a><button class="ghost" onclick="clearHistory()">Clear this device’s history</button></div>');
  const raw=localRead(HISTORY_KEY,[]), pending=pendingOrders(), history=(Array.isArray(raw)?raw:[]).filter(o=>safeId(o.id));
  for(const p of pending)if(!history.some(o=>o.id===p.id))history.unshift({id:p.id,ts:p.ts,total:p.total,items:p.items.map(i=>i.name+' × '+i.qty+' '+i.unit).join(', '),txn:p.txn});
  const originalTrack=$('#tr');
  let c=null;
  if(cloud()&&history.length){try{c=await deadline(customerSession(),15000)}catch{}}
  const entries=await Promise.all(history.map(async o=>{
    let latest=null;
    if(c){try{latest=await deadline(dbGet(c,'orders/'+o.id),6500)}catch{}}
    const p=pending.find(p=>p.id===o.id);
    if(latest&&p){rememberHistory(p,true);forgetPending(p.id);}
    const ref=latest?.txn||o.txn;
    return '<div class="oc"><b style="overflow-wrap:anywhere">'+esc(o.id)+'</b><div class="small">'+esc(fmtDT(o.ts))+'</div><p>'+esc(o.items)+'</p><p><b>'+rs(latest?.total??o.total)+'</b> • '+esc(latest?.status||(o.saved?'Online saved; current status unavailable':'Online save not confirmed'))+'</p><p class="small">Payment: '+esc(latest?.payStatus||'Not verified')+'</p>'+(ref?'<p class="small">Reference: '+esc(ref)+'</p>':'')+(!latest&&o.syncError?'<p class="small">Last save result: '+esc(o.syncError)+'</p>':'')+(!latest&&p?'<button class="ok" onclick="retryOrder(\''+esc(p.id)+'\')">Retry same order</button><button class="ghost" onclick="resolvePending(\''+esc(p.id)+'\')">Resolved with shop</button>':'')+(!latest?'<p class="small">Contact the shop with this exact ID if the order cannot be retrieved.</p>':'')+'</div>';
  }));
  if($('#tr')===originalTrack)originalTrack.innerHTML=entries.join('')||'<div class="empty">No orders on this device yet.</div>';
}
async function clearHistory(){
  if(pendingOrders().length)return toast('Resolve pending orders with the shop before clearing history.');
  if(!confirm('Clear order history and sign out this browser? This will not delete shop records.'))return;
  localSave('fdm_order_history_v2',[]);
  if(cloud())try{const c=await connect('customer');await c.auth.signOut(c.a)}catch{}
  openTrack();
}
boot();

