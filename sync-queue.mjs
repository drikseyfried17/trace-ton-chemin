/* V3.6.2 experimental queue. Not wired to production. */
export function openQueue() {
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('trace-v362-test-queue',1);
  r.onupgradeneeded=()=>{const store=r.result.createObjectStore('operations',{keyPath:'sequence',autoIncrement:true});store.createIndex('owner','owner');store.createIndex('operation',['owner','operationId'],{unique:true});};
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
export async function enqueue(db,owner,payload){
 if(!owner||!payload?.p_id||!Number.isInteger(payload.p_expected_version))throw new Error('invalid operation');
 const operationId=crypto.randomUUID();
 await tx(db,'readwrite',s=>s.add({owner,operationId,payload:structuredClone(payload),createdAt:Date.now()}));
 return operationId;
}
export function pending(db,owner){if(!owner)throw new Error('owner required');return tx(db,'readonly',s=>s.index('owner').getAll(owner));}
export async function drain(db,owner,send,currentOwner){
 if(!owner||currentOwner()!==owner)throw new Error('account mismatch');
 const jobs=await pending(db,owner);
 for(const job of jobs){
  if(currentOwner()!==owner)return {status:'account_changed'};
  let result;
  try{result=await send({...job.payload,p_operation:job.operationId},owner);}catch(e){return {status:'pending',error:String(e)};}
  if(currentOwner()!==owner)return {status:'account_changed'};
  if(result?.error)return {status:'pending',error:result.error.message||String(result.error)};
  if(!Number.isSafeInteger(result?.data)||result.data<1)return {status:'pending',error:'invalid acknowledgement'};
  await tx(db,'readwrite',s=>s.delete(job.sequence));
 }
 return {status:'complete'};
}
