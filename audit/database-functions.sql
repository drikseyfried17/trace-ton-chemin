-- Read-only snapshot for audit, not a deployment migration.
CREATE OR REPLACE FUNCTION public.import_legacy(p_archive uuid, p_raw jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select trace_private.import_legacy(p_archive,p_raw)$function$
;

CREATE OR REPLACE FUNCTION public.read_carnet()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select jsonb_build_object(
'activities',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'date',a.activity_date,'type',a.activity_type,'minutes',a.duration_minutes,'review',a.review,'mental',b.mental_review,'version',a.version,'deleted_at',a.deleted_at) order by a.activity_date,a.id) from public.activities a left join public.activity_private b on b.activity_id=a.id where a.user_id=(select auth.uid())),'[]'::jsonb),
'months',coalesce((select jsonb_agg(jsonb_build_object('month',m.month,'payload',m.payload,'version',m.version) order by m.month) from public.monthly_reviews m where m.user_id=(select auth.uid())),'[]'::jsonb),
'recovery',coalesce((select jsonb_agg(jsonb_build_object('date',r.day,'payload',r.payload,'version',r.version) order by r.day) from public.recovery_days r where r.user_id=(select auth.uid())),'[]'::jsonb))
$function$
;

CREATE OR REPLACE FUNCTION public.save_activity(p_id uuid, p_expected_version bigint, p_date date, p_type smallint, p_minutes integer, p_review jsonb, p_mental jsonb, p_deleted boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select trace_private.save_activity(p_id,p_expected_version,p_date,p_type,p_minutes,p_review,p_mental,p_deleted); $function$
;

CREATE OR REPLACE FUNCTION public.save_period(p_kind text, p_date date, p_expected bigint, p_payload jsonb)
 RETURNS bigint
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select trace_private.save_period(p_kind,p_date,p_expected,p_payload) $function$
;

CREATE OR REPLACE FUNCTION public.sync_activity(p_operation uuid, p_id uuid, p_expected_version bigint, p_date date, p_type smallint, p_minutes integer, p_review jsonb, p_mental jsonb, p_deleted boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select trace_private.sync_activity(p_operation,p_id,p_expected_version,p_date,p_type,p_minutes,p_review,p_mental,p_deleted); $function$
;

CREATE OR REPLACE FUNCTION public.sync_period(p_operation uuid, p_kind text, p_date date, p_expected bigint, p_payload jsonb)
 RETURNS bigint
 LANGUAGE sql
 SET search_path TO ''
AS $function$select trace_private.sync_period(p_operation,p_kind,p_date,p_expected,p_payload)$function$
;

CREATE OR REPLACE FUNCTION trace_private.import_legacy(p_archive uuid, p_raw jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); m record; d record; a jsonb; dt date; t smallint; mins integer; n integer:=0; nr integer:=0; nm integer:=0; prior jsonb;
begin
if u is null or p_archive is null or jsonb_typeof(p_raw) is distinct from 'object' then raise exception 'invalid_archive'; end if;
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':legacy',0));
select payload into prior from trace_private.legacy_archives where user_id=u and archive_id=p_archive;
if found then if prior is distinct from p_raw then raise exception 'archive_id_reused'; end if; return jsonb_build_object('status','already_imported'); end if;
if exists(select 1 from public.activities where user_id=u) or exists(select 1 from public.monthly_reviews where user_id=u) or exists(select 1 from public.recovery_days where user_id=u) or exists(select 1 from trace_private.legacy_archives where user_id=u) then raise exception 'existing_carnet'; end if;
insert into trace_private.legacy_archives(user_id,archive_id,payload) values(u,p_archive,p_raw);
for m in select * from jsonb_each(p_raw) loop
 if m.key='name' then continue; end if;
 if m.key !~ '^[0-9]{4}-([1-9]|1[0-2])$' or jsonb_typeof(m.value) is distinct from 'object' then raise exception 'invalid_month'; end if;
 dt:=make_date(split_part(m.key,'-',1)::int,split_part(m.key,'-',2)::int,1);
 insert into public.monthly_reviews(user_id,month,payload) values(u,dt,m.value-'days'-'recovery'); nm:=nm+1;
 for d in select * from jsonb_each(coalesce(m.value->'days','{}')) loop
  if d.key !~ '^[0-9]+$' then raise exception 'invalid_day'; end if;
  dt:=make_date(split_part(m.key,'-',1)::int,split_part(m.key,'-',2)::int,d.key::int);
  for a in select value from jsonb_array_elements(d.value) loop
   if jsonb_typeof(a)='number' then a:=jsonb_build_object('type',a); end if;
   if jsonb_typeof(a) is distinct from 'object' then raise exception 'invalid_activity'; end if;
   t:=(a->>'type')::smallint; mins:=(a->>'min')::integer;
   perform trace_private.save_activity(gen_random_uuid(),0,dt,t,mins,'{}',coalesce(a->'b','{}'),false); n:=n+1;
  end loop;
 end loop;
 for d in select * from jsonb_each(coalesce(m.value->'recovery','{}')) loop
  if d.key !~ '^[0-9]+$' then raise exception 'invalid_day'; end if;
  dt:=make_date(split_part(m.key,'-',1)::int,split_part(m.key,'-',2)::int,d.key::int);
  insert into public.recovery_days(user_id,day,payload) values(u,dt,d.value); nr:=nr+1;
 end loop;
end loop;
return jsonb_build_object('status','imported','activities',n,'months',nm,'recovery',nr);
end $function$
;

CREATE OR REPLACE FUNCTION trace_private.save_activity(p_id uuid, p_expected_version bigint, p_date date, p_type smallint, p_minutes integer, p_review jsonb, p_mental jsonb, p_deleted boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); v bigint;
begin
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':legacy',0));
if u is null then raise exception 'authentication_required'; end if;
if p_id is null or p_expected_version is null or p_expected_version<0 or p_deleted is null then raise exception 'invalid_input'; end if;
if p_expected_version=0 then
if p_deleted then raise exception 'invalid_input'; end if;
insert into public.activities(id,user_id,activity_date,activity_type,duration_minutes,review) values(p_id,u,p_date,p_type,p_minutes,p_review) on conflict(id) do nothing returning version into v;
else
update public.activities set activity_date=p_date,activity_type=p_type,duration_minutes=p_minutes,review=p_review,version=version+1,updated_at=now(),deleted_at=case when p_deleted then coalesce(deleted_at,now()) else null end where id=p_id and user_id=u and version=p_expected_version returning version into v;
end if;
if v is null then raise exception 'activity_conflict'; end if;
insert into public.activity_private(activity_id,mental_review) values(p_id,p_mental) on conflict(activity_id) do update set mental_review=excluded.mental_review;
return v;
end; $function$
;

CREATE OR REPLACE FUNCTION trace_private.save_period(p_kind text, p_date date, p_expected bigint, p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); v bigint;
begin
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':legacy',0));
if u is null or p_date is null or p_expected is null or p_expected<0 or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'invalid_request'; end if;
if p_kind='month' then
 if extract(day from p_date)<>1 then raise exception 'invalid_month'; end if;
 if p_expected=0 then insert into public.monthly_reviews(user_id,month,payload) values(u,p_date,p_payload) on conflict do nothing returning version into v;
 else update public.monthly_reviews set payload=p_payload,version=version+1,updated_at=now() where user_id=u and month=p_date and version=p_expected returning version into v; end if;
elsif p_kind='recovery' then
 if p_expected=0 then insert into public.recovery_days(user_id,day,payload) values(u,p_date,p_payload) on conflict do nothing returning version into v;
 else update public.recovery_days set payload=p_payload,version=version+1,updated_at=now() where user_id=u and day=p_date and version=p_expected returning version into v; end if;
else raise exception 'invalid_kind'; end if;
if v is null then raise exception 'version_conflict'; end if; return v;
end $function$
;

CREATE OR REPLACE FUNCTION trace_private.sync_activity(p_operation uuid, p_id uuid, p_expected_version bigint, p_date date, p_type smallint, p_minutes integer, p_review jsonb, p_mental jsonb, p_deleted boolean)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); req jsonb; prior trace_private.sync_operations%rowtype; v bigint;
begin
if u is null or p_operation is null then raise exception 'invalid_operation'; end if;
req:=jsonb_build_array(p_id,p_expected_version,p_date,p_type,p_minutes,p_review,p_mental,p_deleted);
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':'||p_operation::text,0));
select * into prior from trace_private.sync_operations where user_id=u and operation_id=p_operation;
if found then
if prior.request_payload is distinct from req then raise exception 'operation_id_reused'; end if;
return prior.result_version;
end if;
v:=trace_private.save_activity(p_id,p_expected_version,p_date,p_type,p_minutes,p_review,p_mental,p_deleted);
insert into trace_private.sync_operations(user_id,operation_id,request_payload,result_version) values(u,p_operation,req,v);
return v;
end; $function$
;

CREATE OR REPLACE FUNCTION trace_private.sync_period(p_operation uuid, p_kind text, p_date date, p_expected bigint, p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); req jsonb; prior jsonb; v bigint;
begin
if u is null or p_operation is null then raise exception 'invalid_request'; end if;
req:=jsonb_build_object('kind',p_kind,'date',p_date,'expected',p_expected,'payload',p_payload);
perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text||':legacy',0));
select request_payload,result_version into prior,v from trace_private.sync_operations where user_id=u and operation_id=p_operation;
if found then if prior is distinct from req then raise exception 'operation_id_reused'; end if; return v; end if;
v:=trace_private.save_period(p_kind,p_date,p_expected,p_payload);
insert into trace_private.sync_operations(user_id,operation_id,request_payload,result_version) values(u,p_operation,req,v);
return v;
end $function$
;
