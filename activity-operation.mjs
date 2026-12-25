// Pure adapter: prepare individual operations, without touching local or remote storage.
export function activityOperation(month,day,activity,deleted=false){
 if(!activity?.id||!Number.isSafeInteger(activity.version)||activity.version<0)throw Error('missing activity identity');
 if(deleted&&activity.version===0)throw Error('unsynced deletion requires queue reconciliation');
 const [y,m]=month.split('-').map(Number),d=Number(day);
 const date=new Date(Date.UTC(y,m-1,d));
 if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)throw Error('invalid date');
 if(!Number.isInteger(activity.type)||activity.type<0||activity.type>5)throw Error('invalid type');
 const minutes=activity.type===4?null:activity.min;
 if(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>1440))throw Error('invalid duration');
 return {p_id:activity.id,p_expected_version:activity.version,p_date:date.toISOString().slice(0,10),p_type:activity.type,p_minutes:minutes,p_review:{},p_mental:JSON.parse(JSON.stringify(activity.b??{})),p_deleted:deleted};
}
