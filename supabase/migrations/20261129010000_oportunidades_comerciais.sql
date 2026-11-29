begin;
create table public.hub_opportunities(
 workspace_id uuid not null references public.hub_workspaces(id) on delete cascade,id uuid not null default gen_random_uuid(),
 lead_id uuid not null,title text not null check(length(btrim(title)) between 1 and 300),
 stage text not null default 'identified' check(stage in('identified','prospecting','contact','qualification','diagnosis_scheduled','diagnosis_done','proposal_draft','proposal_sent','negotiation','contracting','closed')),
 status text not null default 'active' check(status in('active','waiting','paused','no_interest','no_fit','cancelled','won','legacy_won','legacy_lost')),
 owner_id uuid,owner_legacy text not null default '',solution_ids uuid[] not null default '{}',reason text not null default '',resume_on date,
 previous_id uuid,primary_activity_id uuid,is_default boolean not null default false,legacy boolean not null default false,
 legacy_stage text,revision bigint not null default 0,created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 primary key(workspace_id,id),foreign key(workspace_id,lead_id) references public.hub_leads(workspace_id,id) on delete cascade,
 foreign key(workspace_id,previous_id) references public.hub_opportunities(workspace_id,id),
 check(status<>'won' or stage='closed')
);
create unique index opportunities_default on public.hub_opportunities(workspace_id,lead_id) where is_default;
create index opportunities_page on public.hub_opportunities(workspace_id,updated_at desc,id);
alter table public.hub_opportunities enable row level security;
revoke all on public.hub_opportunities from public,anon,authenticated;
grant select on public.hub_opportunities to authenticated;
create policy opportunities_read on public.hub_opportunities for select to authenticated using(public.hub_can(workspace_id,'commercial'));
create function hub_private.opportunity_stage(value text) returns text language sql immutable set search_path='' as $$select case value when 'Em pesquisa' then 'prospecting' when 'Contato planejado' then 'prospecting' when 'Qualificado' then 'qualification' when 'Abordado' then 'contact' when 'Reunião marcada' then 'diagnosis_scheduled' when 'Diagnóstico realizado' then 'diagnosis_done' when 'Proposta enviada' then 'proposal_sent' when 'Negociação' then 'negotiation' when 'Ganho' then 'contracting' else 'identified' end$$;
revoke all on function hub_private.opportunity_stage(text) from public,anon,authenticated;
insert into public.hub_opportunities(workspace_id,id,lead_id,title,stage,status,owner_id,owner_legacy,is_default,legacy,legacy_stage,created_at)
select workspace_id,id,id,'Negociação legada · '||left(name,260),hub_private.opportunity_stage(stage),case when stage='Ganho' then 'legacy_won' when stage='Perdido' then 'legacy_lost' when stage='Arquivado' then 'cancelled' when profile->>'commercial_outcome'='resume' then 'paused' when profile->>'commercial_outcome'='waiting' then 'waiting' else 'active' end,
 nullif(profile->>'owner_id','')::uuid,coalesce(profile->>'owner',''),true,true,stage,created_at from public.hub_leads;
-- Add references without moving or rebuilding old records. Legacy UUIDs stay intact.
do $$declare t text;triggers jsonb;tr jsonb;begin foreach t in array array['hub_activities','hub_meetings','hub_proposals','hub_projects','hub_contracts','hub_interactions'] loop
 execute format('alter table public.%I add column opportunity_id uuid',t);
 select jsonb_agg(jsonb_build_object('name',tgname,'state',tgenabled)) into triggers from pg_trigger where tgrelid=('public.'||t)::regclass and not tgisinternal and tgenabled in('O','A');
 for tr in select * from jsonb_array_elements(coalesce(triggers,'[]')) loop execute format('alter table public.%I disable trigger %I',t,tr->>'name');end loop;
 execute format('update public.%I set opportunity_id=lead_id',t);
 for tr in select * from jsonb_array_elements(coalesce(triggers,'[]')) loop execute format('alter table public.%I enable %s trigger %I',t,case when tr->>'state'='A' then 'always' else '' end,tr->>'name');end loop;
 execute format('alter table public.%I add foreign key(workspace_id,opportunity_id) references public.hub_opportunities(workspace_id,id)',t);
 execute format('create index %I on public.%I(workspace_id,opportunity_id)',t||'_opportunity',t);
 execute format('revoke insert(opportunity_id),update(opportunity_id) on public.%I from authenticated',t);
end loop;end$$;
update public.hub_opportunities o set primary_activity_id=f.activity_id from hub_private.commercial_followups f where (o.workspace_id,o.lead_id)=(f.workspace_id,f.lead_id) and o.is_default;
create table public.hub_opportunity_diagnoses(
 workspace_id uuid not null,opportunity_id uuid not null,record jsonb not null default '{}',scores smallint[] not null default array[null,null,null,null,null,null,null]::smallint[],completed boolean not null default false,
 primary key(workspace_id,opportunity_id),foreign key(workspace_id,opportunity_id) references public.hub_opportunities(workspace_id,id) on delete cascade
);
insert into public.hub_opportunity_diagnoses select workspace_id,lead_id,record,scores,completed from public.hub_triages;
alter table public.hub_opportunity_diagnoses enable row level security;
revoke all on public.hub_opportunity_diagnoses from public,anon,authenticated;
grant select on public.hub_opportunity_diagnoses to authenticated;
create policy diagnoses_read on public.hub_opportunity_diagnoses for select to authenticated using(public.hub_can(workspace_id,'commercial'));
create trigger opportunity_digital_validate before insert or update on public.hub_opportunity_diagnoses for each row execute function hub_private.validate_digital_presence();
create table public.hub_opportunity_events(
 workspace_id uuid not null,opportunity_id uuid not null,id bigint generated always as identity,actor_id uuid,occurred_at timestamptz not null default clock_timestamp(),
 kind text not null,reference_id uuid,description text not null,payload jsonb not null default '{}',primary key(workspace_id,id),
 foreign key(workspace_id,opportunity_id) references public.hub_opportunities(workspace_id,id) on delete cascade
);
alter table public.hub_opportunity_events enable row level security;
revoke all on public.hub_opportunity_events from public,anon,authenticated;
grant select on public.hub_opportunity_events to authenticated;
create policy opportunity_events_read on public.hub_opportunity_events for select to authenticated using(public.hub_can(workspace_id,'commercial'));
create index opportunity_timeline on public.hub_opportunity_events(workspace_id,opportunity_id,id desc);
create function hub_private.opportunity_revision() returns trigger language plpgsql set search_path='' as $$begin new.revision:=old.revision+1;new.updated_at:=clock_timestamp();return new;end$$;
create function hub_private.audit_opportunity() returns trigger language plpgsql security definer set search_path='' as $$begin
 insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,reference_id,description,payload)
 values(new.workspace_id,new.id,auth.uid(),'opportunity',new.id,case when tg_op='INSERT' then 'Oportunidade criada' when new.stage is distinct from old.stage or new.status is distinct from old.status then 'Etapa ou situação atualizada' else 'Oportunidade atualizada' end,
 jsonb_build_object('stage',new.stage,'status',new.status,'owner_id',new.owner_id,'reason',new.reason,'revision',new.revision));return new;end$$;
revoke all on function hub_private.audit_opportunity(),hub_private.opportunity_revision() from public,anon,authenticated;
create trigger opportunity_revision before update on public.hub_opportunities for each row execute function hub_private.opportunity_revision();
create trigger opportunity_audit after insert or update on public.hub_opportunities for each row execute function hub_private.audit_opportunity();
create trigger opportunity_clock after insert or update or delete on public.hub_opportunities for each row execute function hub_private.bump_workspace_version();
create function hub_private.company_opportunity_bridge() returns trigger language plpgsql security definer set search_path='' as $$
declare context_id uuid:=nullif(current_setting('hub.opportunity',true),'')::uuid;
begin
 if tg_op='INSERT' then
  insert into public.hub_opportunities(workspace_id,id,lead_id,title,stage,owner_legacy,owner_id,is_default,legacy,legacy_stage)
  values(new.workspace_id,new.id,new.id,'Negociação legada · '||left(new.name,260),hub_private.opportunity_stage(new.stage),coalesce(new.profile->>'owner',''),nullif(new.profile->>'owner_id','')::uuid,true,true,new.stage);
 elsif context_id is null then
  update public.hub_opportunities o set stage=case when new.stage<>old.stage then hub_private.opportunity_stage(new.stage) else o.stage end,
  status=case when new.stage<>old.stage then case new.stage when 'Ganho' then 'legacy_won' when 'Perdido' then 'legacy_lost' when 'Arquivado' then 'cancelled' else 'active' end when new.profile->>'commercial_outcome' is distinct from old.profile->>'commercial_outcome' then case new.profile->>'commercial_outcome' when 'resume' then 'paused' when 'waiting' then 'waiting' else o.status end else o.status end,
  owner_id=case when new.profile->>'owner_id' is distinct from old.profile->>'owner_id' then nullif(new.profile->>'owner_id','')::uuid else o.owner_id end
  where o.workspace_id=new.workspace_id and o.lead_id=new.id and o.is_default and (new.stage<>old.stage or (new.profile->>'owner_id') is distinct from (old.profile->>'owner_id') or (new.profile->>'commercial_outcome') is distinct from (old.profile->>'commercial_outcome'));
 end if;return new;
end$$;
create function hub_private.protect_company_commercial_context() returns trigger language plpgsql security definer set search_path='' as $$
declare k text;begin
 if nullif(current_setting('hub.opportunity',true),'') is not null then
  new.stage:=old.stage;
  foreach k in array array['owner','owner_id','next','due','next_action_id','next_details','commercial_outcome','commercial_reason','resume_on'] loop new.profile:=new.profile-k;if old.profile?k then new.profile:=new.profile||jsonb_build_object(k,old.profile->k);end if;end loop;
 end if;return new;end$$;
revoke all on function hub_private.company_opportunity_bridge(),hub_private.protect_company_commercial_context() from public,anon,authenticated;
create trigger aaa_opportunity_context before update on public.hub_leads for each row execute function hub_private.protect_company_commercial_context();
create trigger company_opportunity_bridge after insert or update on public.hub_leads for each row execute function hub_private.company_opportunity_bridge();
create function hub_private.opportunity_child_link() returns trigger language plpgsql security definer set search_path='' as $$
declare context_id uuid:=nullif(current_setting('hub.opportunity',true),'')::uuid;target uuid;parent uuid;rec jsonb:=to_jsonb(new);
begin
 if tg_op='UPDATE' and new.opportunity_id is distinct from old.opportunity_id then raise exception 'Origem da negociação é imutável' using errcode='22023';end if;
 if nullif(coalesce(rec->>'project_id',rec->>'project_proposal_id'),'') is not null then select opportunity_id into parent from public.hub_projects where workspace_id=new.workspace_id and proposal_id=coalesce(rec->>'project_id',rec->>'project_proposal_id')::uuid;end if;
 if parent is null and nullif(rec->>'meeting_id','') is not null then select opportunity_id into parent from public.hub_meetings where workspace_id=new.workspace_id and id=(rec->>'meeting_id')::uuid;end if;
 if parent is null and nullif(rec->>'proposal_id','') is not null then select opportunity_id into parent from public.hub_proposals where workspace_id=new.workspace_id and id=(rec->>'proposal_id')::uuid;end if;
 if parent is null and nullif(rec->>'series_id','') is not null then select opportunity_id into parent from public.hub_proposals where workspace_id=new.workspace_id and id=(rec->>'series_id')::uuid;end if;
 target:=coalesce(new.opportunity_id,context_id,parent,(select id from public.hub_opportunities where workspace_id=new.workspace_id and lead_id=new.lead_id and is_default));
 if parent is not null and parent<>target then raise exception 'Vínculo entre negociações distintas' using errcode='42501';end if;
 if not exists(select 1 from public.hub_opportunities where workspace_id=new.workspace_id and id=target and lead_id=new.lead_id) then raise exception 'Negociação fora da empresa ou espaço' using errcode='42501';end if;
 if context_id is not null and target<>context_id then raise exception 'Registro pertence a outra negociação' using errcode='42501';end if;
 new.opportunity_id:=target;return new;
end$$;
revoke all on function hub_private.opportunity_child_link() from public,anon,authenticated;
do $$declare t text;begin foreach t in array array['hub_activities','hub_meetings','hub_proposals','hub_projects','hub_contracts','hub_interactions'] loop
 execute format('create trigger aaa_opportunity_link before insert or update on public.%I for each row execute function hub_private.opportunity_child_link()',t);
end loop;end$$;
create function public.hub_opportunities_page(w uuid,q text default '',stage_filter text default '',status_filter text default '',owner_filter uuid default null,skip integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501';end if;
 if skip<0 or skip>100000 or length(q)>300 then raise exception 'Recorte inválido' using errcode='22023';end if;
 return(with rows as materialized(select o.*,l.name company_name,a.title next_action,a.due_on due_on,a.status activity_status from public.hub_opportunities o join public.hub_leads l on (l.workspace_id,l.id)=(o.workspace_id,o.lead_id) left join public.hub_activities a on (a.workspace_id,a.id)=(o.workspace_id,o.primary_activity_id)
 where o.workspace_id=w and (q='' or l.name ilike '%'||q||'%' or o.title ilike '%'||q||'%') and (stage_filter='' or o.stage=stage_filter) and (status_filter='' or o.status=status_filter) and (owner_filter is null or o.owner_id=owner_filter))
 select jsonb_build_object('total',(select count(*) from rows),'rows',(select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc,id),'[]') from(select * from rows order by created_at desc,id limit 25 offset skip)r)));
end$$;
create function public.hub_opportunity_detail(w uuid,o uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare row public.hub_opportunities;begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501';end if;
 select * into row from public.hub_opportunities where workspace_id=w and id=o;if not found then raise exception 'Negociação indisponível' using errcode='42501';end if;
 return jsonb_build_object('opportunity',to_jsonb(row),'company',(select to_jsonb(l) from public.hub_leads l where l.workspace_id=w and l.id=row.lead_id),'diagnosis',(select to_jsonb(d) from public.hub_opportunity_diagnoses d where d.workspace_id=w and d.opportunity_id=o),'activities',(select coalesce(jsonb_agg(to_jsonb(a) order by due_on,id),'[]') from public.hub_activities a where a.workspace_id=w and a.opportunity_id=o));
end$$;
create function public.hub_opportunity_history(w uuid,o uuid,before_id bigint default null) returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 perform public.hub_opportunity_detail(w,o);
 return(select coalesce(jsonb_agg(to_jsonb(e) order by id desc),'[]') from(select * from public.hub_opportunity_events where workspace_id=w and opportunity_id=o and (before_id is null or id<before_id) order by id desc limit 50)e);
end$$;
create function public.hub_save_opportunity(w uuid,o uuid,expected_revision bigint,operation_id uuid,body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actual public.hub_opportunities;saved public.hub_opportunities;cmd hub_private.command_receipts;payload jsonb;answer jsonb;company uuid;person uuid;label text;activity uuid;task public.hub_activities;action jsonb;stage_value text;status_value text;previous uuid;new_company boolean:=false;ids uuid[];
begin
 if not public.hub_can(w,'commercial',true) then raise exception 'Acesso negado' using errcode='42501';end if;
 if operation_id is null or jsonb_typeof(body) is distinct from 'object' or length(body::text)>40000 or exists(select 1 from jsonb_object_keys(body) k where k not in('company_id','company','title','stage','status','owner_id','solution_ids','reason','resume_on','note','action','retake','previous_id')) then raise exception 'Dados inválidos' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||operation_id::text,0));payload:=jsonb_build_object('o',o,'revision',expected_revision,'body',body);
 select * into cmd from hub_private.command_receipts r where r.workspace_id=w and r.operation_id=hub_save_opportunity.operation_id;
 if found then if cmd.actor_id<>auth.uid() or cmd.kind<>'opportunity' or cmd.payload<>payload then raise exception 'Operação já utilizada' using errcode='22023';end if;return cmd.result;end if;
 if o is null then
  if expected_revision is not null then raise exception 'Revisão inválida' using errcode='22023';end if;
  company:=nullif(body->>'company_id','')::uuid;
  if company is null then
   answer:=public.hub_save_lead(w,null,null,body->'company');company:=(answer->'current'->>'id')::uuid;new_company:=true;
  end if;
 else
  select * into actual from public.hub_opportunities where workspace_id=w and id=o;
  if not found then raise exception 'Negociação indisponível' using errcode='42501';end if;company:=actual.lead_id;
 end if;
 -- All commercial mutations lock company before opportunity and before the shared clock.
 perform 1 from public.hub_leads where workspace_id=w and id=company for update;if not found then raise exception 'Empresa indisponível' using errcode='42501';end if;
 if o is not null then select * into actual from public.hub_opportunities where workspace_id=w and id=o for update;
  if expected_revision is distinct from actual.revision then return jsonb_build_object('status','conflict','current',public.hub_opportunity_detail(w,o));end if;
 end if;
 if new_company then select * into actual from public.hub_opportunities where workspace_id=w and lead_id=company and is_default for update;o:=actual.id;end if;
 previous:=nullif(body->>'previous_id','')::uuid;
 if previous is not null and not exists(select 1 from public.hub_opportunities where workspace_id=w and id=previous and lead_id=company and status in('won','legacy_won')) then raise exception 'Origem da nova negociação inválida' using errcode='42501';end if;
 stage_value:=coalesce(body->>'stage',actual.stage,'identified');status_value:=coalesce(body->>'status',actual.status,'active');
 if stage_value='closed' or status_value='won' then raise exception 'Use a formalização administrativa para fechar' using errcode='42501';end if;
 if actual.status in('won','legacy_won') then raise exception 'Contratação concluída: crie outra oportunidade' using errcode='22023';end if;
 if actual.status in('paused','no_interest','no_fit','cancelled','legacy_lost') and status_value in('active','waiting') and (body->'retake' is distinct from 'true'::jsonb or nullif(btrim(body->>'note'),'') is null) then raise exception 'Retomada exige contexto breve e confirmação' using errcode='22023';end if;
 if status_value in('legacy_lost','legacy_won') and status_value is distinct from actual.status then raise exception 'Situação reservada ao legado' using errcode='22023';end if;
 if status_value in('no_interest','no_fit','cancelled') and nullif(btrim(coalesce(body->>'reason',actual.reason)),'') is null then raise exception 'Informe o motivo breve' using errcode='22023';end if;
 person:=case when body?'owner_id' then nullif(body->>'owner_id','')::uuid when actual.id is not null then actual.owner_id else auth.uid() end;
 if person is not null and (actual.id is null or person is distinct from actual.owner_id) and not exists(select 1 from public.hub_members where workspace_id=w and user_id=person and active) then raise exception 'Escolha integrante ativo do espaço' using errcode='22023';end if;
 ids:=case when body?'solution_ids' then array(select value::uuid from jsonb_array_elements_text(body->'solution_ids')) else coalesce(actual.solution_ids,'{}') end;
 if cardinality(ids)>50 or exists(select 1 from unnest(ids) s where not exists(select 1 from public.hub_solutions x where x.workspace_id=w and x.id=s and (x.active or s=any(coalesce(actual.solution_ids,'{}'))))) then raise exception 'Solução indisponível' using errcode='22023';end if;
 if actual.id is null then
  insert into public.hub_opportunities(workspace_id,lead_id,title,stage,status,owner_id,solution_ids,reason,resume_on,previous_id)
  values(w,company,coalesce(nullif(btrim(body->>'title'),''),'Nova negociação'),stage_value,status_value,person,ids,coalesce(body->>'reason',''),nullif(body->>'resume_on','')::date,previous) returning * into saved;
 else
  update public.hub_opportunities set title=coalesce(nullif(btrim(body->>'title'),''),title),stage=stage_value,status=status_value,owner_id=person,solution_ids=ids,reason=coalesce(body->>'reason',reason),resume_on=case when body?'resume_on' then nullif(body->>'resume_on','')::date when status_value<>'paused' then null else resume_on end,legacy=case when new_company then false else legacy end where workspace_id=w and id=actual.id returning * into saved;
 end if;
 perform set_config('hub.opportunity',saved.id::text,true);
 action:=body->'action';activity:=saved.primary_activity_id;
 if action is not null and action<>'null'::jsonb then
  if status_value in('no_interest','no_fit','cancelled') or nullif(btrim(action->>'title'),'') is null or nullif(action->>'due','') is null or nullif(action->>'owner_id','') is null then raise exception 'Agendamento exige ação, prazo e responsável ativo' using errcode='22023';end if;
  person:=(action->>'owner_id')::uuid;
  select p->>'name' into label from jsonb_array_elements(hub_private.workspace_people(w))p where p->>'id'=person::text and (p->>'active')::boolean;
  if label is null then raise exception 'Responsável indisponível' using errcode='22023';end if;
  if activity is not null then select * into task from public.hub_activities where workspace_id=w and id=activity for update;end if;
  if task.id is null or task.status not in('Pendente','Em andamento') then activity:=gen_random_uuid();insert into public.hub_activities(workspace_id,id,lead_id,opportunity_id,title,owner,assigned_user_id,due_on) values(w,activity,company,saved.id,btrim(action->>'title'),label,person,(action->>'due')::date);
  else update public.hub_activities set title=btrim(action->>'title'),owner=label,assigned_user_id=person,due_on=(action->>'due')::date where workspace_id=w and id=activity;end if;
  update public.hub_opportunities set primary_activity_id=activity where workspace_id=w and id=saved.id returning * into saved;
 elsif body?'action' and action='null'::jsonb or status_value in('no_interest','no_fit','cancelled') then
  update public.hub_activities set status='Cancelada',result='Acompanhamento retirado na negociação' where workspace_id=w and id=activity and status in('Pendente','Em andamento');
  update public.hub_opportunities set primary_activity_id=null where workspace_id=w and id=saved.id returning * into saved;
 end if;
 if nullif(btrim(body->>'note'),'') is not null then insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,description) values(w,saved.id,auth.uid(),case when body->'retake'='true'::jsonb then 'retake' else 'note' end,btrim(body->>'note'));end if;
 answer:=jsonb_build_object('status','saved','current',public.hub_opportunity_detail(w,saved.id));insert into hub_private.command_receipts values(w,operation_id,auth.uid(),'opportunity',payload,answer);return answer;
end$$;
-- Compatibility wrapper: preserve the installed activity contract and its lock order.
do $$declare definition text;begin
 select pg_get_functiondef('public.hub_save_activity(uuid,uuid,bigint,uuid,jsonb)'::regprocedure) into definition;
 definition:=replace(definition,'FUNCTION public.hub_save_activity(','FUNCTION hub_private.activity_before_opportunities(');
 definition:=replace(definition,'hub_save_activity.','activity_before_opportunities.');execute definition;
end$$;
revoke all on function hub_private.activity_before_opportunities(uuid,uuid,bigint,uuid,jsonb) from public,anon,authenticated;
create or replace function public.hub_save_activity(w uuid,a uuid,expected_revision bigint,operation_id uuid,body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare target public.hub_opportunities;context_before text:=coalesce(current_setting('hub.opportunity',true),'');answer jsonb;company uuid;project uuid;
begin
 -- Preserve module-specific authorization in the installed activity command:
 -- operational members may edit project/support tasks without commercial access.
 if a is not null then select o.* into target from public.hub_activities x join public.hub_opportunities o on (o.workspace_id,o.id)=(x.workspace_id,x.opportunity_id) where x.workspace_id=w and x.id=a;
 else
  company:=nullif(body->>'lead_id','')::uuid;project:=nullif(body->>'project_id','')::uuid;
  if context_before<>'' then select * into target from public.hub_opportunities where workspace_id=w and id=context_before::uuid and lead_id=company;
  elsif project is not null then select o.* into target from public.hub_projects p join public.hub_opportunities o on (o.workspace_id,o.id)=(p.workspace_id,p.opportunity_id) where p.workspace_id=w and p.proposal_id=project;
  else select * into target from public.hub_opportunities where workspace_id=w and lead_id=company and is_default;end if;
 end if;
 if target.id is null then raise exception 'Origem da atividade indisponível' using errcode='42501';end if;
 if not target.legacy or context_before<>'' then perform set_config('hub.opportunity',target.id::text,true);end if;
 answer:=hub_private.activity_before_opportunities(w,a,expected_revision,operation_id,body);
 if answer->>'status'='saved' and target.primary_activity_id=a and body->>'status' in('Concluída','Cancelada') then
  update public.hub_opportunities set primary_activity_id=nullif(answer->>'followup_id','')::uuid where workspace_id=w and id=target.id;
 end if;
 perform set_config('hub.opportunity',context_before,true);return answer;
end$$;
revoke all on function public.hub_opportunities_page(uuid,text,text,text,uuid,integer),public.hub_opportunity_detail(uuid,uuid),public.hub_opportunity_history(uuid,uuid,bigint),public.hub_save_opportunity(uuid,uuid,bigint,uuid,jsonb) from public,anon;
grant execute on function public.hub_opportunities_page(uuid,text,text,text,uuid,integer),public.hub_opportunity_detail(uuid,uuid),public.hub_opportunity_history(uuid,uuid,bigint),public.hub_save_opportunity(uuid,uuid,bigint,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
