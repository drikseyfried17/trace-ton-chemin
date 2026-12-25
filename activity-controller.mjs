import {openQueue,readLocalCarnet,commitLocalActivity,commitLocalBatch,drain,rpcOperation,initializeRemoteCarnet,replaceCleanCarnet,pending} from './sync-queue.mjs';
import {activityOperation} from './activity-operation.mjs';
// Controller for the isolated development interface; never falls back to whole-carnet writes.
export async function createActivityController({owner,currentOwner,send}){
 if(!owner||currentOwner()!==owner)throw Error('account mismatch');
 const db=await openQueue();
 let busy=false;
 function check(){if(currentOwner()!==owner)throw Error('account mismatch');}
 return {
 async initialize(snapshot,periodVersions){check();if(busy)throw Error('local commit busy');busy=true;try{const inserted=await initializeRemoteCarnet(db,owner,snapshot,periodVersions);check();return inserted;}finally{busy=false;}},
 async refresh(fetchModel){check();if(busy)return false;busy=true;try{if((await pending(db,owner)).length)return false;const before=await readLocalCarnet(db,owner);if(!before)return false;const model=await fetchModel();check();return await replaceCleanCarnet(db,owner,before.revision,model.db,model.periodVersions);}finally{busy=false;}},
 async pendingCount(){check();const jobs=await pending(db,owner);check();return jobs.length;},
 async read(){check();const record=await readLocalCarnet(db,owner);check();return record;},
 async commit({snapshot,revision,month,day,activity,deleted=false}){
  check();
  if(busy)throw Error('local commit busy');
  busy=true;
  try{
   const payload=activityOperation(month,day,activity,deleted);
   const operationId=await commitLocalActivity(db,owner,snapshot,payload,revision);
   check();
   return {operationId,record:await readLocalCarnet(db,owner)};
  }finally{busy=false;}
 },
 async commitBatch({snapshot,revision,operations}){
  check();if(busy)throw Error('local commit busy');busy=true;
  try{
   const operationIds=await commitLocalBatch(db,owner,snapshot,operations,revision);
   check();return {operationIds,record:await readLocalCarnet(db,owner)};
  }finally{busy=false;}
 },
 async commitPeriod({snapshot,revision,kind,date,version,payload}){
  check();if(busy)throw Error('local commit busy');busy=true;
  try{
   if(!['month','recovery'].includes(kind)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isSafeInteger(version)||version<0||!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('invalid period');
   if(kind==='month'&&!date.endsWith('-01'))throw Error('invalid month');
   const operationId=await commitLocalActivity(db,owner,snapshot,{p_kind:kind,p_date:date,p_expected_version:version,p_payload:payload},revision);
   check();return {operationId,record:await readLocalCarnet(db,owner)};
  }finally{busy=false;}
 },
 async sync(){
  check();if(busy)return {status:'busy'};busy=true;
  try{return await drain(db,owner,async(payload,uid)=>{check();const rpc=rpcOperation(payload);return send(rpc.args,uid,rpc.name);},currentOwner);}
  finally{busy=false;}
 },
 close(){db.close();}
 };
}
