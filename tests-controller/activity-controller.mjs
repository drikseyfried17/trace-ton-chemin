import {openQueue,readLocalCarnet,commitLocalActivity,drain} from './sync-queue.mjs';
import {activityOperation} from './activity-operation.mjs';
// Controller for the isolated development interface; never falls back to whole-carnet writes.
export async function createActivityController({owner,currentOwner,send}){
 if(!owner||currentOwner()!==owner)throw Error('account mismatch');
 const db=await openQueue();
 let busy=false;
 function check(){if(currentOwner()!==owner)throw Error('account mismatch');}
 return {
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
 async sync(){
  check();if(busy)return {status:'busy'};busy=true;
  try{return await drain(db,owner,async(payload,uid)=>{check();return send(payload,uid);},currentOwner);}
  finally{busy=false;}
 },
 close(){db.close();}
 };
}
