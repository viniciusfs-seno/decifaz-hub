begin;
-- The legacy bridge must never convert a new cycle into an uncertified legacy win.
do $$declare definition text;begin
 definition:=pg_get_functiondef('hub_private.company_opportunity_bridge()'::regprocedure);
 definition:=replace(definition,'o.is_default and','o.is_default and o.legacy and');
 definition:=replace(definition,'title,stage,owner_legacy','title,stage,status,owner_legacy');
 definition:=replace(definition,$s$hub_private.opportunity_stage(new.stage),coalesce(new.profile$s$,$s$hub_private.opportunity_stage(new.stage),case new.stage when 'Ganho' then 'legacy_won' when 'Perdido' then 'legacy_lost' when 'Arquivado' then 'cancelled' else 'active' end,coalesce(new.profile$s$);execute definition;
 definition:=pg_get_functiondef('hub_private.save_proposal(uuid,uuid,uuid,uuid,integer,uuid,jsonb,text,date,text)'::regprocedure);
 definition:=replace(definition,$s$or curr.status='Aceita'$s$,$s$or (curr.status='Aceita' and nullif(current_setting('hub.opportunity',true),'') is null)$s$);
 definition:=replace(definition,$s$if decision='Aceita' and actual_stage in$s$,$s$if decision='Aceita' and nullif(current_setting('hub.opportunity',true),'') is null and actual_stage in$s$);execute definition;
end$$;
-- Expansion only: existing projects, forecasts, receipts and frozen reports remain intact.
alter table public.hub_receivables add column contract_id uuid;
alter table public.hub_receivables add foreign key(workspace_id,contract_id) references public.hub_contracts(workspace_id,id);
do $$declare c text;begin select conname into c from pg_constraint where conrelid='public.hub_receivables'::regclass and confrelid='public.hub_projects'::regclass;execute format('alter table public.hub_receivables drop constraint %I',c);end$$;
alter table public.hub_receivables add foreign key(workspace_id,proposal_id) references public.hub_proposals(workspace_id,id);
revoke insert(contract_id),update(contract_id) on public.hub_receivables from authenticated;
create table hub_private.commercial_formalizations(
 workspace_id uuid not null,opportunity_id uuid not null,contract_id uuid not null,proposal_id uuid not null,document_id uuid not null,actor_id uuid not null,
 confirmed_at timestamptz not null default clock_timestamp(),generate_forecasts boolean not null,project_mode text not null check(project_mode in('none','create','existing')),
 primary key(workspace_id,opportunity_id),unique(workspace_id,contract_id),
 foreign key(workspace_id,opportunity_id) references public.hub_opportunities(workspace_id,id),
 foreign key(workspace_id,contract_id) references public.hub_contracts(workspace_id,id),
 foreign key(workspace_id,proposal_id) references public.hub_proposals(workspace_id,id)
);
revoke all on hub_private.commercial_formalizations from public,anon,authenticated;
alter table public.hub_private_documents drop constraint hub_private_documents_kind_check;
alter table public.hub_private_documents add check(kind in('contract','bill','proposal'));
create or replace function hub_private.document_access(path text,writing boolean) returns boolean language plpgsql stable security definer set search_path='' as $$
declare parts text[];w uuid;rid uuid;begin
 parts:=string_to_array(path,'/');if cardinality(parts)<>4 or path !~ '^[0-9a-f-]{36}/(contract|bill|proposal|opportunity)/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$' then return false;end if;
 begin w:=parts[1]::uuid;rid:=parts[3]::uuid;exception when invalid_text_representation then return false;end;
 if writing then return case parts[2]
  when 'contract' then public.hub_can(w,'admin',true) and exists(select 1 from public.hub_contracts where workspace_id=w and id=rid)
  when 'bill' then public.hub_can(w,'finance',true) and exists(select 1 from public.hub_internal_bills where workspace_id=w and id=rid)
  when 'proposal' then public.hub_can(w,'admin',true) and public.hub_can(w,'finance') and exists(select 1 from public.hub_proposals where workspace_id=w and id=rid)
  else public.hub_can(w,'admin',true) and public.hub_can(w,'finance') and exists(select 1 from public.hub_opportunities where workspace_id=w and id=rid and status not in('won','legacy_won')) end;end if;
 return public.hub_can(w,'finance') and exists(select 1 from public.hub_private_documents where workspace_id=w and object_path=path);
end$$;
create or replace function public.hub_attach_document(w uuid,d uuid,k text,r uuid,path text,label text) returns uuid language plpgsql security definer set search_path='' as $$
declare meta jsonb;existing public.hub_private_documents;begin
 if k not in('contract','bill','proposal') or not hub_private.document_access(path,true) or split_part(path,'/',1)<>w::text or split_part(path,'/',2)<>k or split_part(path,'/',3)<>r::text or split_part(path,'/',4)<>d::text||'.pdf' or nullif(btrim(label),'') is null then raise exception 'Acesso negado' using errcode='42501';end if;
 select * into existing from public.hub_private_documents where workspace_id=w and id=d;if found then if existing.object_path<>path or existing.label<>label or existing.kind<>k or existing.record_id<>r then raise exception 'Anexo imutável' using errcode='22023';end if;return d;end if;
 select metadata into meta from storage.objects where bucket_id='hub-private-documents' and name=path;if not found then raise exception 'Envie o PDF antes de registrar o anexo' using errcode='22023';end if;
 insert into public.hub_private_documents values(w,d,k,r,path,btrim(label),auth.uid(),clock_timestamp(),meta);
 insert into public.hub_registry_events(workspace_id,kind,record_id,actor_id,action,financial,after_record) values(w,k,r,auth.uid(),case k when 'contract' then 'Documento assinado anexado (informado)' when 'proposal' then 'Documento da versão da proposta anexado' else 'Comprovante privado anexado' end,true,jsonb_build_object('document_id',d,'label',btrim(label)));
 return d;end$$;
-- Reuse the original ledger, now allowing a contract without an operational project.
create view hub_private.finance_origins as
 select q.workspace_id,q.id proposal_id,q.lead_id,coalesce(p.approved,q.record) approved,coalesce(c.owner,nullif(p.owner,''),'Sem responsável cadastrado') owner,p.proposal_id project_id,f.contract_id,c.owner_id
 from public.hub_proposals q left join public.hub_projects p on (p.workspace_id,p.proposal_id)=(q.workspace_id,q.id)
 left join hub_private.commercial_formalizations f on f.workspace_id=q.workspace_id and f.proposal_id=q.id
 left join public.hub_contracts c on (c.workspace_id,c.id)=(f.workspace_id,f.contract_id);
revoke all on hub_private.finance_origins from public,anon,authenticated;
-- Adapt current projections, never historical snapshots, without losing previous fixes.
do $$declare f record;definition text;begin
 for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='hub_private' and p.proname in('financial_week_bundle','due_sources','financial_week_sources') loop
  definition:=pg_get_functiondef(f.oid);definition:=replace(definition,'JOIN public.hub_projects p','JOIN hub_private.finance_origins p');definition:=replace(definition,'join public.hub_projects p','join hub_private.finance_origins p');
  definition:=replace(definition,$s$'Sem responsável financeiro cadastrado',null,'Receita de cliente',null,f.proposal_id$s$,$s$p.owner,p.owner_id,'Receita de cliente',p.contract_id,p.project_id$s$);
  definition:=replace(definition,$s$'Sem responsável financeiro cadastrado',null,'Recebimento',null,r.proposal_id$s$,$s$p.owner,p.owner_id,'Recebimento',p.contract_id,p.project_id$s$);
  definition:=replace(definition,$s$p.owner,null::uuid,r.due_on,'Receita prevista',r.proposal_id,null::uuid$s$,$s$p.owner,p.owner_id,r.due_on,'Receita prevista',p.project_id,p.contract_id$s$);execute definition;
 end loop;
end$$;
create function hub_private.contract_forecasts(w uuid,c uuid,through_on date) returns integer language plpgsql security definer set search_path='' as $$
declare contract public.hub_contracts;values_row hub_private.contract_values;anchor date;due date;period date;count_rows integer:=0;existing public.hub_receivables;begin
 select x.* into contract from public.hub_contracts x join hub_private.commercial_formalizations f on (f.workspace_id,f.contract_id)=(x.workspace_id,x.id) where x.workspace_id=w and x.id=c and f.generate_forecasts for update of x;
 if not found or contract.status<>'Vigente' then return 0;end if;
 select * into values_row from hub_private.contract_values where workspace_id=w and id=c;
 if values_row.amount>0 then
  insert into public.hub_receivables(workspace_id,proposal_id,kind,period,due_on,amount,contract_id) values(w,contract.proposal_id,'Implantação','0001-01-01',contract.starts_on,values_row.amount,c) on conflict do nothing;
  if found then count_rows:=count_rows+1;end if;
 end if;
 anchor:=date_trunc('month',contract.starts_on)::date;
 while anchor<=through_on and values_row.monthly>0 loop
  due:=least(anchor+(extract(day from contract.starts_on)::integer-1),(anchor+interval '1 month -1 day')::date);period:=anchor;
  if due>=contract.starts_on and (contract.ends_on is null or due<=contract.ends_on) then
   insert into public.hub_receivables(workspace_id,proposal_id,kind,period,due_on,amount,contract_id) values(w,contract.proposal_id,'Mensalidade',period,due,values_row.monthly,c) on conflict do nothing;
   if found then count_rows:=count_rows+1;end if;
  end if;
  anchor:=(anchor+interval '1 month')::date;
 end loop;return count_rows;
end$$;
revoke all on function hub_private.contract_forecasts(uuid,uuid,date) from public,anon,authenticated;
-- No new scheduler and no email activation. Existing internal tick extends the horizon.
do $$declare definition text;begin
 select pg_get_functiondef('hub_private.notice_tick()'::regprocedure) into definition;
 definition:=replace(definition,'FUNCTION hub_private.notice_tick(','FUNCTION hub_private.notice_tick_before_contracts(');execute definition;
end$$;
revoke all on function hub_private.notice_tick_before_contracts() from public,anon,authenticated;
create or replace function hub_private.notice_tick() returns integer language plpgsql security definer set search_path='' as $$declare f record;begin
 for f in select workspace_id,contract_id from hub_private.commercial_formalizations where generate_forecasts loop perform hub_private.contract_forecasts(f.workspace_id,f.contract_id,(clock_timestamp() at time zone 'America/Fortaleza')::date+365);end loop;
 return hub_private.notice_tick_before_contracts();end$$;
create function public.hub_formalize_opportunity(w uuid,o uuid,expected_revision bigint,operation_id uuid,body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op public.hub_opportunities;q public.hub_proposals;c uuid;document uuid;path text;meta jsonb;cmd hub_private.command_receipts;payload jsonb;answer jsonb;projects uuid[]:='{}';person uuid;mode text;context_before text:=coalesce(current_setting('hub.opportunity',true),'');begin
 if not public.hub_can(w,'admin',true) or not public.hub_can(w,'finance',true) then raise exception 'Formalização exige Administração e acesso financeiro' using errcode='42501';end if;
 if operation_id is null or jsonb_typeof(body) is distinct from 'object' or length(body::text)>10000 or exists(select 1 from jsonb_object_keys(body) k where k not in('proposal_id','contract_id','document_id','document_label','owner_id','starts_on','ends_on','renews_on','notice_days','project_mode','project_id','forecasts_confirmed','confirmation')) or nullif(btrim(body->>'confirmation'),'') is null or body->'forecasts_confirmed' is null or jsonb_typeof(body->'forecasts_confirmed')<>'boolean' then raise exception 'Confira formalização e confirmação explícita das previsões' using errcode='22023';end if;
 payload:=jsonb_build_object('o',o,'revision',expected_revision,'body',body);perform pg_advisory_xact_lock(hashtextextended(w::text||operation_id::text,0));
 select * into cmd from hub_private.command_receipts r where r.workspace_id=w and r.operation_id=hub_formalize_opportunity.operation_id;
 if found then if cmd.actor_id<>auth.uid() or cmd.kind<>'formalization' or cmd.payload<>payload then raise exception 'Operação reutilizada' using errcode='22023';end if;return cmd.result;end if;
 select * into op from public.hub_opportunities where workspace_id=w and id=o;if not found then raise exception 'Oportunidade indisponível' using errcode='42501';end if;
 perform 1 from public.hub_leads where workspace_id=w and id=op.lead_id for update;
 select * into op from public.hub_opportunities where workspace_id=w and id=o for update;
 if not public.hub_can(w,'admin',true) or not public.hub_can(w,'finance',true) then raise exception 'Vínculo ou permissão alterados durante a gravação' using errcode='42501';end if;
 if expected_revision is distinct from op.revision then return jsonb_build_object('status','conflict','current',public.hub_opportunity_detail(w,o));end if;
 if op.status not in('active','waiting') then raise exception 'Formalize uma oportunidade em andamento; não reabra contratação antiga' using errcode='22023';end if;
 select * into q from public.hub_proposals where workspace_id=w and id=(body->>'proposal_id')::uuid and opportunity_id=o for update;
 if not found or q.status<>'Aceita' or exists(select 1 from public.hub_proposals where workspace_id=w and opportunity_id=o and series_id=q.series_id and version>q.version) then raise exception 'Escolha a versão atual aprovada pela Administração' using errcode='22023';end if;
 if exists(select 1 from public.hub_contracts where workspace_id=w and proposal_id=q.id) then raise exception 'A proposta já origina contrato. Consulte o existente' using errcode='22023';end if;
 c:=(body->>'contract_id')::uuid;document:=(body->>'document_id')::uuid;person:=(body->>'owner_id')::uuid;mode:=body->>'project_mode';
 if c is null or document is null or person is null or not exists(select 1 from public.hub_members where workspace_id=w and user_id=person and active) or mode not in('none','create','existing') or mode is null or nullif(body->>'starts_on','') is null or nullif(btrim(body->>'document_label'),'') is null then raise exception 'Informe documento, responsável ativo, início e opção de projeto' using errcode='22023';end if;
 path:=w::text||'/opportunity/'||o::text||'/'||document::text||'.pdf';select metadata into meta from storage.objects where bucket_id='hub-private-documents' and name=path;
 if not found or coalesce(meta->>'mimetype','')<>'application/pdf' then raise exception 'Envie o PDF assinado antes de confirmar' using errcode='22023';end if;
 perform set_config('hub.opportunity',o::text,true);
 if mode='create' then if not public.hub_open_project(w,q.id) then raise exception 'Não foi possível criar o projeto' using errcode='22023';end if;projects:=array[q.id];
 elsif mode='existing' then if not exists(select 1 from public.hub_projects where workspace_id=w and proposal_id=(body->>'project_id')::uuid and lead_id=op.lead_id and opportunity_id=o) then raise exception 'Projeto de outra negociação' using errcode='42501';end if;projects:=array[(body->>'project_id')::uuid];end if;
 answer:=public.hub_save_contract(w,c,null,gen_random_uuid(),jsonb_build_object('lead_id',op.lead_id,'proposal_id',q.id,'project_ids',to_jsonb(projects),'title',q.record->>'title','owner',(select p->>'name' from jsonb_array_elements(public.hub_registry_people(w)) p where p->>'id'=person::text),'owner_id',person,'status','Vigente','starts_on',body->>'starts_on','ends_on',body->>'ends_on','renews_on',body->>'renews_on','notice_days',coalesce(body->>'notice_days','30')::integer,'cancel_notice_days',30,'amount',q.record->'setup','monthly',q.record->'monthly','conditions',coalesce(q.record->>'terms',''),'confirmation',body->>'confirmation'));
 insert into public.hub_private_documents values(w,document,'contract',c,path,btrim(body->>'document_label'),auth.uid(),clock_timestamp(),meta);
 insert into hub_private.commercial_formalizations(workspace_id,opportunity_id,contract_id,proposal_id,document_id,actor_id,generate_forecasts,project_mode) values(w,o,c,q.id,document,auth.uid(),(body->>'forecasts_confirmed')::boolean,mode);
 if (body->>'forecasts_confirmed')::boolean then
  if exists(select 1 from public.hub_receivables where workspace_id=w and proposal_id=q.id) then raise exception 'Já há previsões: revise a origem antes de formalizar com geração' using errcode='22023';end if;
  perform hub_private.contract_forecasts(w,c,greatest((clock_timestamp() at time zone 'America/Fortaleza')::date,(body->>'starts_on')::date)+365);
 end if;
 update public.hub_opportunities set stage='closed',status='won',primary_activity_id=null where workspace_id=w and id=o;
 update public.hub_activities set status='Cancelada',result='Contratação formalizada; ação comercial encerrada' where workspace_id=w and opportunity_id=o and not support and project_proposal_id is null and status in('Pendente','Em andamento');
 insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,reference_id,description,payload) values(w,o,auth.uid(),'formalization',c,'Contratação confirmada com documento assinado',jsonb_build_object('proposal_id',q.id,'version',q.version,'contract_id',c,'project_ids',projects,'starts_on',body->>'starts_on'));
 insert into public.hub_registry_events(workspace_id,kind,record_id,lead_id,contract_id,actor_id,action,financial,after_record) values(w,'contract',c,op.lead_id,c,auth.uid(),'Formalização e documento assinado confirmados',true,jsonb_build_object('document_id',document,'proposal_id',q.id,'version',q.version,'confirmation',body->>'confirmation'));
 answer:=jsonb_build_object('status','saved','current',public.hub_opportunity_detail(w,o),'contract_id',c);insert into hub_private.command_receipts values(w,operation_id,auth.uid(),'formalization',payload,answer);perform set_config('hub.opportunity',context_before,true);return answer;
end$$;
revoke all on function public.hub_formalize_opportunity(uuid,uuid,bigint,uuid,jsonb) from public,anon;grant execute on function public.hub_formalize_opportunity(uuid,uuid,bigint,uuid,jsonb) to authenticated;

-- Current opportunity pipeline; legacy company indicators keep their original coverage.
create function public.hub_opportunity_export(w uuid,q text default '',stage_filter text default '',status_filter text default '',owner_filter uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]') into result from (
  select o.id,o.lead_id,l.name company_name,o.title,o.stage,o.status,o.owner_id,o.owner_legacy,o.solution_ids,o.created_at,o.legacy,a.title next_action,a.due_on,
  case when public.hub_can(w,'finance') then (p.record->>'setup')::numeric end potential_setup,case when public.hub_can(w,'finance') then (p.record->>'monthly')::numeric end potential_monthly
  from public.hub_opportunities o join public.hub_leads l on (l.workspace_id,l.id)=(o.workspace_id,o.lead_id) left join public.hub_activities a on (a.workspace_id,a.id)=(o.workspace_id,o.primary_activity_id) and a.status in('Pendente','Em andamento')
  left join lateral(select record from public.hub_proposals p where p.workspace_id=w and p.opportunity_id=o.id and p.status not in('Substituída','Recusada','Expirada') order by p.version desc,p.id limit 1)p on true
  where o.workspace_id=w and (q='' or l.name ilike '%'||q||'%' or o.title ilike '%'||q||'%') and (stage_filter='' or o.stage=stage_filter) and (status_filter='' or o.status=status_filter) and (owner_filter is null or o.owner_id=owner_filter)
 )x;
 if jsonb_array_length(result)>25000 then raise exception 'Divida o recorte; exportação limitada a 25000 oportunidades' using errcode='54000';end if;return result;
end$$;
create function public.hub_opportunity_metrics(w uuid,start_on date,end_on date,owner_filter uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501';end if;
 if start_on is null or end_on is null or end_on<start_on or end_on-start_on>3660 then raise exception 'Período inválido' using errcode='22023';end if;
 return(with cohort as materialized(select * from public.hub_opportunities where workspace_id=w and not legacy and (created_at at time zone 'America/Fortaleza')::date between start_on and end_on and (owner_filter is null or owner_id=owner_filter))
 select jsonb_build_object('start',start_on,'end',end_on,'created',(select count(*) from cohort),'formalized',(select count(*) from cohort where status='won'),'legacy_excluded',(select count(*) from public.hub_opportunities where workspace_id=w and legacy and (owner_filter is null or owner_id=owner_filter)),
 'stages',(select coalesce(jsonb_object_agg(stage,n),'{}') from(select stage,count(*) n from cohort group by stage)x),'statuses',(select coalesce(jsonb_object_agg(status,n),'{}') from(select status,count(*) n from cohort group by status)x),
 'pending',(select count(*) from public.hub_activities a join public.hub_opportunities o on (o.workspace_id,o.id)=(a.workspace_id,a.opportunity_id) where a.workspace_id=w and a.project_proposal_id is null and not a.support and a.status in('Pendente','Em andamento') and o.status in('active','waiting','paused') and a.due_on between start_on and end_on and (owner_filter is null or a.assigned_user_id=owner_filter)),
 'customer_response_available',false,'coverage','Novas oportunidades registradas após a expansão; migração legada excluída da conversão.'));
end$$;
revoke all on function public.hub_opportunity_export(uuid,text,text,text,uuid),public.hub_opportunity_metrics(uuid,date,date,uuid) from public,anon;
grant execute on function public.hub_opportunity_export(uuid,text,text,text,uuid),public.hub_opportunity_metrics(uuid,date,date,uuid) to authenticated;


do $$declare definition text;begin
 definition:=pg_get_functiondef('public.hub_opportunity_command(uuid,uuid,bigint,uuid,text,jsonb)'::regprocedure);
 definition:=replace(definition,$s$if nullif(body->>'time','') is not null then update public.hub_meetings$s$,$s$if nullif(body->>'time','') is null and row_meeting.starts_at is not null then update public.hub_meetings set starts_at=((body->>'date')::date+(row_meeting.starts_at at time zone 'America/Fortaleza')::time) at time zone 'America/Fortaleza' where workspace_id=w and id=target;end if;
  if nullif(body->>'time','') is not null then update public.hub_meetings$s$);
 definition:=replace(definition,$s$  perform public.hub_save_meeting(w,op.lead_id$s$,$s$  if nullif(body->'record'->>'owner_id','') is not null and not exists(select 1 from public.hub_members where workspace_id=w and user_id=(body->'record'->>'owner_id')::uuid and active) then raise exception 'Responsável inativo ou de outro espaço' using errcode='22023';end if;
  perform public.hub_save_meeting(w,op.lead_id$s$);execute definition;
 definition:=pg_get_functiondef('public.hub_opportunities_page(uuid,text,text,text,uuid,integer)'::regprocedure);
 definition:=replace(definition,'a.status activity_status',$s$a.status activity_status,
 case when public.hub_can(w,'finance') then (select (p.record->>'setup')::numeric from public.hub_proposals p where p.workspace_id=w and p.opportunity_id=o.id and p.status not in('Substituída','Recusada','Expirada') order by version desc,id limit 1) end potential_setup,
 case when public.hub_can(w,'finance') then (select (p.record->>'monthly')::numeric from public.hub_proposals p where p.workspace_id=w and p.opportunity_id=o.id and p.status not in('Substituída','Recusada','Expirada') order by version desc,id limit 1) end potential_monthly$s$);execute definition;
end$$;

-- Sending channel is metadata of the same send, not a second commercial event.
do $$declare definition text;begin
 definition:=pg_get_functiondef('hub_private.opportunity_child_event()'::regprocedure);
 definition:=replace(definition,$s$ if new.opportunity_id is null then$s$,$s$ if tg_op='UPDATE' and tg_table_name='hub_proposals' then
  if (to_jsonb(new)-'record')=(to_jsonb(old)-'record') and ((to_jsonb(new)->'record')-'sentChannel')=((to_jsonb(old)->'record')-'sentChannel') then return new;end if;
 end if;
 if new.opportunity_id is null then$s$);execute definition;
end$$;


-- Workspace dashboard and agenda must reflect the same opportunity states.
do $$declare definition text;begin
 definition:=pg_get_functiondef('public.hub_opportunity_overview(uuid)'::regprocedure);
 definition:=replace(definition,$s$'companies',(select$s$,$s$'stages',(select coalesce(jsonb_object_agg(stage,n),'{}') from(select stage,count(*) n from public.hub_opportunities where workspace_id=w group by stage)x),'companies',(select$s$);execute definition;
 definition:=pg_get_functiondef('public.hub_save_opportunity(uuid,uuid,bigint,uuid,jsonb)'::regprocedure);
 definition:=replace(definition,$s$where workspace_id=w and id=activity and status in$s$,$s$where workspace_id=w and opportunity_id=saved.id and project_proposal_id is null and not support and (id=activity or status_value in('no_interest','no_fit','cancelled')) and status in$s$);execute definition;
end$$;

notify pgrst,'reload schema';
commit;
