// Conversion preparation only; original JSON retained, no writes.
const clone=x=>JSON.parse(JSON.stringify(x));
export function prepareLegacy(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid carnet');
 const activities=[],months=[],recovery=[],issues=[];
 for(const [month,m] of Object.entries(raw)){
 if(month==='name')continue;
 if(!/^\d{4}-(?:[1-9]|1[0-2])$/.test(month)||!m||typeof m!=='object'){issues.push({month,reason:'invalid month'});continue;}
 const [y,mo]=month.split('-').map(Number),max=new Date(Date.UTC(y,mo,0)).getUTCDate();
 const date=d=>{if(!/^\d+$/.test(d)||+d<1||+d>max)throw Error('invalid day');return y+'-'+String(mo).padStart(2,'0')+'-'+String(+d).padStart(2,'0');};
 for(const [d,arr] of Object.entries(m.days||{})){
 if(!Array.isArray(arr)){issues.push({month,d,reason:'invalid activities'});continue;}
 for(const [i,x] of arr.entries()){try{const a=typeof x==='number'?{type:x}:x;if(!a||!Number.isInteger(a.type)||a.type<0||a.type>5)throw Error('invalid type');const min=a.min??null;if(min!==null&&(!Number.isInteger(min)||min<1||min>1440||a.type===4))throw Error('invalid duration');if(a.b!=null&&(typeof a.b!=='object'||Array.isArray(a.b)))throw Error('invalid review');activities.push({sourceKey:month+'/'+d+'/'+i,date:date(d),type:a.type,minutes:min,review:{},mental:clone(a.b||{})});}catch(e){issues.push({month,d,i,reason:e.message});}}
 }
 for(const [d,r] of Object.entries(m.recovery||{})){try{recovery.push({date:date(d),payload:clone(r)});}catch(e){issues.push({month,d,reason:e.message});}}
 const {days,recovery:ignored,...fields}=m;months.push({month,payload:clone(fields)});
 }
 return {name:raw.name??'',activities,months,recovery,issues,archive:clone(raw)};
}
