"use strict";
let C=null, products={}, orders={}, settings={...DEF_SETTINGS,qr:{...DEF_SETTINGS.qr}}, active='dashboard', busy=false;
let records={}, ledgerReady=false, unsubscribeOrders=null, seenOrders=new Set(), newOrderCount=0, lastOrderSync=0, orderSyncState='Not connected';
const statuses=['new','confirmed','preparing','out for delivery','delivered','cancelled'];
const notify=(m,login=false)=>{const a=$(login?'#loginStatus':'#adminStatus');a.hidden=!m;a.textContent=m||'';};
function requireOwner(){if(!C||C.a.currentUser?.uid!==CONFIG.OWNER_UID)throw new Error('Owner login required');return C}
async function login(e){
  e.preventDefault();
  const btn=$('#loginBtn');btn.disabled=true;notify('Signing in…',true);
  try{
    C=await deadline(connect('owner'),12000);
    const result=await deadline(C.auth.signInWithEmailAndPassword(C.a,$('#email').value.trim(),$('#password').value),15000);
    $('#password').value='';
    if(result.user.uid!==CONFIG.OWNER_UID){await C.auth.signOut(C.a);throw new Error('This account is not the shop owner.')}
    // Private collection read verifies the deployed owner-only rule.
    await deadline(dbGet(requireOwner(),'orders'),10000);
    await refresh();
    $('#signedIn').textContent=result.user.email||'Owner';
    $('#login').hidden=true;$('#dashboard').hidden=false;
    notify('');active='dashboard';render();watchOrders();
  }catch(e){
    $('#password').value='';
    if(C?.a.currentUser)try{await C.auth.signOut(C.a)}catch{}
    C=null;notify('Could not log in. Check your owner email/password and Firebase security setup. '+(e.code||e.message),true);
  }finally{btn.disabled=false}
}
async function logout(){
  if(unsubscribeOrders)unsubscribeOrders();unsubscribeOrders=null;records={};ledgerReady=false;newOrderCount=0;seenOrders.clear();
  if(C)try{await C.auth.signOut(C.a)}catch{}
  C=null;products={};orders={};lastOrderSync=0;orderSyncState='Not connected';settings={...DEF_SETTINGS,qr:{...DEF_SETTINGS.qr}};
  $('#page').replaceChildren();$('#dashboard').hidden=true;$('#login').hidden=false;$('#password').value='';notify('Logged out.',true);
}
async function refresh(){
  const c=requireOwner();
  const [p,o,s]=await deadline(Promise.all([dbGet(c,'products'),dbGet(c,'orders'),dbGet(c,'settings')]),12000);
  products=productMap(p);orders=Object.fromEntries(Object.entries(o||{}).filter(([id,v])=>safeId(id)&&v&&typeof v==='object').map(([id,v])=>[id,{...v,id}]));lastOrderSync=Date.now();orderSyncState='Database read succeeded';
  settings={...DEF_SETTINGS,...(s||{}),qr:{...DEF_SETTINGS.qr,...(s?.qr||{})}};
  try{const raw=await deadline(dbGet(c,'businessRecords'),5000);records=raw&&typeof raw==='object'?raw:{};ledgerReady=true;}catch{records={};ledgerReady=false;}
}
async function action(fn,success='Saved successfully.'){
  if(busy)return;
  busy=true;$('#page').inert=true;notify('Saving…');
  try{requireOwner();await deadline(fn(),15000);await refresh();render();notify(success)}
  catch(e){notify('Could not confirm the save. Refresh the page and check before retrying. '+(e.code||e.message));}
  finally{busy=false;$('#page').inert=false;}
}
function render(){
  for(const b of document.querySelectorAll('#adminNav button'))b.classList.toggle('on',b.dataset.tab===active);
  ({dashboard:renderDashboard,products:renderProducts,orders:renderOrders,payments:renderPayments,delivery:renderDelivery,reports:renderReports,customers:renderCustomers,settings:renderSettings}[active])();
}
const field=(label,name,value='',type='text',extra='')=>'<div><label for="f-'+esc(name)+'">'+esc(label)+'</label><input id="f-'+esc(name)+'" name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></div>';
function renderProducts(){
  const list=Object.values(products).sort((a,b)=>(a.sort||0)-(b.sort||0));
  $('#page').innerHTML='<div class="panel"><div class="row"><h2>Products ('+list.length+')</h2><button id="add" class="ok">＋ Add product</button></div><p class="small">Change daily prices, photos and stock. Your customers will see saved changes when they refresh.</p></div>'
    +(!list.length?'<div class="panel"><h3>No products in the online catalogue</h3><p>Load the 10 original shop items and their example prices, or create your own.</p><button id="seed" style="margin-top:8px">Import original catalogue</button></div>':'')
    +list.map(p=>'<article class="panel product-editor"><div class="ph">'+productImage(p)+'</div><div><h3>'+esc(p.name)+'</h3><p>'+rs(p.price)+' / '+esc(p.unit)+'</p><span class="chip '+(p.avail===false?'unpaid':'paid')+'">'+(p.avail===false?'Sold out':'In stock')+'</span><div class="stack"><button data-edit="'+esc(p.id)+'">Edit</button><button class="ghost" data-stock="'+esc(p.id)+'">'+(p.avail===false?'Restock':'Sold out')+'</button></div></div></article>').join('');
  $('#add').onclick=()=>editProduct();
  if($('#seed'))$('#seed').onclick=()=>{if(confirm('Import the original 10 example products and prices? Review prices afterwards.'))action(async()=>{const c=requireOwner();const current=await dbGet(c,'products');if(current&&Object.keys(current).length)throw new Error('Catalogue is no longer empty');await dbSet(c,'products',defaultsMap())},'Original catalogue imported. Please confirm actual prices.')};
  for(const b of document.querySelectorAll('[data-edit]'))b.onclick=()=>editProduct(b.dataset.edit);
  for(const b of document.querySelectorAll('[data-stock]'))b.onclick=()=>{const p=products[b.dataset.stock];if(p)action(()=>dbSet(requireOwner(),'products/'+p.id,{...p,avail:p.avail===false}))};
}
async function imageData(file,maxSide=720,maxLength=500000){
  if(!file)return '';
  if(!file.type.startsWith('image/')||file.size>20*1024*1024)throw new Error('Please use an image smaller than 20 MB.');
  const u=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=u;await img.decode();
    const scale=Math.min(1,maxSide/Math.max(img.width,img.height)), canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    for(const quality of [.86,.72,.56,.4]){const out=canvas.toDataURL('image/jpeg',quality);if(out.length<=maxLength&&safeImage(out))return out;}
    throw new Error('Photo is too large. Try a smaller image.');
  }finally{URL.revokeObjectURL(u)}
}
function editProduct(id){
  const old=products[id]||{name:'',cat:'Milk',unit:'kg',price:0,bulkMin:0,bulkPrice:0,step:1,emoji:'🥛',desc:'',avail:true,image:''};
  let image=safeImage(old.image), imageBusy=false;
  $('#page').innerHTML='<section class="panel"><div class="row"><h2>'+(id?'Edit product':'Add product')+'</h2><button class="ghost" id="backProducts">Back</button></div><form id="productForm"><div class="formgrid">'
    +field('Name','name',old.name,'text','required maxlength="100"')
    +field('Price (Rs)','price',old.price,'number','required min="0" max="1000000" step="1"')
    +field('Unit (kg, litre, pound)','unit',old.unit,'text','required maxlength="30"')
    +field('Category','cat',old.cat,'text','required maxlength="60"')
    +field('Quantity step','step',old.step||1,'number','min="0.1" max="100" step="0.1" required')
    +field('Bulk minimum quantity','bulkMin',old.bulkMin||0,'number','min="0" max="10000" step="0.1"')
    +field('Bulk price per unit (Rs)','bulkPrice',old.bulkPrice||0,'number','min="0" max="1000000" step="1"')
    +field('Emoji (optional)','emoji',old.emoji||'🥛','text','maxlength="16"')
    +'<div class="full"><label for="desc">Description</label><textarea id="desc" name="desc" maxlength="400" rows="3">'+esc(old.desc||'')+'</textarea></div><div class="full"><label><input style="width:auto" name="avail" type="checkbox" '+(old.avail!==false?'checked':'')+'> In stock</label></div><div class="full"><label for="photo">Product photo</label><div id="imagePreview" style="margin:8px 0">'+(image?'<img class="preview" alt="Product preview" src="'+esc(image)+'">':'No photo added')+'</div><input id="photo" type="file" accept="image/*"><button type="button" class="ghost" id="removePhoto" style="margin-top:8px">Remove photo</button><p class="small">Choose a photo from your iPhone. JPEG, PNG and supported camera formats are compressed before saving.</p></div></div><div class="stack"><button type="submit" class="ok" id="saveProduct">Save product</button>'+(id?'<button type="button" class="danger" id="deleteProduct">Delete product</button>':'')+'</div></form></section>';
  $('#backProducts').onclick=renderProducts;
  $('#photo').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;imageBusy=true;$('#saveProduct').disabled=true;
    try{image=await imageData(f);$('#imagePreview').innerHTML='<img class="preview" src="'+esc(image)+'" alt="Product preview">';notify('Photo ready. Tap Save product.')}
    catch(e){notify(e.message)}finally{imageBusy=false;if($('#saveProduct'))$('#saveProduct').disabled=false}
  };
  $('#removePhoto').onclick=()=>{image='';$('#photo').value='';$('#imagePreview').textContent='No photo added'};
  if(id)$('#deleteProduct').onclick=()=>{if(confirm('Delete '+old.name+' from the catalogue? Existing order records will remain.'))action(()=>dbSet(requireOwner(),'products/'+id,null),'Product deleted.')};
  $('#productForm').onsubmit=e=>{
    e.preventDefault();if(imageBusy)return;
    const f=e.target,v=Object.fromEntries(new FormData(f));
    if(!v.name.trim()||!v.cat.trim()||!v.unit.trim())return notify('Name, category and unit are required.');
    if((+v.bulkPrice>0)!==(+v.bulkMin>0)||(+v.bulkPrice>+v.price))return notify('Enter both bulk fields or leave them zero. Bulk price should not exceed regular price.');
    const pid=id||slug(v.name)+'-'+crypto.randomUUID().slice(0,8),p={id:pid,name:v.name.trim(),cat:v.cat.trim(),unit:v.unit.trim(),price:+v.price,bulkPrice:+v.bulkPrice||0,bulkMin:+v.bulkMin||0,step:+v.step,emoji:v.emoji||'🥛',desc:v.desc.trim(),avail:f.elements.avail.checked,image,sort:id?(old.sort||0):Math.max(0,...Object.values(products).map(p=>p.sort||0))+1};
    action(()=>dbSet(requireOwner(),'products/'+pid,p));
  };
}
const orderList=()=>Object.values(orders).sort((a,b)=>(b.ts||0)-(a.ts||0));
const orderItems=o=>Object.values(o.items||{}).filter(i=>i&&typeof i==='object');
const methods=['eSewa','Khalti','Bank','COD'];
const methodLabel=m=>m==='COD'?'Cash on delivery':m==='Bank'?'Bank QR':m;
const num=n=>Number.isFinite(Number(n))?Number(n):0;
const sum=(rows,fn)=>rows.reduce((a,r)=>a+num(fn(r)),0);
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kathmandu',year:'numeric',month:'2-digit',day:'2-digit'});
function dayKey(t=Date.now()){
  if(t===null||t===''||!Number.isFinite(Number(t)))return '';
  const d=new Date(Number(t));if(!Number.isFinite(d.getTime()))return '';
  const parts=Object.fromEntries(dayFormat.formatToParts(d).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
function shiftDay(day,offset){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)}
function validDay(d){return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d&&d<=dayKey();}
let period='today',fromDay='',toDay='',orderQuery='',deliveryFilter='all',paymentQuery='',customerQuery='';
function dates(){
  const today=dayKey(),day=new Date(today+'T12:00:00Z').getUTCDay();
  if(period==='all')return ['0000-01-01','9999-12-31'];
  if(period==='yesterday'){const d=shiftDay(today,-1);return [d,d]}
  if(period==='week')return [shiftDay(today,-((day+6)%7)),today];
  if(period==='month')return [today.slice(0,7)+'-01',today];
  if(period==='custom')return [fromDay||today,toDay||today];
  return [today,today];
}
const orderDay=o=>typeof o.ts==='number'?dayKey(o.ts):'';
const inRange=d=>{const [a,b]=dates();return !!d&&d>=a&&d<=b};
function customerKey(o){return String(o.phone||'').trim()||o.id}
function paymentEntries(id){
  return Object.entries(records[id]?.payments||{}).filter(([k,p])=>safeId(k)&&p&&validDay(p.day)&&methods.includes(p.method)&&typeof p.amount==='number'&&Number.isFinite(p.amount)&&p.amount!==0).map(([key,p])=>({...p,key,orderId:id}));
}
function allPayments(){return Object.keys(records).flatMap(paymentEntries).sort((a,b)=>b.day.localeCompare(a.day)||num(b.recordedAt)-num(a.recordedAt));}
function undated(o){return num(o.paidAmt)-sum(paymentEntries(o.id),p=>p.amount)}
const outstanding=o=>Math.max(0,num(o.total)-num(o.paidAmt));
const paidState=o=>num(o.paidAmt)>0?(outstanding(o)===0?'paid':'partial'):'unpaid';
const deliveryDay=o=>o.status==='delivered'&&validDay(records[o.id]?.delivery?.day)?records[o.id].delivery.day:'';
const pendingReferences=()=>orderList().filter(o=>o.status!=='cancelled'&&o.pm!=='COD'&&String(o.txn||'').trim()&&outstanding(o)>0);
function pendingReferencePanel(){
  const rows=pendingReferences();
  return '<section class="panel"><h3>Customer payment references awaiting review ('+rows.length+')</h3><p class="small">These are customer-reported references, not confirmed receipts. Check your payment app, then record the verified payment below. All dates.</p>'+rows.map(o=>'<div class="oc"><b>'+esc(o.name||'Customer')+'</b><p>'+esc(methodLabel(o.pm))+' • Order '+rs(o.total)+' • Due '+rs(outstanding(o))+'</p><p>Reference: '+esc(o.txn)+'</p><p class="small">'+esc(o.id)+'</p></div>').join('')+(rows.length?'':'<p>No unverified references found in saved orders.</p>')+'</section>';
}
function reportData(){
  const list=orderList(), placed=list.filter(o=>inRange(orderDay(o))), confirmed=placed.filter(o=>!['new','cancelled'].includes(o.status)), nonCancelled=placed.filter(o=>o.status!=='cancelled');
  const payments=allPayments().filter(p=>inRange(p.day)), receipts=payments.filter(p=>p.amount>0);
  const delivered=list.filter(o=>inRange(deliveryDay(o))), deliveries=delivered.filter(o=>o.dm!=='pickup');
  return {placed,confirmed,nonCancelled,payments,receipts,delivered,deliveries,
    sales:sum(confirmed,o=>o.total),fulfilled:sum(delivered,o=>o.total),received:sum(payments,p=>p.amount),
    payingCustomers:new Set(receipts.map(p=>customerKey(orders[p.orderId]||{id:p.orderId}))).size,
    due:sum(nonCancelled,outstanding),pending:nonCancelled.filter(o=>!['delivered','cancelled'].includes(o.status)&&o.dm!=='pickup'),
    undatedAmount:sum(list,o=>Math.max(0,undated(o))),undatedDeliveries:list.filter(o=>o.status==='delivered'&&!deliveryDay(o)),
    mismatches:list.filter(o=>undated(o)<0)
  };
}
function reportFilters(){
  const [a,b]=dates(), labels={today:'Today',yesterday:'Yesterday',week:'This week',month:'This month',custom:'Custom dates',all:'All dates'};
  return '<div class="panel"><div class="row"><h2>Business report</h2><button class="ghost" id="refreshReport">Refresh</button></div><p class="small">Nepal time • NPR • '+esc(period==='all'?'All dates':a===b?a:a+' to '+b)+'</p><label for="period">Report period</label><select id="period">'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'" '+(k===period?'selected':'')+'>'+v+'</option>').join('')+'</select>'+(period==='custom'?'<div class="formgrid"><div><label for="dateFrom">From</label><input id="dateFrom" type="date" max="'+dayKey()+'" value="'+esc(a)+'"></div><div><label for="dateTo">To</label><input id="dateTo" type="date" max="'+dayKey()+'" value="'+esc(b)+'"></div></div>':'')+'</div>';
}
function bindReportFilters(){
  $('#period').onchange=e=>{period=e.target.value;render()};
  if($('#dateFrom'))for(const id of ['dateFrom','dateTo'])$('#'+id).onchange=()=>{const a=$('#dateFrom').value,b=$('#dateTo').value;if(!validDay(a)||!validDay(b)||a>b)return notify('Choose a valid date range.');fromDay=a;toDay=b;render()};
  $('#refreshReport').onclick=()=>action(async()=>{},'Report refreshed.');
}
const tile=(label,value,detail='')=>'<div class="tile report-tile"><small>'+esc(label)+'</small><b>'+esc(value)+'</b>'+(detail?'<p class="small">'+esc(detail)+'</p>':'')+'</div>';
function ledgerNotice(){
  if(!ledgerReady)return '<div class="panel"><h3>Payment and delivery dates not connected</h3><p>Existing order totals remain available. Publish the owner-only database rules to enable dated payments and deliveries. Until then, dates cannot be reported accurately.</p><a class="btn" target="_blank" rel="noopener" href="https://github.com/sohitsudha-hue/fresh-dairy-mart/blob/main/firebase-database-rules.json">Open database rules</a></div>';
  return '';
}
function methodReport(r){
  if(!ledgerReady)return '';
  return '<section class="panel"><h3>Payment methods</h3><p class="small">Verified by owner, net of corrections.</p><div style="overflow-x:auto"><table><thead><tr><th>Method</th><th>Receipts</th><th>Net amount</th></tr></thead><tbody>'+methods.map(m=>{const rows=r.payments.filter(p=>p.method===m);return '<tr><td>'+esc(methodLabel(m))+'</td><td>'+rows.filter(p=>p.amount>0).length+'</td><td>'+rs(sum(rows,p=>p.amount))+'</td></tr>'}).join('')+'</tbody></table></div></section>';
}
function orderConnectionPanel(){return '<section class="panel"><h3>Online order connection</h3><p class="small">'+esc(orderSyncState)+' • '+Object.keys(orders).length+' saved order(s)'+(lastOrderSync?' • Last checked '+esc(fmtDT(lastOrderSync)):'')+'</p><p class="small">Only Firebase-saved orders appear here. Customer references are not payments until verified.</p></section>';}
function renderDashboard(){
  const r=reportData(), stats='<div class="tiles report-tiles">'+
    tile('Confirmed order value',rs(r.sales),'Orders placed in period; excludes new and cancelled')+
    tile('Fulfilled sales',ledgerReady?rs(r.fulfilled):'Not connected','Delivered or picked up in period')+
    tile('Payments received',ledgerReady?rs(r.received):'Not connected',ledgerReady?r.payingCustomers+' paying customers • '+r.receipts.length+' receipts':'Record dates to enable')+
    tile('Outstanding balance',rs(r.due),'Current balance of orders placed in period')+
    tile('Orders placed',String(r.placed.length),r.confirmed.length+' confirmed or fulfilled • '+r.placed.filter(o=>o.status==='new').length+' new')+
    tile('Deliveries completed',ledgerReady?String(r.deliveries.length):'Not connected',''+r.pending.length+' pending deliveries from selected orders')+'</div>';
  const warnings=ledgerReady&&(r.undatedAmount||r.undatedDeliveries.length||r.mismatches.length)?'<div class="panel"><h3>Earlier records needing dates</h3><p>'+rs(r.undatedAmount)+' in payments and '+r.undatedDeliveries.length+' completed orders have no recorded date. Add their actual dates in Payments and Delivery. '+(r.mismatches.length?r.mismatches.length+' orders need payment reconciliation.':'')+'</p></div>':'';
  $('#page').innerHTML=orderConnectionPanel()+reportFilters()+ledgerNotice()+stats+methodReport(r)+pendingReferencePanel()+warnings+'<div class="panel"><h3>Order activity</h3><p class="small">New requests are not confirmed sales. Check prices and payments before confirming.</p>'+r.placed.slice(0,8).map(o=>orderSummary(o)).join('')+(r.placed.length?'':'<p>No orders in this period.</p>')+'<button class="ghost" id="goOrders">View all orders</button></div>';
  bindReportFilters();$('#goOrders').onclick=()=>switchTab('orders');
}
function orderSummary(o){
  return '<div class="oc"><div class="row"><b>'+esc(o.name||'Customer')+'</b><span class="chip '+esc(o.status)+'">'+esc(o.status)+'</span></div><p>'+rs(o.total)+' • '+esc(methodLabel(o.pm))+' • '+esc(paidState(o))+'</p><p class="small" style="overflow-wrap:anywhere">'+esc(o.id)+' • '+esc(orderDay(o))+'</p></div>';
}
function renderReports(){
  renderDashboard();
  const r=reportData();
  const days=[...new Set([...r.placed.map(o=>orderDay(o)),...r.payments.map(p=>p.day),...r.delivered.map(deliveryDay)])].filter(Boolean).sort().reverse();
  $('#page').insertAdjacentHTML('beforeend','<section class="panel"><h3>Daily breakdown</h3><div style="overflow-x:auto"><table><thead><tr><th>Date</th><th>Orders</th><th>Confirmed value</th><th>Receipts (net)</th><th>Delivered</th></tr></thead><tbody>'+days.map(d=>'<tr><td>'+esc(d)+'</td><td>'+r.placed.filter(o=>orderDay(o)===d).length+'</td><td>'+rs(sum(r.confirmed.filter(o=>orderDay(o)===d),o=>o.total))+'</td><td>'+(ledgerReady?rs(sum(r.payments.filter(p=>p.day===d),p=>p.amount)):'—')+'</td><td>'+(ledgerReady?r.deliveries.filter(o=>deliveryDay(o)===d).length:'—')+'</td></tr>').join('')+'</tbody></table></div>'+(days.length?'':'<p>No dated records yet.</p>')+'<button class="ghost" id="downloadReport" style="margin-top:10px">Export daily report (CSV)</button></section>');
  $('#downloadReport').onclick=()=>{
    const lines=['Date,Orders,Confirmed order value NPR,Net recorded receipts NPR,Deliveries completed'];
    for(const d of days)lines.push([d,r.placed.filter(o=>orderDay(o)===d).length,sum(r.confirmed.filter(o=>orderDay(o)===d),o=>o.total),ledgerReady?sum(r.payments.filter(p=>p.day===d),p=>p.amount):'',ledgerReady?r.deliveries.filter(o=>deliveryDay(o)===d).length:''].join(','));
    const u=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=u;a.download='fresh-dairy-report-'+dayKey()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);
  };
}
function paymentForm(o){
  if(!ledgerReady)return '';
  const legacy=undated(o), hasLegacy=legacy>0;
  return '<form data-payment="'+esc(o.id)+'" class="formgrid" style="margin-top:12px"><div class="full"><h3>Record verified payment</h3><p class="small">Check your own payment app or cash receipt first. Enter only the amount received in this transaction, not the full order total again.</p></div><div><label>Action</label><select name="mode"><option value="receive">New payment</option>'+(hasLegacy?'<option value="backfill">Date an earlier recorded payment ('+rs(legacy)+')</option>':'')+'<option value="correction">Decrease recorded amount / correction</option></select></div><div><label>Amount (Rs)</label><input name="amount" type="number" min="1" max="100000000" step="1" required placeholder="Amount verified"></div><div><label>Payment date</label><input name="day" type="date" value="'+dayKey()+'" max="'+dayKey()+'" required></div><div><label>Actual payment method</label><select name="method">'+methods.map(m=>'<option value="'+m+'" '+(o.pm===m?'selected':'')+'>'+esc(methodLabel(m))+'</option>').join('')+'</select></div><div class="full"><label>Verified reference (required for digital receipts)</label><input name="reference" maxlength="100" value="'+esc(o.txn||'')+'" placeholder="Transaction or reference ID"></div><label class="full"><input name="verified" type="checkbox" required style="width:auto"> I checked the receipt in my own account or verified cash / correction.</label><div class="full"><button class="ok" type="submit">Save verified record</button></div></form>';
}
function paymentDetails(o){
  const entries=paymentEntries(o.id).sort((a,b)=>b.day.localeCompare(a.day)||num(b.recordedAt)-num(a.recordedAt));
  return '<p>Received: <b>'+rs(o.paidAmt)+'</b> • Due: '+rs(outstanding(o))+' • <span class="chip '+paidState(o)+'">'+paidState(o)+'</span></p>'+(o.txn?'<p>Customer-reported reference: <b style="overflow-wrap:anywhere">'+esc(o.txn)+'</b> (not verified)</p>':'')+(ledgerReady&&undated(o)>0?'<p class="small">Previously recorded without date: '+rs(undated(o))+'</p>':'')+(entries.length?'<details><summary>Recorded transactions ('+entries.length+')</summary>'+entries.map(p=>'<p class="small">'+esc(p.day)+' • '+esc(methodLabel(p.method))+' • '+rs(p.amount)+' • '+esc(p.reference||'Cash')+'</p>').join('')+'</details>':'');
}
function orderCard(o,{deliveryOnly=false}={}){
  const itemRows=orderItems(o).map(i=>'<li>'+esc(i.name)+' — '+esc(i.qty)+' '+esc(i.unit)+' × '+rs(i.price)+' = '+rs(i.amt)+'</li>').join('');
  const estimated=sum(orderItems(o),i=>i.amt)+num(o.fee);
  const due=outstanding(o), day=deliveryDay(o);
  return '<article class="panel"><div class="row"><b>'+esc(o.name)+'</b><span class="chip '+esc(o.status)+'">'+esc(o.status)+'</span></div><p class="small" style="overflow-wrap:anywhere">'+esc(o.id)+' • '+esc(fmtDT(o.ts))+'</p><p>'+esc(o.phone)+' • '+esc(o.address)+'</p><p>'+esc(DM[o.dm]||o.dm)+' • '+esc(o.type)+' '+esc(o.when||'')+'</p><ul style="padding-left:20px;margin:10px 0">'+itemRows+'</ul>'+(o.note?'<p>Note: '+esc(o.note)+'</p>':'')+'<p><b>Requested total: '+rs(o.total)+'</b> • Item calculation: '+rs(estimated)+'</p><p>Payment method: '+esc(methodLabel(o.pm))+'</p>'+paymentDetails(o)+'<p class="small">Completion date: '+esc(day||(o.status==='delivered'?'Not recorded':'Not completed'))+'</p><form data-order="'+esc(o.id)+'" class="formgrid" style="margin-top:10px"><div><label>Order status</label><select name="status">'+statuses.map(s=>'<option '+(o.status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></div>'+(ledgerReady?'<div><label>Delivery / pickup date (only if completed)</label><input name="deliveryDay" type="date" max="'+dayKey()+'" value="'+esc(day||dayKey())+'"></div>':'<div><label>Received total (Rs; date not recorded)</label><input name="paidAmt" type="number" required min="0" max="100000000" step="1" value="'+esc(o.paidAmt||0)+'"></div>')+'<div class="full stack"><button class="ok">Save order status'+(ledgerReady?'':' / payment')+'</button><a class="btn" href="https://wa.me/977'+esc(/^9[78]\d{8}$/.test(o.phone)?o.phone:'')+'?text='+encodeURIComponent('Hello '+o.name+', regarding Fresh Dairy Mart order '+o.id)+'" target="_blank" rel="noopener">WhatsApp customer</a></div></form>'+(!deliveryOnly?paymentForm(o):'')+'</article>';
}
function sameOrder(old,fresh){return fresh&&fresh.status===old.status&&num(fresh.paidAmt)===num(old.paidAmt)&&num(fresh.total)===num(old.total)}
async function checkFresh(o){
  const c=requireOwner(), fresh=await dbGet(c,'orders/'+o.id);
  if(!sameOrder(o,fresh))throw new Error('The order changed on another device. Refresh before saving.');
  if(ledgerReady){const rec=await dbGet(c,'businessRecords/'+o.id);if(JSON.stringify(rec||{})!==JSON.stringify(records[o.id]||{}))throw new Error('Payment history changed. Refresh before saving.')}
  return c;
}
function bindOrderForms(){
  for(const f of document.querySelectorAll('[data-order]'))f.onsubmit=e=>{
    e.preventDefault();const o=orders[f.dataset.order],v=Object.fromEntries(new FormData(f));if(!o||!statuses.includes(v.status))return notify('Invalid order update.');
    if(ledgerReady&&v.status==='delivered'&&!validDay(v.deliveryDay))return notify('Enter the actual delivery or pickup date.');
    if(v.status==='delivered'&&o.status!=='delivered'&&!confirm('Confirm that this order has actually been delivered or picked up?'))return;
    if(o.status==='delivered'&&v.status!=='delivered'&&!confirm('Remove the existing completion date and reopen or cancel this order?'))return;
    if(!ledgerReady){const amt=+v.paidAmt;if(!Number.isSafeInteger(amt)||amt<0||amt>100000000)return notify('Invalid received amount.');if(amt!==num(o.paidAmt)&&!confirm('Confirm the actual received amount in your account? No payment date can be stored until rules are published.'))return;
      return action(async()=>{const c=await checkFresh(o);await c.db.update(c.db.ref(c.d,'orders/'+o.id),{status:v.status,paidAmt:amt,payStatus:amt>0?(amt>=num(o.total)?'paid':'partial'):'unpaid'});});
    }
    action(async()=>{const c=await checkFresh(o), updates={['orders/'+o.id+'/status']:v.status};if(v.status==='delivered'){updates['businessRecords/'+o.id+'/delivery']={day:v.deliveryDay,recordedAt:c.db.serverTimestamp()};}else if(records[o.id]?.delivery){updates['businessRecords/'+o.id+'/delivery']=null;}if(v.status==='delivered'||records[o.id]?.delivery)updates['businessRecords/'+o.id+'/version']=num(records[o.id]?.version)+1;await c.db.update(c.db.ref(c.d),updates);},'Order status saved.');
  };
  for(const f of document.querySelectorAll('[data-payment]'))f.onsubmit=e=>{
    e.preventDefault();const o=orders[f.dataset.payment],v=Object.fromEntries(new FormData(f)),amount=+v.amount,reference=String(v.reference||'').trim();
    if(!ledgerReady||!o||!v.verified||!validDay(v.day)||!methods.includes(v.method)||!['receive','backfill','correction'].includes(v.mode)||!Number.isSafeInteger(amount)||amount<=0||amount>100000000)return notify('Check the amount, date, method and confirmation.');
    if(v.method!=='COD'&&v.mode!=='correction'&&!reference)return notify('Enter the verified transaction reference.');
    if(v.mode==='backfill'&&amount>undated(o))return notify('This amount exceeds the earlier undated balance.');
    if(v.mode==='correction'&&amount>num(o.paidAmt))return notify('Correction exceeds received amount.');
    const delta=v.mode==='correction'?-amount:amount, next=num(o.paidAmt)+(v.mode==='backfill'?0:delta);
    if(next<0||next>100000000)return notify('Invalid received total.');
    if(v.mode==='receive'&&next>num(o.total)&&!confirm('This would exceed the requested order total. Is this verified overpayment correct?'))return;
    if(v.mode==='correction'&&!confirm('This adds a negative adjustment to the selected date, without deleting history. Continue?'))return;
    const id='P-'+crypto.randomUUID();
    action(async()=>{const c=await checkFresh(o);
      const freshRecords=await dbGet(c,'businessRecords')||{};
      if(v.mode!=='correction'&&reference&&Object.values(freshRecords).some(r=>Object.values(r?.payments||{}).some(p=>p&&p.amount>0&&p.method===v.method&&String(p.reference||'').trim().toLowerCase()===reference.toLowerCase())))throw new Error('This reference is already recorded. Check the payment history instead of entering it twice.');
      const entry={amount:delta,method:v.method,reference,day:v.day,kind:v.mode,recordedAt:c.db.serverTimestamp()};
      const updates={['businessRecords/'+o.id+'/payments/'+id]:entry,['businessRecords/'+o.id+'/version']:num(records[o.id]?.version)+1};
      if(v.mode!=='backfill'){updates['orders/'+o.id+'/paidAmt']=next;updates['orders/'+o.id+'/payStatus']=next>0?(next>=num(o.total)?'paid':'partial'):'unpaid';}
      await c.db.update(c.db.ref(c.d),updates);
    },'Verified payment record saved.');
  };
}
function renderOrders(){
  $('#page').innerHTML=orderConnectionPanel()+'<div class="panel"><div class="row"><h2>Order requests ('+orderList().length+')</h2><button class="ghost" id="refreshOrders">Refresh</button></div><p class="small">Check availability, current prices and payment before confirming.</p><button id="addManualOrder" class="ok">＋ Record missing / shop order</button><label for="searchOrders">Search order, customer, phone or reference</label><input id="searchOrders" type="search" value="'+esc(orderQuery)+'"></div>'+ledgerNotice()+'<div id="orderList"></div>';
  function draw(){orderQuery=$('#searchOrders').value;const q=orderQuery.toLowerCase();$('#orderList').innerHTML=orderList().filter(o=>(o.id+' '+o.name+' '+o.phone+' '+(o.txn||'')).toLowerCase().includes(q)).map(o=>orderCard(o)).join('')||'<p class="panel">No orders found. If you received a WhatsApp order that was not saved online, record it above.</p>';bindOrderForms();}
  $('#searchOrders').oninput=draw;$('#refreshOrders').onclick=()=>action(async()=>{},'Orders refreshed.');$('#addManualOrder').onclick=manualOrder;draw();
}
function manualOrder(){
  $('#page').innerHTML='<section class="panel"><div class="row"><h2>Record missing / shop order</h2><button class="ghost" id="backOrders">Back</button></div><p class="small">Use for a shop sale or an order missing from the online list. Copy its exact FDM order ID if available, to prevent duplicates. Confirm the item value with your customer.</p><form id="manualForm" class="formgrid">'+field('Existing FDM order ID (optional)','id','','text','maxlength="100"')+field('Customer name','name','','text','required maxlength="100"')+field('Nepal mobile number','phone','','tel','required maxlength="16"')+field('Address or landmark','address','','text','required maxlength="400"')+field('Order date','day',dayKey(),'date','required max="'+dayKey()+'"')+field('Products / quantities (summary)','description','','text','required maxlength="100"')+field('Product subtotal (Rs)','sub','','number','required min="1" max="1000000" step="1"')+field('Delivery fee (Rs)','fee',0,'number','required min="0" max="100000" step="1"')+'<div><label>Delivery method</label><select name="dm"><option value="free">Free delivery</option><option value="paid">Paid delivery</option><option value="pickup">Shop pickup</option></select></div><div><label>Payment method</label><select name="pm">'+methods.map(m=>'<option value="'+m+'">'+esc(methodLabel(m))+'</option>').join('')+'</select></div>'+field('Customer-reported reference (optional)','txn','','text','maxlength="100"')+'<div class="full"><button class="ok">Save order request</button></div></form></section>';
  $('#backOrders').onclick=renderOrders;
  $('#manualForm').onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(e.target)), phone=digits(v.phone).replace(/^977(?=9[78]\d{8}$)/,''), id=v.id.trim()||'FDM-'+crypto.randomUUID(), sub=+v.sub, fee=+v.fee;
    if(!safeId(id)||!/^9[78]\d{8}$/.test(phone)||!validDay(v.day)||!v.name.trim()||!v.address.trim()||!v.description.trim()||!Number.isSafeInteger(sub)||sub<1||sub>1000000||!Number.isSafeInteger(fee)||fee<0||fee>100000||(v.dm!=='paid'&&fee!==0)||!['paid','free','pickup'].includes(v.dm)||!methods.includes(v.pm))return notify('Check customer details, date, subtotal and delivery fee.');
    const ts=v.day===dayKey()?Date.now():Date.parse(v.day+'T12:00:00+05:45');
    const order={id,customerUid:'manual-owner',ts,name:v.name.trim(),phone,address:v.address.trim(),type:'Retail',dm:v.dm,items:[{id:'manual-item',name:v.description.trim(),unit:'order',qty:1,price:sub,amt:sub}],sub,fee,total:sub+fee,pm:v.pm,txn:v.txn.trim(),status:'new',payStatus:'unpaid',paidAmt:0};
    action(async()=>{const c=requireOwner(),result=await c.db.runTransaction(c.db.ref(c.d,'orders/'+id),current=>current===null?order:undefined,{applyLocally:false});if(!result.committed)throw new Error('This order ID already exists. Search for it instead.');},'WhatsApp order saved. You can now record its payment.');
  };
}
function renderPayments(){
  const r=reportData(), all=orderList();
  $('#page').innerHTML=orderConnectionPanel()+reportFilters()+ledgerNotice()+'<div class="tiles">'+tile('Net dated receipts',ledgerReady?rs(r.received):'Not connected',r.payingCustomers+' paying customers')+tile('Current total recorded',rs(sum(all,o=>o.paidAmt)),'All orders, including cancelled')+tile('Current outstanding',rs(sum(all.filter(o=>o.status!=='cancelled'),outstanding)),'All active orders')+'</div>'+methodReport(r)+pendingReferencePanel()+'<section class="panel"><h3>Payment history – selected dates</h3><p class="small">A submitted reference is not proof of payment. Records below are manually verified by the owner.</p>'+(ledgerReady?r.payments.map(p=>'<div class="oc"><div class="row"><b>'+esc(orders[p.orderId]?.name||'Order '+p.orderId)+'</b><b>'+rs(p.amount)+'</b></div><p>'+esc(p.day)+' • '+esc(methodLabel(p.method))+' • '+esc(p.kind||'Recorded')+'</p><p class="small" style="overflow-wrap:anywhere">Reference: '+esc(p.reference||'Cash / none')+' • '+esc(p.orderId)+'</p></div>').join('')||'<p>No dated payments in this period.</p>':'<p>Publish database rules to enable dated records.</p>')+'</section><section class="panel"><h3>Record payment for an order</h3><button class="ghost" id="missingPaymentOrder">Record missing order first</button><label for="paymentSearch">Search all orders by name, phone, ID or reference</label><input id="paymentSearch" type="search" value="'+esc(paymentQuery)+'"></section><div id="paymentOrders"></div>';
  bindReportFilters();
  function draw(){paymentQuery=$('#paymentSearch').value;const q=paymentQuery.toLowerCase();
    $('#paymentOrders').innerHTML=all.filter(o=>(o.id+' '+o.name+' '+o.phone+' '+(o.txn||'')+' '+paymentEntries(o.id).map(p=>p.reference).join(' ')).toLowerCase().includes(q)).map(o=>'<article class="panel">'+orderSummary(o)+paymentDetails(o)+(ledgerReady?paymentForm(o):'<p class="small">Use Orders to record the received total until dated records are connected.</p>')+'</article>').join('')||'<p class="panel">No matching order. Open Orders to record a missing WhatsApp order.</p>';bindOrderForms();}
  $('#paymentSearch').oninput=draw;$('#missingPaymentOrder').onclick=()=>switchTab('orders').then(()=>{if(active==='orders')manualOrder()});draw();
}
function renderDelivery(){
  const r=reportData(), all=orderList();
  $('#page').innerHTML=reportFilters()+ledgerNotice()+'<div class="tiles">'+tile('Delivered in period',ledgerReady?String(r.deliveries.length):'Not connected')+tile('Picked up in period',ledgerReady?String(r.delivered.length-r.deliveries.length):'Not connected')+tile('Pending deliveries',String(all.filter(o=>o.dm!=='pickup'&&!['delivered','cancelled'].includes(o.status)).length),'All dates')+'</div><div class="panel"><h3>Delivery records</h3><label for="deliveryFilter">Show</label><select id="deliveryFilter">'+[['all','All orders'],['pending','Pending deliveries – all dates'],['completed','Completed in selected dates'],['undated','Completed with missing date'],['pickup','Shop pickups']].map(([k,v])=>'<option value="'+k+'" '+(deliveryFilter===k?'selected':'')+'>'+v+'</option>').join('')+'</select></div><div id="deliveryList"></div>';
  bindReportFilters();
  function draw(){deliveryFilter=$('#deliveryFilter').value;const list=all.filter(o=>deliveryFilter==='pending'?o.dm!=='pickup'&&!['delivered','cancelled'].includes(o.status):deliveryFilter==='completed'?inRange(deliveryDay(o)):deliveryFilter==='undated'?o.status==='delivered'&&!deliveryDay(o):deliveryFilter==='pickup'?o.dm==='pickup':true);$('#deliveryList').innerHTML=list.map(o=>orderCard(o,{deliveryOnly:true})).join('')||'<p class="panel">No matching deliveries.</p>';bindOrderForms();}
  $('#deliveryFilter').onchange=draw;draw();
}
function renderCustomers(){
  const map=new Map();for(const o of orderList()){const key=customerKey(o);if(!map.has(key))map.set(key,[]);map.get(key).push(o)}
  $('#page').innerHTML='<section class="panel"><div class="row"><h2>Customers ('+map.size+')</h2><button class="ghost" id="refreshCustomers">Refresh</button></div><p class="small">Grouped by customer phone number • all dates.</p><label for="customerSearch">Search customer or phone</label><input id="customerSearch" type="search" value="'+esc(customerQuery)+'"></section><div id="customersList"></div>';
  function draw(){customerQuery=$('#customerSearch').value;const q=customerQuery.toLowerCase();$('#customersList').innerHTML=[...map.values()].filter(list=>list.some(o=>(o.name+' '+o.phone).toLowerCase().includes(q))).map(list=>'<article class="panel"><h3>'+esc(list[0].name)+'</h3><p>'+esc(list[0].phone)+'</p><p>'+list.length+' orders • Requested '+rs(sum(list.filter(o=>o.status!=='cancelled'),o=>o.total))+' • Recorded received '+rs(sum(list,o=>o.paidAmt))+'</p><details><summary>Order history</summary>'+list.map(orderSummary).join('')+'</details></article>').join('')||'<p class="panel">No customers found.</p>'}
  $('#customerSearch').oninput=draw;$('#refreshCustomers').onclick=()=>action(async()=>{},'Customers refreshed.');draw();
}
function renderSettings(){
  const qr={...settings.qr};let uploading=0;
  $('#page').innerHTML='<section class="panel"><h2>Shop settings</h2><p class="small">WhatsApp: +977 9819609168 • Free delivery within 1 km in Malangwa.</p><form id="settingsForm"><div class="formgrid">'+field('Notice banner','notice',settings.notice,'text','maxlength="200"')+field('Delivery fee beyond 1 km (Rs)','feeOutside',settings.feeOutside,'number','required min="0" max="100000" step="1"')+field('eSewa ID','esewaId',settings.esewaId,'text','maxlength="100"')+field('Khalti ID','khaltiId',settings.khaltiId,'text','maxlength="100"')+field('Bank name','bankName',settings.bankName,'text','maxlength="100"')+field('Account number','bankAcc',settings.bankAcc,'text','maxlength="100"')+field('Account holder','bankHolder',settings.bankHolder,'text','maxlength="100"')+'</div><h3 style="margin-top:18px">Payment QR images</h3><p class="small">These payment details are public. Check the QR is readable before accepting payments.</p>'+['esewa','khalti','bank'].map(k=>'<div class="pp"><label>'+esc(k)+' QR image</label><div id="qr-'+k+'">'+(safeImage(qr[k])?'<img src="'+esc(qr[k])+'" alt="'+k+' QR">':'Not set')+'</div><input data-qr="'+k+'" type="file" accept="image/*"><button type="button" class="ghost" data-remove-qr="'+k+'" style="margin-top:8px">Remove</button></div>').join('')+'<button id="saveSettings" class="ok" style="margin-top:14px">Save settings</button></form></section>';
  for(const i of document.querySelectorAll('[data-qr]'))i.onchange=async()=>{if(!i.files[0])return;uploading++;$('#saveSettings').disabled=true;try{const k=i.dataset.qr;qr[k]=await imageData(i.files[0],1000);$('#qr-'+k).innerHTML='<img src="'+esc(qr[k])+'" alt="Payment QR">';notify('QR ready. Verify the preview is scannable before saving.')}catch(e){notify(e.message)}finally{uploading--;if($('#saveSettings'))$('#saveSettings').disabled=uploading>0}};
  for(const b of document.querySelectorAll('[data-remove-qr]'))b.onclick=()=>{qr[b.dataset.removeQr]='';$('#qr-'+b.dataset.removeQr).textContent='Not set'};
  $('#settingsForm').onsubmit=e=>{e.preventDefault();if(uploading)return;const v=Object.fromEntries(new FormData(e.target));action(()=>dbSet(requireOwner(),'settings',{...v,feeOutside:+v.feeOutside,whatsapp:CONFIG.WHATSAPP,qr}))};
}
$('#loginForm').onsubmit=login;
$('#logout').onclick=logout;
async function switchTab(tab){
  if(busy)return;busy=true;$('#page').inert=true;
  try{await refresh();active=tab;if(tab==='orders'){newOrderCount=0;updateOrderBadge();}render();notify('');}
  catch(e){notify('Could not refresh: '+(e.code||e.message))}
  finally{busy=false;$('#page').inert=false;}
}
function updateOrderBadge(){const b=document.querySelector('[data-tab="orders"]');if(b)b.textContent='Orders'+(newOrderCount?' ('+newOrderCount+' new)':'')}
function watchOrders(){
  if(unsubscribeOrders)unsubscribeOrders();
  const c=requireOwner();seenOrders=new Set(Object.keys(orders));newOrderCount=0;updateOrderBadge();
  unsubscribeOrders=c.db.onValue(c.db.ref(c.d,'orders'),snap=>{
    const raw=snap.val()||{},ids=Object.keys(raw).filter(safeId),added=ids.filter(id=>!seenOrders.has(id));
    // Keep the owner state current even when Orders or Payments is already open.
    orders=Object.fromEntries(ids.filter(id=>raw[id]&&typeof raw[id]==='object').map(id=>[id,{...raw[id],id}]));
    seenOrders=new Set(ids);lastOrderSync=Date.now();orderSyncState='Live database connected';
    if(added.length){
      newOrderCount+=added.length;updateOrderBadge();toast(added.length+' new order request(s).');
      if(!busy&&['dashboard','reports'].includes(active))render();
      else if(!busy&&active==='orders'&&$('#orderList')){
        // Insert new cards without wiping an owner’s unsaved payment/status form.
        const q=orderQuery.toLowerCase(),matches=added.map(id=>orders[id]).filter(o=>o&&(o.id+' '+o.name+' '+o.phone+' '+(o.txn||'')).toLowerCase().includes(q));
        if(matches.length){const list=$('#orderList');if(!list.querySelector('article'))list.innerHTML='';list.insertAdjacentHTML('afterbegin',matches.map(o=>orderCard(o)).join(''));bindOrderForms();const h=$('#page h2');if(h)h.textContent='Order requests ('+orderList().length+')';}
      }else if(active==='payments')notify('New order received. Tap Refresh to update the payment list.');
    }
    const status=$('#page h3');if(status&&status.textContent==='Online order connection'){const p=status.parentElement.querySelector('p');if(p)p.textContent=orderSyncState+' • '+ids.length+' saved order(s) • Last checked '+fmtDT(lastOrderSync);}
  },e=>{orderSyncState='Live alerts disconnected';if(C)notify('Live order alerts disconnected. Use Refresh. '+String(e?.code||''));});
}
for(const b of document.querySelectorAll('#adminNav button'))b.onclick=()=>switchTab(b.dataset.tab);
if(!cloud()){$('#loginForm').hidden=true;notify('Owner setup is not complete yet. Firebase must be connected before you can sign in. No public test password is enabled.',true)}

