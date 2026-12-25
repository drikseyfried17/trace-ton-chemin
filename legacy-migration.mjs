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
