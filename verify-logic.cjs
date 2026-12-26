// Offline logic and rendering smoke test, using a DOM stub and fake Firebase data.
// Run: node verify-logic.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
function setup(scripts,config={}){
 const elements={};const mem=new Map();const loc={assigned:'',assign(u){this.assigned=u}};
 const element=(s)=>elements[s]??={hidden:false,disabled:false,value:'',innerHTML:'',textContent:'',className:'',elements:{},classList:{toggle(){}},addEventListener(){},setAttribute(){},appendChild(){},remove(){},replaceChildren(){}};
 const ctx=vm.createContext({console,crypto:crypto.webcrypto,URL,Blob,window:{location:loc},localStorage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)},document:{querySelector:element,querySelectorAll:()=>[],createElement:element,body:element('body')},setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,5000)).unref(),clearTimeout,confirm:()=>true,FormData:class {constructor(f){this.f=f;}*[Symbol.iterator](){yield*Object.entries(this.f.data||{})}}});
 const run=s=>vm.runInContext(s,ctx);
 run('const CONFIG='+JSON.stringify({SHOP_NAME:'Fresh Dairy Mart',WHATSAPP:'9779819609168',OWNER_UID:'',FIREBASE:{},...config}));
 for(const filename of ['shared.js','catalog.js',...scripts])run(fs.readFileSync(__dirname+'/'+filename,'utf8'));
 return {run,element,mem,loc};
}
(async()=>{
 let t=setup(['shop.js']);
 assert.equal(t.run('prods().length'),10);assert.match(t.element('#grid').innerHTML,/Buffalo Milk/);
 assert.match(t.element('#notice').textContent,/not connected/);
 assert.equal(t.run('priceFor(S.products["buffalo-milk"],20)'),110);
 t.run('chg("buffalo-milk",1);chg("buffalo-milk",1);chg("fresh-curd-dahi",1)');
 assert.equal(t.run('cartLines().length'),2);assert.equal(t.run('cartLines().reduce((a,i)=>a+i.amt,0)'),190);
 assert.equal(t.run('feeFor("free")'),0);assert.equal(t.run('feeFor("paid")'),50);
 t.run('S.products["cow-milk"].avail=false;chg("cow-milk",1)');assert.equal(t.run('cartLines().length'),2);
 assert.throws(()=>t.run('makeOrder({name:"A",address:"A",phone:"123"},cartLines())'),/valid Nepal/);
 const customer={name:'Test Customer',phone:'+977 9800000000',address:'Test address',type:'Retail',dm:'free',pm:'COD',note:'Test'};
 const order=t.run('makeOrder('+JSON.stringify(customer)+',cartLines())');
 assert.equal(order.total,190);assert.equal(order.phone,'9800000000');assert.equal(order.status,'new');assert.equal(order.paidAmt,0);
 await t.run('submitOrder({preventDefault(){},target:{data:'+JSON.stringify(customer)+'}})');
 const href=t.element('#sheet').innerHTML.match(/href="([^"]+)"/)[1];const url=new URL(href.replace(/&amp;/g,'&'));assert.equal(url.pathname,'/9779819609168');assert.match(url.searchParams.get('text'),/Total: Rs 190/);assert.match(url.searchParams.get('text'),/Buffalo Milk/);assert.match(url.searchParams.get('text'),/Fresh Curd/);
 const history=JSON.parse(t.mem.get('fdm_order_history_v2'));assert.equal(history.length,1);assert(!('address' in history[0]));assert(!('phone' in history[0]));assert.equal(history[0].saved,false);
 assert.match(t.element('#sheet').innerHTML,/Online order not confirmed/);assert.equal(t.loc.assigned,'');
 assert.equal(t.run('safeImage("javascript:alert(1)")'),'');assert.equal(t.run('esc("<script>")'),'&lt;script&gt;');
 console.log('PASS: original catalog, bulk rates, half-unit cart, stock filtering, totals, phone validation, explicit WhatsApp fallback, no contact info in summary history.');
 t=setup(['admin.js']);assert.equal(t.element('#loginForm').hidden,true);assert.match(t.element('#loginStatus').textContent,/No public test password/);assert.throws(()=>t.run('requireOwner()'),/Owner login required/);
 t=setup(['admin.js'],{OWNER_UID:'owner-test',FIREBASE:{apiKey:'fake',authDomain:'fake',projectId:'fake',databaseURL:'fake',appId:'fake'}});
 t.run(`let writes=[];let fakeData={products:defaultsMap(),orders:{},settings:DEF_SETTINGS};const mock={a:{currentUser:{uid:'owner-test',email:'owner@example.test'}},db:{ref:(_,p)=>p,get:async p=>({val:()=>fakeData[p]??null}),set:async(p,v)=>{writes.push([p,v]);const [root,id]=p.split('/');if(id){fakeData[root]??={};if(v===null)delete fakeData[root][id];else fakeData[root][id]=v}else fakeData[root]=v}},d:{}};C=mock;`);
 await t.run('refresh()');t.run('renderProducts()');
 assert.match(t.element('#page').innerHTML,/Buffalo Milk/);
 t.run('C.a.currentUser.uid="other"');assert.throws(()=>t.run('requireOwner()'),/Owner login required/);t.run('C.a.currentUser.uid="owner-test"');
 await t.run('action(()=>dbSet(requireOwner(),"products/buffalo-milk",{...products["buffalo-milk"],price:130}))');
 assert.equal(t.run('products["buffalo-milk"].price'),130);
 await t.run('action(()=>dbSet(requireOwner(),"products/buffalo-milk",{...products["buffalo-milk"],avail:false}))');assert.equal(t.run('products["buffalo-milk"].avail'),false);
 t.run('editProduct("buffalo-milk")');assert.match(t.element('#page').innerHTML,/Save product/);assert.match(t.element('#page').innerHTML,/Product photo/);
 t.run('fakeData.orders={ "FDM-test":{id:"FDM-test",ts:Date.now(),name:"Test Customer",phone:"9800000000",address:"<script>test</script>",status:"new",items:[{name:"Milk",qty:1,unit:"litre",price:130,amt:130}],dm:"free",total:130,paidAmt:100,pm:"COD",payStatus:"partial"}}');
 await t.run('refresh()');assert.match(t.run('orderCard(orders["FDM-test"])'),/&lt;script&gt;/);t.run('renderPayments()');assert.match(t.element('#page').innerHTML,/Rs 100/);
 const rules=JSON.parse(fs.readFileSync(__dirname+'/firebase-database-rules.json')).rules;
 assert.equal(rules['.read'],false);assert.equal(rules['.write'],false);assert.equal(rules.products['.read'],true);assert.match(rules.products['.write'],/auth.uid === '[^']+'/);assert.match(rules.orders.$id['.read'],/customerUid/);assert.match(rules.orders.$id['.write'],/!data.exists\(\)/);assert.equal(rules.track,undefined);
 console.log('PASS: owner lockout, mocked product price/stock changes, owner edit fields, escaped customer text, payment summary, static security-rule checks.');
 console.log('NOTE: real-browser tests and deployed Firebase rule evaluation require a browser binary and configured Firebase project/emulator.');
})().catch(e=>{console.error(e);process.exitCode=1});

