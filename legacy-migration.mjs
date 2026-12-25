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
 const {data:snapshot,error:readError}=await client.rpc('read_carnet');
 const {data:finalAuth,error:finalError}=await client.auth.getSession();
 if(readError||finalError||finalAuth?.session?.user?.id!==owner)return {status:'verify_required',receipt:data};
 const verification=verifyMigration(raw,snapshot);
 return {status:verification.ok?'verified':'verify_required',verification,receipt:data,expected:{activities:model.activities.length,minutes:model.activities.reduce((n,a)=>n+(a.minutes??0),0),months:model.months.length,recovery:model.recovery.length}};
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

export function resolveMergePlan(plan,choices){
 const additions=[],unresolved=[];
 for(const a of plan.activities){
  const choice=choices.activities?.[a.sourceKey]??(a.decision==='proposed_add'?'add':null);
  if(choice==='add')additions.push(a.activity);
  else if(choice==='keep_remote'&&a.candidates.length===1){} 
  else unresolved.push({kind:'activity',key:a.sourceKey});
 }
 const periods=[];
 for(const [kind,rows] of [['month',plan.months],['recovery',plan.recovery]])for(const a of rows){
  if(a.decision==='identical')continue;
  const choice=choices[kind]?.[a.date]??(a.decision==='proposed_add'?'add':null);
  if(choice==='add'&&a.remote===null)periods.push({kind,date:a.date,payload:a.source});
  else if(choice==='keep_remote'&&a.remote!==null){}
  else unresolved.push({kind,key:a.date});
 }
 // Two source rows cannot both be matched to the same remote row.
 const used=new Set();
 for(const a of plan.activities)if(choices.activities?.[a.sourceKey]==='keep_remote'&&a.candidates.length===1){const id=a.candidates[0];if(used.has(id))unresolved.push({kind:'activity',key:a.sourceKey,reason:'duplicate match'});used.add(id);}
 return {ready:unresolved.length===0,additions,periods,unresolved,archive:plan.archive};
}

// Persist the retry identifier before contacting the server; never remove the original export.
export async function migrationTicket(owner,raw,storage){
 if(!owner||!storage)throw Error('migration owner required');
 const bytes=new TextEncoder().encode(key(raw));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const k='trace-migration-ticket:'+owner+':'+hash;
 const existing=storage.getItem(k);
 if(existing)return existing;
 const id=crypto.randomUUID();storage.setItem(k,id);
 if(storage.getItem(k)!==id)throw Error('migration ticket not persisted');
 return id;
}

// Only import explicit exports, never scan another account's browser storage.
export function parseLegacyExport(text){
 const doc=JSON.parse(text);
 if(!doc||![1,2,3,3.1,3.2,3.3,3.4,3.5,3.6].includes(doc.version)||!doc.carnet)throw Error('Format de sauvegarde non reconnu');
 const model=prepareLegacy(doc.carnet);
 if(model.issues.length)throw Error('Le carnet contient des données à vérifier');
 return {raw:model.archive,summary:{name:model.name,activities:model.activities.length,minutes:model.activities.reduce((n,a)=>n+(a.minutes??0),0),months:model.months.length,recovery:model.recovery.length}};
}

// Refuse migration while local work is waiting; refresh only after exact readback.
export async function importConfirmedExport({client,owner,text,storage,controller,confirmed}){
 if(confirmed!==true)return {status:'confirmation_required'};
 const {raw,summary}=parseLegacyExport(text);
 const before=await controller.read();
 if(before?.pending?.length||before?.pendingCount>0)return {status:'local_pending'};
 const ticket=await migrationTicket(owner,raw,storage);
 const result=await migrateLegacy(client,owner,raw,ticket);
 return {...result,summary};
}
