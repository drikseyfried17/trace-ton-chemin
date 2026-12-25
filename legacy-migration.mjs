import {prepareLegacy} from './legacy-conversion.mjs';
// Import only into an empty remote account. Stable retry identifier, original export untouched.
export async function migrateLegacy(client,owner,raw,archiveId){
 if(!owner||!archiveId)throw Error('Compte et identifiant de migration requis');
 const model=prepareLegacy(raw);
 if(model.issues.length)return {status:'invalid',issues:model.issues};
 const {data:auth,error:authError}=await client.auth.getSession();
 if(authError||auth?.session?.user?.id!==owner)throw Error('Compte différent');
 const {data,error}=await client.rpc('import_legacy',{p_archive:archiveId,p_raw:model.archive});
 if(error)return {status:'blocked',message:error.message};
 const {data:after,error:afterError}=await client.auth.getSession();
 if(afterError||after?.session?.user?.id!==owner)return {status:'verify_required'};
 return {status:'verify_required',receipt:data,expected:{activities:model.activities.length,minutes:model.activities.reduce((n,a)=>n+(a.minutes??0),0),months:model.months.length,recovery:model.recovery.length}};
}

function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x;}
const key=x=>JSON.stringify(canonical(x));
const bag=xs=>xs.map(key).sort();
export function verifyMigration(raw,snapshot){
 const m=prepareLegacy(raw);
 if(m.issues.length||!snapshot||!['activities','months','recovery'].every(k=>Array.isArray(snapshot[k])))return {ok:false,reason:'invalid data'};
 const expected=m.activities.map(a=>[a.date,a.type,a.minutes,a.review,a.mental]);
 const actual=snapshot.activities.filter(a=>!a.deleted_at).map(a=>[a.date,a.type,a.minutes,a.review??{},a.mental??{}]);
 const months=m.months.map(a=>{const [y,n]=a.month.split('-');return [y+'-'+n.padStart(2,'0')+'-01',a.payload];});
 const checks={activities:key(bag(expected))===key(bag(actual)),months:key(bag(months))===key(bag(snapshot.months.map(a=>[a.month,a.payload]))),recovery:key(bag(m.recovery.map(a=>[a.date,a.payload])))===key(bag(snapshot.recovery.map(a=>[a.date,a.payload])))};
 return {ok:Object.values(checks).every(Boolean),checks};
}

// Read-only comparison. Never infer that two identical activities are the same event.
export function planLegacyMerge(raw,remote){
 const model=prepareLegacy(raw);
 if(model.issues.length||!remote||!['activities','months','recovery'].every(k=>Array.isArray(remote[k])))throw Error('invalid migration input');
 const active=remote.activities.filter(a=>!a.deleted_at);
 const signature=a=>key([a.date,a.type,a.minutes,a.review??{},a.mental??{}]);
 const activities=model.activities.map(a=>({sourceKey:a.sourceKey,activity:a,candidates:active.filter(b=>signature(a)===signature(b)).map(b=>b.id),decision:active.some(b=>b.date===a.date)?'review':'proposed_add'}));
 const periods=(source,target,dateOf,targetDate)=>source.map(a=>{const date=dateOf(a),existing=target.find(b=>targetDate(b)===date);return {date,source:a.payload,remote:existing?.payload??null,decision:!existing?'proposed_add':key(existing.payload)===key(a.payload)?'identical':'review'};});
 return {activities,months:periods(model.months,remote.months,a=>{const [y,m]=a.month.split('-');return y+'-'+m.padStart(2,'0')+'-01'},b=>b.month),recovery:periods(model.recovery,remote.recovery,a=>a.date,b=>b.date),name:model.name,archive:model.archive};
}
