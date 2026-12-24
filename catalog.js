const DEF_PRODUCTS = [
 {name:'Buffalo Milk',cat:'Milk',unit:'litre',price:120,bulkMin:20,bulkPrice:110,step:.5,emoji:'🥛',desc:'Fresh, thick full-cream milk'},
 {name:'Cow Milk',cat:'Milk',unit:'litre',price:90,bulkMin:20,bulkPrice:85,step:.5,emoji:'🥛',desc:'Fresh pure cow milk'},
 {name:'Fresh Curd (Dahi)',cat:'Curd',unit:'kg',price:140,bulkMin:10,bulkPrice:130,step:.5,emoji:'🍶',desc:'Thick set curd, made daily'},
 {name:'Khowa (Khoya)',cat:'Khowa',unit:'kg',price:700,bulkMin:5,bulkPrice:670,step:.5,emoji:'🍮',desc:'For mithai & festival sweets'},
 {name:'Pure Cow Ghee',cat:'Ghee',unit:'kg',price:1500,bulkMin:5,bulkPrice:1450,step:.5,emoji:'🫕',desc:'Aromatic homemade ghee'},
 {name:'Pure Buffalo Ghee',cat:'Ghee',unit:'kg',price:1400,bulkMin:5,bulkPrice:1350,step:.5,emoji:'🫕',desc:'Rich, golden buffalo ghee'},
 {name:'Birthday Cake',cat:'Cakes',unit:'pound',price:700,step:1,emoji:'🎂',desc:'Name & message on cake. Order 1 day ahead'},
 {name:'Marriage / Anniversary Cake',cat:'Cakes',unit:'pound',price:900,step:1,emoji:'🍰',desc:'Multi-tier & custom designs on request'},
 {name:'Party Milk Can (20 L)',cat:'Events & Bulk',unit:'can',price:2300,step:1,emoji:'🛢️',desc:'For marriage, puja, party & festival'},
 {name:'Marriage / Festival Bulk Order',cat:'Events & Bulk',unit:'order',price:0,emoji:'🎉',desc:'Tell us quantity & date — we send a quote'}
];
const DEF_SETTINGS = {
  notice:'', feeOutside:50, whatsapp:CONFIG.WHATSAPP,
  esewaId:'', khaltiId:'', bankName:'', bankAcc:'', bankHolder:'',
  qr:{esewa:'',khalti:'',bank:''}
};
function defaultsMap(){const m={};DEF_PRODUCTS.forEach((p,i)=>{const id=slug(p.name);m[id]={...p,id,avail:true,sort:i}});return m}

