// Reconstruct the legacy display model without discarding server identity.
export function reconstructCarnet(snapshot,name=''){
 const db={name}, identities={}, periods={months:{},recovery:{}};
 const clone=x=>JSON.parse(JSON.stringify(x));
 function dateParts(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error('invalid date');const [y,m,d]=s.split('-').map(Number);return [y+'-'+m,String(d)];}
 function month(k){return db[k]??=( {days:{},recovery:{}} );}
 for(const m of snapshot.months){const [k]=dateParts(m.month);Object.assign(month(k),clone(m.payload));month(k).days={};month(k).recovery={};periods.months[k]=m.version;}
 for(const a of snapshot.activities){if(a.deleted_at)continue;const [k,d]=dateParts(a.date);const list=month(k).days[d]??=[];const key=k+'/'+d+'/'+list.length;list.push({id:a.id,version:a.version,type:a.type,min:a.minutes,b:{...clone(a.review??{}),...clone(a.mental??{})}});identities[key]={id:a.id,version:a.version};}
 for(const r of snapshot.recovery){const [k,d]=dateParts(r.date);month(k).recovery[d]=clone(r.payload);periods.recovery[k+'/'+d]=r.version;}
 return {db,identities,periods};
}
export function findActivity(db,id){
 for(const [month,m] of Object.entries(db)){
  if(!m?.days)continue;
  for(const [day,list] of Object.entries(m.days)){
   const index=list.findIndex(a=>a.id===id);
   if(index!==-1)return {month,day,index,activity:list[index]};
  }
 }
 return null;
}

export function restoreModel(snapshot,name=''){
 const {db}=reconstructCarnet(snapshot,name),periodVersions={};
 for(const m of snapshot.months)periodVersions['month:'+m.month]=m.version;
 for(const r of snapshot.recovery)periodVersions['recovery:'+r.date]=r.version;
 return {db,periodVersions};
}
