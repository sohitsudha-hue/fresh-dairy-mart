/* Run: npm install --no-save playwright && npx playwright install chromium && node verify-v2.cjs
   Browser-level tests use a fake Firebase SDK and intercept WhatsApp, never send a real order.
*/
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const dir=__dirname;
const contentTypes={'.html':'text/html','.css':'text/css','.js':'application/javascript'};
const server=http.createServer((req,res)=>{
  const file=path.join(dir,req.url==='/'?'index.html':req.url.split('?')[0]);
  if(!file.startsWith(dir+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end()}
  res.writeHead(200,{'content-type':contentTypes[path.extname(file)]||'text/plain'});res.end(fs.readFileSync(file));
});
const fakeFiles={
 'firebase-app.js':"export function initializeApp(config,name){return {config,name}}",
 'firebase-auth.js':`export const browserLocalPersistence={},inMemoryPersistence={};export function getAuth(){return {currentUser:null,authStateReady:async()=>{}}};export async function setPersistence(){};export async function signInWithEmailAndPassword(a,email,password){a.currentUser={uid:email==='owner@example.test'&&password==='test-only-password'?'owner-test':'other',email};return {user:a.currentUser}};export async function signInAnonymously(a){a.currentUser={uid:'customer-test',isAnonymous:true};return {user:a.currentUser}};export async function signOut(a){a.currentUser=null}`,
 'firebase-database.js':`export function getDatabase(){return {}};export function ref(d,p){return p};const snapshot=()=>JSON.parse(localStorage.getItem('mock-fdm')||'{}');export async function get(p){const rows=snapshot();let x=rows;for(const k of p.split('/'))x=x?.[k];return {val:()=>x??null}};export async function set(p,value){const rows=snapshot(),parts=p.split('/');let t=rows;for(const k of parts.slice(0,-1))t=t[k]??={};if(value===null)delete t[parts.at(-1)];else t[parts.at(-1)]=value;localStorage.setItem('mock-fdm',JSON.stringify(rows))};export function onValue(p,cb){get(p).then(cb);return ()=>{}};export function serverTimestamp(){return Date.now()};export async function update(p,v){for(const [k,value] of Object.entries(v))await set(p?p+'/'+k:k,value)}`
};
async function test(){
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await context.newPage();await page.route('**/firebase-config.js',r=>r.fulfill({contentType:'application/javascript',body:"const CONFIG={SHOP_NAME:'Fresh Dairy Mart',WHATSAPP:'9779819609168',OWNER_UID:'',FIREBASE:{}}"}));const errors=[];page.on('pageerror',e=>errors.push(e.message));
    let waUrl;await page.route('https://wa.me/**',r=>{waUrl=r.request().url();return r.fulfill({status:200,contentType:'text/html',body:'WhatsApp intercepted for testing'})});
    await page.goto(base);await page.getByRole('heading',{name:'Buffalo Milk',exact:true}).waitFor();
    assert.equal(await page.locator('.card').count(),10);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:dir+'/shop-mobile-test.png'});
    const buffalo=page.locator('.card').filter({has:page.getByRole('heading',{name:'Buffalo Milk',exact:true})});
    await buffalo.getByRole('button',{name:'Add to cart'}).click();
    await buffalo.getByRole('button',{name:'+'}).click();
    const curd=page.locator('.card').filter({has:page.getByRole('heading',{name:'Fresh Curd (Dahi)'})});
    await curd.getByRole('button',{name:'Add to cart'}).click();
    await page.locator('#cartBtn').click();await page.getByRole('button',{name:'Proceed to checkout'}).click();
    await page.locator('[name=name]').fill('Test Customer');await page.locator('[name=phone]').fill('9800000000');await page.locator('[name=address]').fill('Test address');
    assert.match(await page.locator('#sum').innerText(),/Total\s+Rs 190/);
    await page.locator('[name=dm]').selectOption('paid');assert.match(await page.locator('#sum').innerText(),/Total\s+Rs 240/);
    await page.locator('[name=dm]').selectOption('free');await page.getByRole('button',{name:'Place online order'}).click();await page.getByRole('heading',{name:'Online order not confirmed'}).waitFor();await page.getByRole('link',{name:'Send same order on WhatsApp'}).click();await page.waitForURL('https://wa.me/**');
    const url=new URL(waUrl);assert.equal(url.pathname,'/9779819609168');assert.match(url.searchParams.get('text'),/Buffalo Milk.*1 litre/);assert.match(url.searchParams.get('text'),/Fresh Curd/);assert.match(url.searchParams.get('text'),/Total: Rs 190/);
    await page.goto(base+'/admin.html');assert.match(await page.locator('#loginStatus').innerText(),/setup is not complete/);assert.equal(await page.locator('#loginForm').isVisible(),false);
    console.log('PASS: ten original products, mobile layout, multi-item totals, free and paid delivery, correct WhatsApp URL, disabled unconfigured owner login');
    // Configure only a fake backend. No Firebase or WhatsApp requests leave the test.
    await page.unroute('**/firebase-config.js');await page.route('**/firebase-config.js',r=>r.fulfill({contentType:'application/javascript',body:"const CONFIG={SHOP_NAME:'Fresh Dairy Mart',WHATSAPP:'9779819609168',OWNER_UID:'owner-test',FIREBASE:{apiKey:'fake',authDomain:'fake.test',projectId:'fake',databaseURL:'https://fake.test',appId:'fake'}}"}));
    await page.route('https://www.gstatic.com/firebasejs/**',r=>{const file=r.request().url().split('/').pop();return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:fakeFiles[file]||''})});
    await page.reload();await page.locator('#email').fill('other@example.test');await page.locator('#password').fill('test-only-password');await page.locator('#loginBtn').click();await page.locator('#loginStatus').getByText(/This account is not the shop owner/).waitFor();
    await page.locator('#email').fill('owner@example.test');await page.locator('#password').fill('test-only-password');await page.locator('#loginBtn').click();
    await page.getByRole('button',{name:'Products',exact:true}).click();await page.getByRole('button',{name:'Import original catalogue'}).waitFor();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Import original catalogue'}).click();
    await page.getByRole('heading',{name:'Buffalo Milk',exact:true}).waitFor();
    const milk=page.locator('.product-editor').filter({has:page.getByRole('heading',{name:'Buffalo Milk',exact:true})});
    await milk.getByRole('button',{name:'Edit'}).click();await page.locator('[name=price]').fill('130');await page.getByRole('button',{name:'Save product'}).click();
    await page.locator('.product-editor').filter({hasText:'Buffalo Milk'}).getByText('Rs 130 / litre').waitFor();
    await page.getByRole('button',{name:'Add product'}).click();await page.locator('[name=name]').fill('Test Paneer');await page.locator('[name=price]').fill('600');
    await page.locator('#photo').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+n9ioAAAAASUVORK5CYII=','base64')});
    await page.locator('#imagePreview img').waitFor();await page.getByRole('button',{name:'Save product'}).click();
    await page.getByRole('heading',{name:'Test Paneer',exact:true}).waitFor();await page.screenshot({path:dir+'/admin-mobile-test.png'});
    const paneer=page.locator('.product-editor').filter({hasText:'Test Paneer'});assert.equal(await paneer.locator('img').count(),1);
    await paneer.getByRole('button',{name:'Sold out',exact:true}).click();await paneer.getByRole('button',{name:'Restock'}).waitFor();
    await page.locator('#logout').click();await page.goto(base);await page.getByRole('heading',{name:'Test Paneer',exact:true}).waitFor();
    assert.match(await page.locator('.card').filter({hasText:'Buffalo Milk'}).first().innerText(),/Rs 130/);
    assert.equal(await page.locator('.card').filter({hasText:'Test Paneer'}).getByRole('button',{name:'Out of stock today'}).isDisabled(),true);
    // Resolve the synthetic offline request before placing a fresh synthetic online order.
    await page.getByRole('button',{name:'My orders'}).click();
    page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Resolved with shop'}).click();
    await page.getByRole('button',{name:'✕'}).click();
    await page.locator('.card').filter({has:page.getByRole('heading',{name:'Buffalo Milk',exact:true})}).getByRole('button',{name:'Add to cart'}).click();
    await page.locator('#cartBtn').click();await page.getByRole('button',{name:'Proceed to checkout'}).click();
    await page.locator('[name=name]').fill('Test Customer');await page.locator('[name=phone]').fill('9800000000');await page.locator('[name=address]').fill('Test address');
    await page.locator('[name=pm]').selectOption('eSewa');await page.locator('[name=txn]').fill('TEST-REF-001');await page.getByRole('button',{name:'Place online order'}).click();await page.getByRole('heading',{name:'Order sent to shop'}).waitFor();
    await page.goto(base+'/admin.html');await page.locator('#email').fill('owner@example.test');await page.locator('#password').fill('test-only-password');await page.locator('#loginBtn').click();
    await page.getByRole('button',{name:'Orders',exact:true}).click();await page.getByText('Test Customer',{exact:true}).waitFor();await page.locator('[name=status]').selectOption('confirmed');await page.getByRole('button',{name:'Save order status'}).click();await page.getByText('confirmed',{exact:true}).waitFor();await page.locator('[name=amount]').fill('65');await page.locator('[name=verified]').check();await page.getByRole('button',{name:'Save verified record'}).click();await page.getByText('Verified payment record saved.').waitFor();
    await page.getByRole('button',{name:'Payments',exact:true}).click();await page.getByRole('heading',{name:'Payment history – selected dates'}).waitFor();assert.match(await page.locator('#page').innerText(),/Rs 65/);assert.match(await page.locator('#page').innerText(),/TEST-REF-001/);
    assert.deepEqual(errors,[]);
    console.log('PASS: mocked owner-only UI, original catalog seed, price change, add product with photo, stock toggle, customer catalogue sync, cloud order request, owner status/payment recording; no browser errors');
  } finally{await browser.close();server.close()}
}
test().catch(err=>{console.error(err);server.close();process.exitCode=1});

