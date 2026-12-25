import {activityOperation} from './activity-operation.mjs';
export function formOperations(before,after,month,day,periodVersions={}){
 const [y,m]=month.split('-').map(Number),prefix=y+'-'+String(m).padStart(2,'0'),date=prefix+'-'+String(day).padStart(2,'0');
 const old=before[month]??{},next=after[month]??{},ops=[];
 const a=old.days?.[day]??[],b=next.days?.[day]??[];
 if([...a,...b].some(x=>!x.id))throw Error('migration required');
 for(const x of b){const prior=a.find(z=>z.id===x.id);if(!prior||JSON.stringify(prior)!==JSON.stringify(x))ops.push(activityOperation(month,day,x));}
 for(const x of a)if(!b.some(z=>z.id===x.id))ops.push(activityOperation(month,day,x,true));
 const fields=o=>Object.fromEntries(Object.entries(o).filter(([k])=>k!=='days'&&k!=='recovery'));
 const add=(kind,d,payload)=>ops.push({p_kind:kind,p_date:d,p_expected_version:periodVersions[kind+':'+d]??0,p_payload:payload});
 if(JSON.stringify(fields(old))!==JSON.stringify(fields(next)))add('month',prefix+'-01',fields(next));
 if(JSON.stringify(old.recovery?.[day])!==JSON.stringify(next.recovery?.[day])){if(!next.recovery?.[day])throw Error('recovery deletion not supported');add('recovery',date,next.recovery[day]);}
 return ops;
}