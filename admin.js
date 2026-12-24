"use strict";
let C=null, products={}, orders={}, settings={...DEF_SETTINGS,qr:{...DEF_SETTINGS.qr}}, active='products', busy=false;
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
    notify('');render();
  }catch(e){
    $('#password').value='';
    if(C?.a.currentUser)try{await C.auth.signOut(C.a)}catch{}
    C=null;notify('Could not log in. Check your owner email/password and Firebase security setup. '+(e.code||e.message),true);
  }finally{btn.disabled=false}
}
async function logout(){
  if(C)try{await C.auth.signOut(C.a)}catch{}
  C=null;products={};orders={};settings={...DEF_SETTINGS,qr:{...DEF_SETTINGS.qr}};
  $('#page').replaceChildren();$('#dashboard').hidden=true;$('#login').hidden=false;$('#password').value='';notify('Logged out.',true);
}
async function refresh(){
  const c=requireOwner();
  const [p,o,s]=await deadline(Promise.all([dbGet(c,'products'),dbGet(c,'orders'),dbGet(c,'settings')]),12000);
  products=productMap(p);orders=Object.fromEntries(Object.entries(o||{}).filter(([id,v])=>safeId(id)&&v&&typeof v==='object').map(([id,v])=>[id,{...v,id}]));
  settings={...DEF_SETTINGS,...(s||{}),qr:{...DEF_SETTINGS.qr,...(s?.qr||{})}};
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
  ({products:renderProducts,orders:renderOrders,payments:renderPayments,settings:renderSettings}[active])();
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
function orderCard(o){
  const itemRows=orderItems(o).map(i=>'<li>'+esc(i.name)+' — '+esc(i.qty)+' '+esc(i.unit)+' × '+rs(i.price)+' = '+rs(i.amt)+'</li>').join('');
  const estimated=orderItems(o).reduce((sum,i)=>sum+(Number(i.amt)||0),0)+(Number(o.fee)||0);
  return '<article class="panel"><div class="row"><b>'+esc(o.name)+'</b><span class="chip">'+esc(o.status)+'</span></div><p class="small" style="overflow-wrap:anywhere">'+esc(o.id)+' • '+esc(fmtDT(o.ts))+'</p><p>'+esc(o.phone)+' • '+esc(o.address)+'</p><p>'+esc(DM[o.dm]||o.dm)+' • '+esc(o.type)+' '+esc(o.when||'')+'</p><ul style="padding-left:20px;margin:10px 0">'+itemRows+'</ul>'+(o.note?'<p>Note: '+esc(o.note)+'</p>':'')+'<p><b>Requested total: '+rs(o.total)+'</b> • Calculated from submitted items: '+rs(estimated)+'</p><p>Payment: '+esc(o.pm)+' • '+esc(o.payStatus)+' • Received '+rs(o.paidAmt)+'</p>'+(o.txn?'<p>Reference: '+esc(o.txn)+'</p>':'')+'<form data-order="'+esc(o.id)+'" class="formgrid" style="margin-top:10px"><div><label>Order status</label><select name="status">'+statuses.map(s=>'<option '+(o.status===s?'selected':'')+'>'+s+'</option>').join('')+'</select></div><div><label>Received (Rs)</label><input name="paidAmt" type="number" required min="0" max="100000000" step="1" value="'+esc(o.paidAmt||0)+'"></div><div class="full stack"><button class="ok">Save status / payment</button><a class="btn" href="https://wa.me/977'+esc(/^9[78]\d{8}$/.test(o.phone)?o.phone:'')+'?text='+encodeURIComponent('Hello '+o.name+', regarding Fresh Dairy Mart order '+o.id)+'" target="_blank" rel="noopener">WhatsApp customer</a></div></form></article>';
}
function renderOrders(){
  $('#page').innerHTML='<div class="panel"><div class="row"><h2>Order requests</h2><button class="ghost" id="refreshOrders">Refresh</button></div><p class="small">Verify orders in WhatsApp, current prices, delivery distance and payments before confirming. An online request does not prove a WhatsApp message was sent.</p><label for="searchOrders">Search order, customer or phone</label><input id="searchOrders" type="search"></div><div id="orderList"></div>';
  function draw(){const q=$('#searchOrders').value.toLowerCase();$('#orderList').innerHTML=orderList().filter(o=>(o.id+' '+o.name+' '+o.phone).toLowerCase().includes(q)).map(orderCard).join('')||'<p class="panel">No orders found.</p>';
    for(const f of document.querySelectorAll('[data-order]'))f.onsubmit=e=>{
      e.preventDefault();const o=orders[f.dataset.order],v=Object.fromEntries(new FormData(f)),paidAmt=+v.paidAmt;
      if(!o||!statuses.includes(v.status)||!Number.isFinite(paidAmt)||paidAmt<0)return notify('Invalid order update');
      const payStatus=paidAmt>=o.total?'paid':paidAmt>0?'partial':'unpaid';
      action(async()=>requireOwner().db.update(requireOwner().db.ref(requireOwner().d,'orders/'+o.id),{status:v.status,paidAmt,payStatus}));
    };
  }
  $('#searchOrders').oninput=draw;$('#refreshOrders').onclick=()=>action(async()=>{},'Orders refreshed.');draw();
}
function renderPayments(){
  const all=orderList().filter(o=>o.status!=='cancelled'), paid=all.reduce((s,o)=>s+(Number(o.paidAmt)||0),0),due=all.reduce((s,o)=>s+Math.max(0,(Number(o.total)||0)-(Number(o.paidAmt)||0)),0);
  $('#page').innerHTML='<div class="tiles"><div class="tile"><small>Received</small><b>'+rs(paid)+'</b></div><div class="tile"><small>Requested balance</small><b>'+rs(due)+'</b></div></div><div class="panel"><h2>Payment history</h2><p class="small">Payments must be checked in your own bank, eSewa or Khalti app. To record money received, open Orders and edit the received amount.</p></div>'+all.map(o=>'<article class="panel"><div class="row"><b>'+esc(o.name)+'</b><span class="chip">'+esc(o.payStatus)+'</span></div><p>'+esc(o.pm)+' • '+rs(o.paidAmt)+' received / '+rs(o.total)+'</p><p class="small" style="overflow-wrap:anywhere">'+esc(o.id)+' • '+esc(fmtDT(o.ts))+'</p></article>').join('');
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
for(const b of document.querySelectorAll('#adminNav button'))b.onclick=async()=>{if(busy)return;active=b.dataset.tab;try{await refresh();render();notify('')}catch(e){notify('Could not refresh: '+(e.code||e.message))}};
if(!cloud()){$('#loginForm').hidden=true;notify('Owner setup is not complete yet. Firebase must be connected before you can sign in. No public test password is enabled.',true)}
