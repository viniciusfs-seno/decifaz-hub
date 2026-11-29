begin;
create table hub_private.journey_settings(workspace_id uuid primary key references public.hub_workspaces(id) on delete cascade,enabled boolean not null default false);
revoke all on hub_private.journey_settings from public,anon,authenticated;
create function public.hub_journey_enabled(w uuid) returns boolean language sql stable security definer set search_path='' as $$select public.hub_can(w,'commercial') and exists(select 1 from hub_private.journey_settings where workspace_id=w and enabled)$$;
revoke all on function public.hub_journey_enabled(uuid) from public,anon;grant execute on function public.hub_journey_enabled(uuid) to authenticated;
do $$declare t text;definition text;source_table text;source_key text;begin
 foreach t in array array['hub_activities','hub_meetings','hub_proposals','hub_projects','hub_contracts','hub_interactions'] loop execute format('grant select(opportunity_id) on public.%I to authenticated',t);end loop;
 foreach t in array array['hub_proposals_visible','hub_projects_visible'] loop
  select pg_get_viewdef(('public.'||t)::regclass,true) into definition;
  definition:=rtrim(definition,E';\n ');source_table:=case t when 'hub_proposals_visible' then 'hub_proposals' else 'hub_projects' end;source_key:=case t when 'hub_proposals_visible' then 'id' else 'proposal_id' end;
  execute format('create or replace view public.%I with(security_barrier=true) as select v.*,p.opportunity_id from (%s) v join public.%I p on p.workspace_id=v.workspace_id and p.%I=v.%I',t,definition,source_table,source_key,source_key);
 end loop;
end$$;
alter table public.hub_meetings add column starts_at timestamptz;
grant select(starts_at) on public.hub_meetings to authenticated;
revoke insert(starts_at),update(starts_at) on public.hub_meetings from authenticated;
create or replace function hub_private.audit_opportunity() returns trigger language plpgsql security definer set search_path='' as $$begin
 if tg_op='UPDATE' and (to_jsonb(new)-'revision'-'updated_at'-'primary_activity_id')=(to_jsonb(old)-'revision'-'updated_at'-'primary_activity_id') then return new;end if;
 insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,reference_id,description,payload)
 values(new.workspace_id,new.id,auth.uid(),'opportunity',new.id,case when tg_op='INSERT' then 'Oportunidade criada' when new.stage is distinct from old.stage or new.status is distinct from old.status then 'Etapa ou situação atualizada' else 'Oportunidade atualizada' end,jsonb_build_object('stage',new.stage,'status',new.status,'owner_id',new.owner_id,'reason',new.reason,'revision',new.revision));return new;end$$;
create function hub_private.opportunity_child_event() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text;description text;rid uuid;payload jsonb:='{}';begin
 if tg_op='UPDATE' and (to_jsonb(new)-'starts_at'-'revision')=(to_jsonb(old)-'starts_at'-'revision') then return new;end if;
 if new.opportunity_id is null then return new;end if;
 case tg_table_name
 when 'hub_meetings' then kind:='meeting';rid:=new.id;description:=case new.state when 'Realizada' then 'Diagnóstico/reunião registrada' when 'Cancelada' then 'Reunião cancelada' else 'Reunião agendada ou atualizada' end;payload:=jsonb_build_object('date',new.meeting_on,'state',new.state);
 when 'hub_proposals' then kind:='proposal';rid:=new.id;description:='Proposta v'||new.version||' · '||new.status;payload:=jsonb_build_object('version',new.version,'status',new.status);
 when 'hub_activities' then kind:='activity';rid:=new.id;description:='Atividade · '||new.status||' · '||left(new.title,200);payload:=jsonb_build_object('status',new.status,'due',new.due_on,'owner_id',new.assigned_user_id);
 when 'hub_contracts' then kind:='contract';rid:=new.id;description:='Contrato · '||new.status;
 when 'hub_projects' then kind:='project';rid:=new.proposal_id;description:='Projeto · '||new.status;
 end case;
 insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,reference_id,description,payload) values(new.workspace_id,new.opportunity_id,auth.uid(),kind,rid,description,payload);
 if tg_table_name in('hub_proposals','hub_meetings') then update public.hub_opportunities set updated_at=clock_timestamp() where workspace_id=new.workspace_id and id=new.opportunity_id;end if;
 return new;end$$;
revoke all on function hub_private.opportunity_child_event() from public,anon,authenticated;
do $$declare t text;begin foreach t in array array['hub_activities','hub_meetings','hub_proposals','hub_projects','hub_contracts'] loop execute format('create trigger opportunity_event after insert or update on public.%I for each row execute function hub_private.opportunity_child_event()',t);end loop;end$$;
create function public.hub_opportunity_command(w uuid,o uuid,expected_revision bigint,operation_id uuid,command text,body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op public.hub_opportunities;cmd hub_private.command_receipts;payload jsonb;answer jsonb;row_meeting public.hub_meetings;row_proposal public.hub_proposals;rec jsonb;scores smallint[];limits smallint[]:=array[3,3,2,2,2,2,1];i integer;target uuid;next_stage text;context_before text:=coalesce(current_setting('hub.opportunity',true),'');
begin
 if not public.hub_can(w,'commercial',true) then raise exception 'Acesso negado' using errcode='42501';end if;
 if operation_id is null or command not in('diagnosis','meeting','proposal','note') or jsonb_typeof(body) is distinct from 'object' or length(body::text)>60000 then raise exception 'Comando inválido' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(w::text||operation_id::text,0));payload:=jsonb_build_object('o',o,'revision',expected_revision,'command',command,'body',body);
 select * into cmd from hub_private.command_receipts r where r.workspace_id=w and r.operation_id=hub_opportunity_command.operation_id;
 if found then if cmd.actor_id<>auth.uid() or cmd.kind<>'opportunity_command' or cmd.payload<>payload then raise exception 'Operação já utilizada' using errcode='22023';end if;return cmd.result;end if;
 select * into op from public.hub_opportunities where workspace_id=w and id=o;if not found then raise exception 'Oportunidade indisponível' using errcode='42501';end if;
 perform 1 from public.hub_leads where workspace_id=w and id=op.lead_id for update;
 select * into op from public.hub_opportunities where workspace_id=w and id=o for update;
 if expected_revision is distinct from op.revision then return jsonb_build_object('status','conflict','current',public.hub_opportunity_detail(w,o));end if;
 if op.status in('won','legacy_won','no_interest','no_fit','cancelled','legacy_lost') then raise exception 'Retome ou crie outra oportunidade antes desta ação' using errcode='22023';end if;
 perform set_config('hub.opportunity',o::text,true);
 if command='diagnosis' then
  if exists(select 1 from jsonb_object_keys(body)k where k not in('record','scores','completed')) or jsonb_typeof(body->'record') is distinct from 'object' or jsonb_typeof(body->'scores') is distinct from 'array' or jsonb_array_length(body->'scores')<>7 or jsonb_typeof(body->'completed') is distinct from 'boolean' then raise exception 'Diagnóstico inválido' using errcode='22023';end if;
  scores:=array(select case when value='null' then null else value::smallint end from jsonb_array_elements_text(body->'scores'));
  for i in 1..7 loop if scores[i] is not null and (scores[i]<0 or scores[i]>limits[i]) then raise exception 'Score fora dos critérios' using errcode='22023';end if;end loop;
  if (body->>'completed')::boolean and (array_position(scores,null) is not null or nullif(btrim(body->'record'->>'summary'),'') is null) then raise exception 'Concluir exige resumo e sete critérios avaliados; salve rascunho se não souber' using errcode='22023';end if;
  insert into public.hub_opportunity_diagnoses(workspace_id,opportunity_id,record,scores,completed) values(w,o,body->'record',scores,(body->>'completed')::boolean) on conflict(workspace_id,opportunity_id) do update set record=hub_opportunity_diagnoses.record||excluded.record,scores=excluded.scores,completed=excluded.completed;
  insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,description) values(w,o,auth.uid(),'diagnosis',case when (body->>'completed')::boolean then 'Avaliação concluída com critérios' else 'Diagnóstico salvo sem exigir classificação' end);next_stage:='diagnosis_done';
 elsif command='meeting' then
  if exists(select 1 from jsonb_object_keys(body)k where k not in('id','revision','date','time','state','record','followup')) or jsonb_typeof(body->'record') is distinct from 'object' then raise exception 'Reunião inválida' using errcode='22023';end if;
  target:=coalesce(nullif(body->>'id','')::uuid,gen_random_uuid());select * into row_meeting from public.hub_meetings where workspace_id=w and id=target for update;
  if found and (row_meeting.opportunity_id<>o or row_meeting.lead_id<>op.lead_id) then raise exception 'Reunião de outra negociação' using errcode='42501';end if;
  if row_meeting.id is not null and nullif(body->>'revision','')::bigint is distinct from row_meeting.revision then return jsonb_build_object('status','conflict','current',public.hub_opportunity_detail(w,o));end if;
  if row_meeting.project_id is not null and not public.hub_can(w,'projects',true) then raise exception 'Acesso ao projeto negado' using errcode='42501';end if;
  if row_meeting.id is null and nullif(body->>'time','') is null then raise exception 'Informe horário do novo diagnóstico' using errcode='22023';end if;
  perform public.hub_save_meeting(w,op.lead_id,target,(body->>'date')::date,body->>'state',body->'record',null,false);
  if nullif(body->>'time','') is not null then update public.hub_meetings set starts_at=((body->>'date')::date+(body->>'time')::time) at time zone 'America/Fortaleza' where workspace_id=w and id=target;end if;
  if body?'followup' and body->'followup'<>'null' then
   perform public.hub_save_opportunity(w,o,(select revision from public.hub_opportunities where workspace_id=w and id=o),gen_random_uuid(),jsonb_build_object('action',body->'followup'));
  end if;
  next_stage:=case when body->>'state'='Realizada' then 'diagnosis_done' when body->>'state'='Agendada' then 'diagnosis_scheduled' else op.stage end;
 elsif command='proposal' then
  if exists(select 1 from jsonb_object_keys(body)k where k not in('id','series_id','version','meeting_id','record','decision','occurred','evidence','channel')) then raise exception 'Proposta inválida' using errcode='22023';end if;
  target:=(body->>'id')::uuid;
  select * into row_proposal from public.hub_proposals where workspace_id=w and id=target for update;
  if found and row_proposal.opportunity_id<>o then raise exception 'Proposta de outra negociação' using errcode='42501';end if;
  if nullif(body->>'meeting_id','') is not null and not exists(select 1 from public.hub_meetings where workspace_id=w and id=(body->>'meeting_id')::uuid and opportunity_id=o) then raise exception 'Reunião de outra negociação' using errcode='42501';end if;
  if body->>'decision'='Enviada' and nullif(btrim(body->>'channel'),'') is null then raise exception 'Informe canal de envio' using errcode='22023';end if;
  if not public.hub_save_proposal(w,op.lead_id,target,coalesce(nullif(body->>'series_id','')::uuid,target),(body->>'version')::integer,nullif(body->>'meeting_id','')::uuid,body->'record',nullif(body->>'decision',''),nullif(body->>'occurred','')::date,body->>'evidence') then raise exception 'Versão ou proposta alterada; atualize antes de salvar' using errcode='40001';end if;
  if body->>'decision'='Enviada' then update public.hub_proposals set record=record||jsonb_build_object('sentChannel',body->>'channel') where workspace_id=w and id=target;end if;
  next_stage:=case body->>'decision' when 'Aceita' then 'contracting' when 'Enviada' then 'proposal_sent' when 'Negociação' then 'negotiation' else 'proposal_draft' end;
 else
  if nullif(btrim(body->>'note'),'') is null or exists(select 1 from jsonb_object_keys(body)k where k<>'note') then raise exception 'Informe observação' using errcode='22023';end if;
  insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,description) values(w,o,auth.uid(),'note',btrim(body->>'note'));next_stage:=op.stage;
 end if;
 update public.hub_opportunities set stage=coalesce(next_stage,stage) where workspace_id=w and id=o;
 answer:=jsonb_build_object('status','saved','current',public.hub_opportunity_detail(w,o));insert into hub_private.command_receipts values(w,operation_id,auth.uid(),'opportunity_command',payload,answer);
 perform set_config('hub.opportunity',context_before,true);return answer;
end$$;
revoke all on function public.hub_opportunity_command(uuid,uuid,bigint,uuid,text,jsonb) from public,anon;
grant execute on function public.hub_opportunity_command(uuid,uuid,bigint,uuid,text,jsonb) to authenticated;
create or replace function hub_private.commercial_due_sources(w uuid)
returns table(source_key text,kind text,record_id uuid,title text,owner text,owner_id uuid,due_on date,category text,project_id uuid,contract_id uuid,financial boolean,amount numeric,paid numeric,state text,revision bigint,pending boolean,remind boolean)
language sql stable security definer set search_path='' as $$
 select 'commercial-activity:'||a.id,'commercial-activity',a.id,a.title,a.owner,a.assigned_user_id,a.due_on,case when o.status='paused' then 'Retomada comercial' else 'Atividade comercial' end,null::uuid,null::uuid,false,null::numeric,null::numeric,a.status,a.revision,
 a.status in('Pendente','Em andamento') and o.status in('active','waiting','paused'),a.status in('Pendente','Em andamento') and o.status in('active','waiting','paused')
 from public.hub_activities a join public.hub_opportunities o on (o.workspace_id,o.id)=(a.workspace_id,a.opportunity_id) where a.workspace_id=w and a.project_proposal_id is null and not a.support and a.due_on is not null
 union all
 select 'commercial-contact:'||l.id,case when o.status='paused' then 'commercial-resume' else 'commercial-contact' end,l.id,l.profile->>'next',coalesce(l.profile->>'owner',''),nullif(l.profile->>'owner_id','')::uuid,hub_private.notice_commercial_date(l.profile->>'due'),case when o.status='paused' then 'Retomada comercial' else 'Contato programado' end,null::uuid,null::uuid,false,null::numeric,null::numeric,l.stage,l.revision,o.status in('active','waiting','paused'),o.status in('active','waiting','paused')
 from public.hub_leads l join public.hub_opportunities o on o.workspace_id=l.workspace_id and o.lead_id=l.id and o.is_default and o.legacy
 where l.workspace_id=w and nullif(btrim(l.profile->>'next'),'') is not null and hub_private.notice_commercial_date(l.profile->>'due') is not null and not exists(select 1 from public.hub_activities a where a.workspace_id=w and a.opportunity_id=o.id and lower(btrim(a.title))=lower(btrim(l.profile->>'next')) and a.due_on=hub_private.notice_commercial_date(l.profile->>'due'))
$$;
create function public.hub_opportunity_overview(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501';end if;
 return jsonb_build_object('companies',(select count(*) from public.hub_leads where workspace_id=w),'opportunities',(select count(*) from public.hub_opportunities where workspace_id=w),'active',(select count(*) from public.hub_opportunities where workspace_id=w and status in('active','waiting','paused')),'legacy',(select count(*) from public.hub_opportunities where workspace_id=w and legacy),'pending',(select count(*) from hub_private.commercial_due_sources(w) where pending),'overdue',(select count(*) from hub_private.commercial_due_sources(w) where pending and due_on<(clock_timestamp() at time zone 'America/Fortaleza')::date));
end$$;
revoke all on function public.hub_opportunity_overview(uuid) from public,anon;grant execute on function public.hub_opportunity_overview(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
