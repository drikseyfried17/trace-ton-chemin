import {createActivityController} from './activity-controller.mjs';
import {restoreModel} from './carnet-reconstruction.mjs';
export async function connectCarnet(client,owner,currentOwner){
 const check=()=>{if(currentOwner()!==owner)throw Error('account mismatch');};
 check();
 const controller=await createActivityController({owner,currentOwner,send:async(args,uid,name)=>{check();if(uid!==owner)throw Error('account mismatch');const {data,error}=await client.auth.getSession();check();if(error||data?.session?.user?.id!==owner)throw Error('session mismatch');return client.rpc(name,args);}});
 try{
  check();
  if(!await controller.read()){
   const {data,error}=await client.rpc('read_carnet');check();
   if(error||!data||!['activities','months','recovery'].every(k=>Array.isArray(data[k])))throw Error(error?.message||'invalid remote carnet');
   const model=restoreModel(data);
   await controller.initialize(model.db,model.periodVersions);
  }
  check();return controller;
 }catch(e){controller.close();throw e;}
}
