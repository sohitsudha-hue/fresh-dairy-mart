const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=name=>fs.readFileSync(name,'utf8');
const rules=JSON.parse(source('firebase-database-rules.json')).rules;
class Snap{
  constructor(v){this.v=v}
  val(){return this.v??null}
  exists(){return this.v!==undefined&&this.v!==null}
  child(k){return new Snap(this.v?.[k])}
  hasChild(k){return this.child(k).exists()}
  hasChildren(ks){return ks?ks.every(k=>this.hasChild(k)):this.v!==null&&typeof this.v==='object'&&Object.keys(this.v).length>0}
  isNumber(){return typeof this.v==='number'&&Number.isFinite(this.v)}
  isString(){return typeof this.v==='string'}
  isBoolean(){return typeof this.v==='boolean'}
}
// Evaluate the checked-in rule expressions against an isolated fixture. This is not
// the Firebase emulator and does not test deployed rules or SDK transport.
function rule(expr,old,next,auth,id){
 if(typeof expr==='boolean')return expr;
 return Function('auth','data','newData','$id','return ('+expr.replace(/\.matches\(/g,'.match(')+')')(auth,new Snap(old),new Snap(next),id);
}
function validate(tree,old,next,auth,id){
 if(next==null)return true;
 if(tree['.validate']&&!rule(tree['.validate'],old,next,auth,id))return false;
 if(typeof next==='object')for(const [k,v] of Object.entries(next)){
   const sub=tree[k]||Object.entries(tree).find(([key])=>key.startsWith('$')&&key!=='$other')?.[1]||tree.$other;
   if(sub&&!validate(sub,old?.[k],v,auth,id))return false;
 }
 return true;
}
const uid='test-customer', anonymous={uid,token:{firebase:{sign_in_provider:'anonymous'}}}, other={uid:'other',token:{firebase:{sign_in_provider:'anonymous'}}};
const ownerUid=rules.orders['.read'].match(/auth.uid === '([^']+)'/)[1];
const owner={uid:ownerUid,token:{firebase:{sign_in_provider:'password'}}};
const db=new Map(), local=new Map(), nodes=new Map();
const $=s=>{if(!nodes.has(s))nodes.set(s,{value:'',innerHTML:'',addEventListener(){},hidden:false});return nodes.get(s)};
let mode='normal', writes=0;
const c={a:{currentUser:{uid,isAnonymous:true}}};
const context=vm.createContext({console,$,DEF_SETTINGS:{qr:{}},CONFIG:{WHATSAPP:'000',SHOP_NAME:'Test'},crypto:require('node:crypto').webcrypto,localRead:(k,f)=>local.has(k)?JSON.parse(local.get(k)):f,localSave:(k,v)=>local.set(k,JSON.stringify(v)),esc:s=>String(s??''),rs:n=>'Rs '+n,DM:{free:'free'},digits:s=>String(s).replace(/\D/g,''),safeId:id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id),deadline:p=>p,cloud:()=>true,customerSession:async()=>c,dbGet:async(c,path)=>{const o=db.get(path);if(!rule(rules.orders.$id['.read'],o,o,anonymous,path.split('/')[1]))throw Error('PERMISSION_DENIED');return structuredClone(o)},dbSet:async(c,path,o)=>{writes++;const old=db.get(path),id=path.split('/')[1];if(mode==='fail'||!rule(rules.orders.$id['.write'],old,o,anonymous,id)||!validate(rules.orders.$id,old,o,anonymous,id))throw Error('PERMISSION_DENIED');db.set(path,structuredClone(o));if(mode==='lost')throw Error('Connection timed out');},toast(){},document:{},URL,Intl,Date,Set,Map,confirm:()=>true});
vm.runInContext(source('shop.js').replace(/\nboot\(\);\s*$/,''),context);
const run=s=>vm.runInContext(s,context);
(async()=>{
 const o=run("makeOrder({name:'Test customer',phone:'9800000000',address:'Test address',type:'Retail',dm:'free',pm:'eSewa',txn:'TEST-REF-001'},[{id:'cow-milk',name:'Cow Milk',unit:'litre',qty:1,price:90,amt:90}])");
 context.o=o;
 await run('saveOnline(o)');
 assert.equal(db.size,1);assert.equal(db.get('orders/'+o.id).txn,'TEST-REF-001');
 assert.equal(db.get('orders/'+o.id).paidAmt,0);assert.equal(writes,1);
 await run('saveOnline(o)');assert.equal(writes,1,'Retry must not create a duplicate');
 assert(!rule(rules.orders.$id['.read'],o,o,other,o.id));
 assert(rule(rules.orders['.read'],null,null,owner,o.id));
 assert(!rule(rules.orders['.read'],null,null,anonymous,o.id));
 assert(!rule(rules.orders.$id['.write'],undefined,{...o,paidAmt:90},anonymous,o.id));
 assert(!rule(rules.orders.$id['.write'],undefined,{...o,payStatus:'paid'},anonymous,o.id));
 assert(!rule(rules.orders.$id['.write'],o,{...o,status:'confirmed'},anonymous,o.id));
 assert(rule(rules.orders.$id['.write'],o,{...o,status:'confirmed'},owner,o.id));
 assert(validate(rules.orders.$id,o,{...o,status:'confirmed',payStatus:'paid',paidAmt:90},owner,o.id));
 const record={version:1,payments:{'P-test':{amount:90,method:'eSewa',reference:'TEST-REF-001',day:'2026-12-26',kind:'receive',recordedAt:Date.now()}}};
 assert(rule(rules.businessRecords['.write'],null,record,owner,o.id));
 assert(!rule(rules.businessRecords['.write'],null,record,anonymous,o.id));
 assert(validate(rules.businessRecords.$id,null,record,owner,o.id));
 assert(!validate(rules.businessRecords.$id,record,{...record,version:2,payments:{'P-test':{...record.payments['P-test'],amount:91}}},owner,o.id));
 context.o2={...o,id:'FDM-test-failed',txn:'TEST-REF-002'};mode='fail';
 await assert.rejects(run('saveOnline(o2)'));assert(run('pendingOrders().some(p=>p.id===o2.id)'));assert.equal(db.size,1);
 mode='normal';await run('saveOnline(o2)');assert.equal(db.size,2);
 context.o3={...o,id:'FDM-test-lost',txn:'TEST-REF-003'};mode='lost';
 await run('saveOnline(o3)');assert.equal(db.size,3);
 assert.match(run("saveError({code:'auth/operation-not-allowed'})"),/Anonymous authentication/);
 context.o4={...o,id:'FDM-test-ui',txn:'TEST-REF-004'};mode='fail';
 await run('processOrder(o4)');
 assert.match($('#sheet').innerHTML,/Online order not confirmed/);
 assert.match($('#sheet').innerHTML,/Retry online save/);
 assert(run('pendingOrders().some(p=>p.id===o4.id)'));
 mode='normal';await run('retryOrder(o4.id)');
 assert.match($('#sheet').innerHTML,/Order sent to shop/);
 assert(!run('pendingOrders().some(p=>p.id===o4.id)'));
 assert.equal(db.get('orders/'+context.o4.id).txn,'TEST-REF-004');
 // Evaluate actual report helpers with a synthetic verified payment and delivery.
 const admin=source('admin.js'), helpers=admin.slice(admin.indexOf('const orderList='),admin.indexOf('function reportFilters()'));
 const AC=vm.createContext({orders:{[o.id]:{...o,ts:new Date('2026-12-26T12:00:00+05:45').getTime(),status:'delivered',paidAmt:90}},records:{[o.id]:{...record,delivery:{day:'2026-12-26',recordedAt:Date.now()}}},safeId:context.safeId,Intl,Date,Set,Map});
 vm.runInContext(helpers,AC);
 const report=vm.runInContext("period='custom';fromDay='2026-12-26';toDay='2026-12-26';reportData()",AC);
 assert.equal(report.placed.length,1);assert.equal(report.received,90);assert.equal(report.payingCustomers,1);assert.equal(report.sales,90);assert.equal(report.deliveries.length,1);
 console.log('PASS: order creation and reference, privacy/owner permissions, rejected forged payment, retries and lost acknowledgement, verified ledger validation, daily totals.');
})().catch(e=>{console.error(e);process.exitCode=1});
