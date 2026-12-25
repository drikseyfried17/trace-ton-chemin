/* V3.6.2 experimental queue. Not wired to production. */
export function openQueue() {
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('trace-v362-calendar-online-queue',2);
  r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('operations')){const store=db.createObjectStore('operations',{keyPath:'sequence',autoIncrement:true});store.createIndex('owner','owner');store.createIndex('operation',['owner','operationId'],{unique:true});}if(!db.objectStoreNames.contains('carnets'))db.createObjectStore('carnets',{keyPath:'owner'});};
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
 });
}
function tx(db,mode,fn){
 return new Promise((resolve,reject)=>{
  const t=db.transaction('operations',mode);let value;
  t.oncomplete=()=>resolve(value);t.onabort=()=>reject(t.error||new Error('queue aborted'));
  try{const r=fn(t.objectStore('operations'));r.onsuccess=()=>{value=r.result;};}catch(e){t.abort();reject(e);}
 });
}
export function nextExpectedVersion(jobs,payload){
 const previous=jobs.filter(j=>operationKey(j.payload)===operationKey(payload)).at(-1);
 const expected=previous?previous.payload.p_expected_version+1:payload.p_expected_version;
 if(!Number.isSafeInteger(expected)||expected<0)throw new Error('invalid version');
 if(payload.p_deleted&&expected===0)throw new Error('creation acknowledgement required');
 return expected;
}
export async function enqueue(db,owner,payload){
 if(!owner||!payload?.p_id||!Number.isSafeInteger(payload.p_expected_version)||payload.p_expected_version<0)throw new Error('invalid operation');
 const operationId=crypto.randomUUID();
 const copy=structuredClone(payload);
 await new Promise((resolve,reject)=>{
  const t=db.transaction('operations','readwrite'),s=t.objectStore('operations');
  let failure;
  t.oncomplete=()=>resolve();t.onabort=()=>reject(failure||t.error||new Error('queue aborted'));
  const r=s.index('owner').getAll(owner);
  r.onsuccess=()=>{try{copy.p_expected_version=nextExpectedVersion(r.result,copy);s.add({owner,operationId,payload:copy,createdAt:Date.now()});}catch(e){failure=e;t.abort();}};
 });
 return operationId;
}
export function pending(db,owner){if(!owner)throw new Error('owner required');return tx(db,'readonly',s=>s.index('owner').getAll(owner));}
export async function drain(db,owner,send,currentOwner){
 if(globalThis.navigator?.locks)return navigator.locks.request('trace-sync:'+db.name+':'+owner,()=>drainUnlocked(db,owner,send,currentOwner));
 return drainUnlocked(db,owner,send,currentOwner);
}
async function drainUnlocked(db,owner,send,currentOwner){
 if(!owner||currentOwner()!==owner)throw new Error('account mismatch');
 const jobs=await pending(db,owner);
 for(const job of jobs){
  if(currentOwner()!==owner)return {status:'account_changed'};
  let result;
  try{result=await send({...job.payload,p_operation:job.operationId},owner);}catch(e){return {status:'pending',error:String(e)};}
  if(currentOwner()!==owner)return {status:'account_changed'};
  if(result?.error){const message=result.error.message||String(result.error);return {status:/conflict|version mismatch|stale/i.test(message)?'conflict':'pending',error:message,operationId:job.operationId};}
  if(!Number.isSafeInteger(result?.data)||result.data!==job.payload.p_expected_version+1)return {status:'pending',error:'invalid acknowledgement'};
  await acknowledgeActivity(db,owner,job,result.data);
 }
 return {status:(await pending(db,owner)).length?'pending':'complete'};
}

export function commitLocalActivity(db,owner,snapshot,payload,expectedLocalRevision){
 return commitLocalBatch(db,owner,snapshot,[payload],expectedLocalRevision).then(ids=>ids[0]);
}
export function commitLocalBatch(db,owner,snapshot,payloads,expectedLocalRevision){
 if(!owner||!Array.isArray(payloads)||!payloads.length||!Number.isSafeInteger(expectedLocalRevision)||expectedLocalRevision<0)throw Error('invalid operation');
 const copies=payloads.map(p=>{operationKey(p);return structuredClone(p);}),carnet=structuredClone(snapshot),ids=copies.map(()=>crypto.randomUUID());
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['operations','carnets'],'readwrite'),s=t.objectStore('operations');
  let failure;
  t.oncomplete=()=>resolve(ids);
  t.onabort=()=>reject(failure||t.error||Error('local commit aborted'));
  const r=s.index('owner').getAll(owner);
  r.onsuccess=()=>{try{
   const jobs=r.result;
   copies.forEach((copy,i)=>{
    copy.p_expected_version=nextExpectedVersion(jobs,copy);
    const job={owner,operationId:ids[i],payload:copy,createdAt:Date.now()};
    s.add(job);jobs.push(job);
   });
   const c=t.objectStore('carnets'),previous=c.get(owner);
   previous.onsuccess=()=>{try{
    const revision=nextLocalRevision(previous.result,expectedLocalRevision);
    if(previous.result)preserveConfirmedVersions(carnet,previous.result.snapshot);
    c.put({owner,snapshot:carnet,revision,periodVersions:previous.result?.periodVersions??{}});
   }catch(e){failure=e;t.abort();}};
  }catch(e){failure=e;t.abort();}};
 });
}
export function readLocalCarnet(db,owner){
 if(!owner)throw Error('owner required');
 return new Promise((resolve,reject)=>{
  const t=db.transaction('carnets','readonly'),r=t.objectStore('carnets').get(owner);
  t.oncomplete=()=>resolve(r.result?{snapshot:r.result.snapshot,revision:r.result.revision??0,periodVersions:r.result.periodVersions??{}}:null);
  t.onabort=()=>reject(t.error||Error('read aborted'));
 });
}

export function applyAcknowledgement(snapshot,id,version){
 for(const m of Object.values(snapshot||{})){
  for(const list of Object.values(m?.days||{})){
   for(const a of list)if(a.id===id)a.version=Math.max(a.version??0,version);
  }
 }
 return snapshot;
}
export function acknowledgeActivity(db,owner,job,version){
 if(job.owner!==owner||version!==job.payload.p_expected_version+1)throw Error('invalid acknowledgement');
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['operations','carnets'],'readwrite'),ops=t.objectStore('operations'),c=t.objectStore('carnets');
  let failure;
  t.oncomplete=()=>resolve();t.onabort=()=>reject(failure||t.error||Error('acknowledgement aborted'));
  const queued=ops.get(job.sequence);
  queued.onsuccess=()=>{try{
   if(!queued.result)return;
   if(queued.result.owner!==owner||queued.result.operationId!==job.operationId)throw Error('acknowledgement mismatch');
   const r=c.get(owner);
   r.onsuccess=()=>{try{
    if(r.result){const record=r.result;if(job.payload.p_kind){record.periodVersions??={};const k=operationKey(job.payload);record.periodVersions[k]=Math.max(record.periodVersions[k]??0,version);}else applyAcknowledgement(record.snapshot,job.payload.p_id,version);record.revision=nextLocalRevision(record,record.revision);c.put(record);}
    ops.delete(job.sequence);
   }catch(e){failure=e;t.abort();}};
  }catch(e){failure=e;t.abort();}};
 });
}

export function preserveConfirmedVersions(next,previous){
 const versions=new Map();
 for(const m of Object.values(previous||{}))for(const list of Object.values(m?.days||{}))for(const a of list)if(a.id&&Number.isSafeInteger(a.version))versions.set(a.id,a.version);
 for(const m of Object.values(next||{}))for(const list of Object.values(m?.days||{}))for(const a of list)if(versions.has(a.id))a.version=Math.max(a.version??0,versions.get(a.id));
 return next;
}

export function nextLocalRevision(record,expected){
 const current=record?.revision??0;
 if(current!==expected)throw Error('local_carnet_conflict');
 if(!Number.isSafeInteger(current+1))throw Error('invalid revision');
 return current+1;
}

export function operationKey(p){
 if(p?.p_id&&!p.p_kind)return 'activity:'+p.p_id;
 if(['month','recovery'].includes(p?.p_kind)&&typeof p.p_date==='string')return p.p_kind+':'+p.p_date;
 throw Error('invalid operation kind');
}
export function rpcOperation(p){
 if(p.p_kind){const {p_expected_version,...rest}=p;return {name:'sync_period',args:{...rest,p_expected:p_expected_version}};}
 return {name:'sync_activity',args:p};
}

export function initializeRemoteCarnet(db,owner,snapshot,periodVersions){
 if(!owner)throw Error('owner required');
 return new Promise((resolve,reject)=>{
  const t=db.transaction(['operations','carnets'],'readwrite'),o=t.objectStore('operations'),c=t.objectStore('carnets');let failure,inserted=false;
  t.oncomplete=()=>resolve(inserted);t.onabort=()=>reject(failure||t.error||Error('restore aborted'));
  const jobs=o.index('owner').count(owner);
  jobs.onsuccess=()=>{const existing=c.get(owner);existing.onsuccess=()=>{try{
   if(jobs.result||existing.result)return;
   c.add({owner,snapshot:structuredClone(snapshot),periodVersions:structuredClone(periodVersions),revision:1});inserted=true;
  }catch(e){failure=e;t.abort();}};};
 });
}

export function replaceCleanCarnet(db,owner,expected,snapshot,periodVersions){
 return new Promise((resolve,reject)=>{
 const t=db.transaction(['operations','carnets'],'readwrite'),o=t.objectStore('operations'),c=t.objectStore('carnets');let replaced=false;
 t.oncomplete=()=>resolve(replaced);t.onabort=()=>reject(t.error||Error('refresh aborted'));
 const count=o.index('owner').count(owner);
 count.onsuccess=()=>{if(count.result)return;const r=c.get(owner);r.onsuccess=()=>{const old=r.result;if(!old||old.revision!==expected)return;if(JSON.stringify(old.snapshot)===JSON.stringify(snapshot)&&JSON.stringify(old.periodVersions)===JSON.stringify(periodVersions))return;c.put({owner,snapshot,periodVersions,revision:expected+1});replaced=true;};};
 });
}
