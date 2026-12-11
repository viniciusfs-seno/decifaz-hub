begin;

create table hub_private.external_negotiations (
 workspace_id uuid not null,
 opportunity_id uuid not null,
 service text not null check (btrim(service) <> '' and length(service) <= 180),
 country text not null check (country ~ '^[A-Z]{2}$'),
 reported_on date,
 report_kind text not null check (report_kind in ('terms','agreement')),
 scope text not null check (length(scope) <= 6000),
 evidence text not null check (length(evidence) <= 2000),
 pending text not null check (length(pending) <= 3000),
 currency text check (currency in ('BRL','ARS')),
 setup numeric(12,2) check (setup >= 0),
 maintenance numeric(12,2) check (maintenance >= 0),
 maintenance_period text check (maintenance_period in ('monthly','quarterly','yearly','one_off')),
 revision bigint not null default 1,
 recorded_at timestamptz not null default clock_timestamp(),
 recorded_by uuid not null,
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null,
 primary key (workspace_id,opportunity_id),
 foreign key (workspace_id,opportunity_id) references public.hub_opportunities(workspace_id,id) on delete cascade,
 check (currency is not null or (setup is null and maintenance is null)),
 check (maintenance is not null or maintenance_period is null)
);
alter table hub_private.external_negotiations enable row level security;
revoke all on hub_private.external_negotiations from public,anon,authenticated;

create function hub_private.external_negotiation(p_workspace uuid,p_opportunity uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 record_row hub_private.external_negotiations;
 can_read_finance boolean;
begin
 if auth.uid() is null or not public.hub_can(p_workspace,'commercial') then
  raise exception 'Negociação indisponível' using errcode='42501';
 end if;

 select * into record_row from hub_private.external_negotiations
 where workspace_id=p_workspace and opportunity_id=p_opportunity;
 if not found then return null; end if;

 can_read_finance:=public.hub_can(p_workspace,'finance');
 return (to_jsonb(record_row)-array['workspace_id','opportunity_id','currency','setup','maintenance','maintenance_period'])
 || jsonb_build_object(
  'finance', case when can_read_finance then jsonb_build_object('currency',record_row.currency,'setup',record_row.setup,'maintenance',record_row.maintenance,'maintenance_period',record_row.maintenance_period) end,
  'can_edit_finance', can_read_finance and public.hub_can(p_workspace,'admin',true),
  'proposal_accepted',exists(select 1 from public.hub_proposals where workspace_id=p_workspace and opportunity_id=p_opportunity and status='Aceita'),
  'formalized',exists(select 1 from hub_private.commercial_formalizations where workspace_id=p_workspace and opportunity_id=p_opportunity),
  'project_started',exists(select 1 from public.hub_projects where workspace_id=p_workspace and opportunity_id=p_opportunity and status<>'Planejado'),
  'receipt_recorded',case when can_read_finance then exists(
   select 1 from public.hub_receipts r join public.hub_proposals p on (p.workspace_id,p.id)=(r.workspace_id,r.proposal_id)
   where p.workspace_id=p_workspace and p.opportunity_id=p_opportunity and r.reversed_at is null
  ) end
 );
end;
$$;

create function hub_private.save_external_negotiation(
 p_workspace uuid,p_opportunity uuid,p_expected_revision bigint,p_operation uuid,p_body jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 receipt hub_private.command_receipts;
 payload jsonb;
 record_row hub_private.external_negotiations;
 opportunity_key uuid:=p_opportunity;
 lead_key uuid;
 company jsonb;
 body_for_opportunity jsonb;
 amounts jsonb;
 report_date date;
 country_value text;
 currency_value text;
 setup_value numeric;
 maintenance_value numeric;
 period_value text;
 answer jsonb;
begin
 if actor is null or not public.hub_can(p_workspace,'commercial',true) then
  raise exception 'Acesso negado' using errcode='42501';
 end if;
 if p_operation is null or jsonb_typeof(p_body) is distinct from 'object' or length(p_body::text)>16000 then
  raise exception 'Relato inválido' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_object_keys(p_body) as k where k not in
  ('company','company_id','owner_id','service','country','reported_on','report_kind','scope','evidence','pending','finance'))
 or exists(select 1 from jsonb_each(p_body) as e where e.key not in ('company','finance')
  and jsonb_typeof(e.value) is distinct from 'string') then
  raise exception 'Campos do relato inválidos' using errcode='22023';
 end if;
 country_value:=p_body->>'country';
 if country_value is null or country_value !~ '^[A-Z]{2}$'
  or nullif(btrim(p_body->>'service'),'') is null or length(p_body->>'service')>180
  or coalesce(p_body->>'report_kind','') not in ('terms','agreement')
  or length(coalesce(p_body->>'scope',''))>6000 or length(coalesce(p_body->>'evidence',''))>2000
  or length(coalesce(p_body->>'pending',''))>3000 then
  raise exception 'Confira serviço, país, situação e tamanho dos campos' using errcode='22023';
 end if;
 if nullif(p_body->>'reported_on','') is not null then
  if p_body->>'reported_on' !~ '^\d{4}-\d{2}-\d{2}$' then
   raise exception 'Informe a data no formato esperado' using errcode='22023';
  end if;
  report_date:=(p_body->>'reported_on')::date;
  if report_date>(clock_timestamp() at time zone 'America/Fortaleza')::date then
   raise exception 'A data informada ainda não ocorreu' using errcode='22023';
  end if;
 end if;
 amounts:=p_body->'finance';
 if amounts is not null then
  if not (public.hub_can(p_workspace,'finance') and public.hub_can(p_workspace,'admin',true)) then
   raise exception 'Somente Administração com acesso financeiro registra condições' using errcode='42501';
  end if;
  if jsonb_typeof(amounts) is distinct from 'object' then
   raise exception 'Condições financeiras inválidas' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_each(amounts) as e where e.key not in ('currency','setup','maintenance','maintenance_period')
   or jsonb_typeof(e.value) is distinct from 'string') then
   raise exception 'Condições financeiras inválidas' using errcode='22023';
  end if;
  currency_value:=nullif(amounts->>'currency','');
  period_value:=nullif(amounts->>'maintenance_period','');
  if currency_value is not null and currency_value not in ('BRL','ARS')
   or coalesce(amounts->>'setup','') !~ '^(|[0-9]{1,10}(\.[0-9]{1,2})?)$'
   or coalesce(amounts->>'maintenance','') !~ '^(|[0-9]{1,10}(\.[0-9]{1,2})?)$'
   or period_value is not null and period_value not in ('monthly','quarterly','yearly','one_off') then
   raise exception 'Confira moeda, valores e periodicidade' using errcode='22023';
  end if;
  setup_value:=nullif(amounts->>'setup','')::numeric;
  maintenance_value:=nullif(amounts->>'maintenance','')::numeric;
  if ((setup_value is not null or maintenance_value is not null) and currency_value is null)
   or (period_value is not null and maintenance_value is null) then
   raise exception 'Informe moeda para os valores e periodicidade somente com manutenção' using errcode='22023';
  end if;
 end if;

 payload:=jsonb_build_object('o',p_opportunity,'revision',p_expected_revision,'body',p_body);
 perform pg_advisory_xact_lock(hashtextextended(p_workspace::text||p_operation::text,0));
 select * into receipt from hub_private.command_receipts where workspace_id=p_workspace and operation_id=p_operation;
 if found then
  if receipt.actor_id<>actor or receipt.kind<>'external_negotiation' or receipt.payload<>payload then
   raise exception 'Operação já utilizada' using errcode='22023';
  end if;
  return receipt.result;
 end if;

 if opportunity_key is null then
  if p_expected_revision is not null or (p_body?'company')=(p_body?'company_id') then
   raise exception 'Escolha um cadastro existente ou informe uma nova empresa' using errcode='22023';
  end if;
  body_for_opportunity:=jsonb_build_object('title',btrim(p_body->>'service'),'stage','negotiation');
  if nullif(p_body->>'owner_id','') is not null then
   body_for_opportunity:=body_for_opportunity||jsonb_build_object('owner_id',p_body->>'owner_id');
  end if;
  if p_body?'company' then
   company:=p_body->'company';
   if jsonb_typeof(company) is distinct from 'object' then
    raise exception 'Informe o nome da nova empresa' using errcode='22023';
   end if;
   if exists(select 1 from jsonb_each(company) as e where e.key not in ('name','city') or jsonb_typeof(e.value) is distinct from 'string')
    or nullif(btrim(company->>'name'),'') is null or length(company->>'name')>300 then
    raise exception 'Confira o nome da nova empresa' using errcode='22023';
   end if;
   body_for_opportunity:=body_for_opportunity||jsonb_build_object('company',company||jsonb_build_object('profile',jsonb_build_object('country',country_value)));
  else
   if nullif(p_body->>'company_id','') is null then
    raise exception 'Selecione uma empresa' using errcode='22023';
   end if;
   body_for_opportunity:=body_for_opportunity||jsonb_build_object('company_id',p_body->>'company_id');
  end if;
  answer:=public.hub_save_opportunity(p_workspace,null,null,gen_random_uuid(),body_for_opportunity);
  opportunity_key:=(answer#>>'{current,opportunity,id}')::uuid;
 elsif p_body ?| array['company','company_id','owner_id'] then
  raise exception 'Edite empresa e responsável na ficha da negociação' using errcode='22023';
 else
  select lead_id into lead_key from public.hub_opportunities
   where workspace_id=p_workspace and id=opportunity_key;
  if lead_key is null then raise exception 'Negociação indisponível' using errcode='42501'; end if;
  perform 1 from public.hub_leads where workspace_id=p_workspace and id=lead_key for update;
  perform 1 from public.hub_opportunities where workspace_id=p_workspace and id=opportunity_key for update;
  if not found then raise exception 'Negociação indisponível' using errcode='42501'; end if;
 end if;

 perform 1 from public.hub_members where workspace_id=p_workspace and user_id=actor and active for share;
 if not found or not public.hub_can(p_workspace,'commercial',true)
  or amounts is not null and not (public.hub_can(p_workspace,'finance') and public.hub_can(p_workspace,'admin',true)) then
  raise exception 'Vínculo ou permissão alterados durante a gravação' using errcode='42501';
 end if;

 select * into record_row from hub_private.external_negotiations
  where workspace_id=p_workspace and opportunity_id=opportunity_key for update;
 if p_expected_revision is distinct from record_row.revision then
  return jsonb_build_object('status','conflict','revision',record_row.revision,'opportunity_id',opportunity_key);
 end if;
 if amounts is null then
  currency_value:=record_row.currency;
  setup_value:=record_row.setup;
  maintenance_value:=record_row.maintenance;
  period_value:=record_row.maintenance_period;
 end if;

 insert into hub_private.external_negotiations (
  workspace_id,opportunity_id,service,country,reported_on,report_kind,scope,evidence,pending,
  currency,setup,maintenance,maintenance_period,recorded_by,updated_by
 ) values (
  p_workspace,opportunity_key,btrim(p_body->>'service'),country_value,report_date,p_body->>'report_kind',
  btrim(coalesce(p_body->>'scope','')),btrim(coalesce(p_body->>'evidence','')),btrim(coalesce(p_body->>'pending','')),
  currency_value,setup_value,maintenance_value,period_value,actor,actor
 )
 on conflict (workspace_id,opportunity_id) do update set
  service=excluded.service,country=excluded.country,reported_on=excluded.reported_on,report_kind=excluded.report_kind,
  scope=excluded.scope,evidence=excluded.evidence,pending=excluded.pending,currency=excluded.currency,setup=excluded.setup,
  maintenance=excluded.maintenance,maintenance_period=excluded.maintenance_period,revision=record_row.revision+1,
  updated_by=actor,updated_at=clock_timestamp()
 returning revision into p_expected_revision;

 insert into public.hub_opportunity_events(workspace_id,opportunity_id,actor_id,kind,reference_id,description,payload)
 values(p_workspace,opportunity_key,actor,'external_report',opportunity_key,
  case when record_row.revision is null then 'Relato de negociação externa registrado' else 'Relato de negociação externa atualizado' end,
  jsonb_build_object('reported_on',report_date,'report_kind',p_body->>'report_kind','revision',p_expected_revision));
 answer:=jsonb_build_object('status','saved','revision',p_expected_revision,'opportunity_id',opportunity_key);
 insert into hub_private.command_receipts values(p_workspace,p_operation,actor,'external_negotiation',payload,answer);
 return answer;
end;
$$;

create function public.hub_external_negotiation(w uuid,o uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select hub_private.external_negotiation(w,o)
$$;

create function public.hub_save_external_negotiation(w uuid,o uuid,expected_revision bigint,operation_id uuid,body jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select hub_private.save_external_negotiation(w,o,expected_revision,operation_id,body)
$$;

revoke all on function hub_private.external_negotiation(uuid,uuid),
 hub_private.save_external_negotiation(uuid,uuid,bigint,uuid,jsonb),
 public.hub_external_negotiation(uuid,uuid),
 public.hub_save_external_negotiation(uuid,uuid,bigint,uuid,jsonb) from public,anon,authenticated;
grant execute on function hub_private.external_negotiation(uuid,uuid),
 hub_private.save_external_negotiation(uuid,uuid,bigint,uuid,jsonb),
 public.hub_external_negotiation(uuid,uuid),
 public.hub_save_external_negotiation(uuid,uuid,bigint,uuid,jsonb) to authenticated;

commit;
