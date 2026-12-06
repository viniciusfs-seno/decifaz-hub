begin;
-- Each proposal is priced in BRL or ARS. Projects copy the whole proposal record, and receivables,
-- receipts and contracts follow the proposal they come from, so they inherit its currency.
-- Totals never add different currencies: the existing revenue keys now count BRL only and ARS has its own keys.
-- Records without a currency are BRL, which is what every existing record was.

-- Replaces one exact fragment of a function definition, or stops the migration if it is not there.
create function pg_temp.swap(definition text,old_text text,new_text text) returns text language plpgsql as $f$
begin
 if strpos(definition,old_text)=0 then raise exception 'Trecho não encontrado: %',left(old_text,120); end if;
 return replace(definition,old_text,new_text);
end $f$;

alter table hub_private.contract_values add column currency text not null default 'BRL' check(currency in('BRL','ARS'));

do $$declare d text;begin
 -- Proposals: currency is validated, defaults to ARS for Argentine establishments, and only price editors may set it.
 d:=pg_get_functiondef('hub_private.save_proposal(uuid,uuid,uuid,uuid,integer,uuid,jsonb,text,date,text)'::regprocedure);
 d:=pg_temp.swap(d,$s$if body ?| array['setup','monthly','terms'] then return false; end if;$s$,
  $s$if body ?| array['setup','monthly','terms','currency'] then return false; end if;$s$);
 d:=pg_temp.swap(d,$s$'terms',curr.record->'terms') end;$s$,
  $s$'terms',curr.record->'terms','currency',coalesce(curr.record->'currency','"BRL"'::jsonb)) end;$s$);
 d:=pg_temp.swap(d,$s$or coalesce(jsonb_typeof(body->'services'),'') <> 'array' then return false; end if;$s$,
  $s$or coalesce(jsonb_typeof(body->'services'),'') <> 'array'
     or coalesce(nullif(body->>'currency',''),'BRL') not in ('BRL','ARS') then return false; end if;$s$);
 d:=pg_temp.swap(d,$s$'terms',coalesce(body->>'terms',''),'events','[]'::jsonb);$s$,
  $s$'terms',coalesce(body->>'terms',''),'currency',coalesce(nullif(body->>'currency',''),
      (select case when x.profile->>'country'='AR' then 'ARS' else 'BRL' end from public.hub_leads x where x.workspace_id=w and x.id=l)),'events','[]'::jsonb);$s$);
 execute d;

 -- Contracts: a contract from a proposal always uses the proposal currency; a standalone contract chooses it.
 d:=pg_get_functiondef('public.hub_save_contract(uuid,uuid,bigint,uuid,jsonb)'::regprocedure);
 d:=pg_temp.swap(d,$s$'amount','monthly','conditions','confirmation')) then raise exception 'Campo inválido' using errcode='22023';end if;$s$,
  $s$'amount','monthly','conditions','confirmation','currency')) then raise exception 'Campo inválido' using errcode='22023';end if;
 if coalesce(nullif(body->>'currency',''),'BRL') not in ('BRL','ARS') then raise exception 'Moeda inválida' using errcode='22023';end if;$s$);
 d:=pg_temp.swap(d,$s$'record',src.record) end)$s$,
  $s$'record',src.record) end,case when src.id is not null then coalesce(src.record->>'currency','BRL') else coalesce(nullif(body->>'currency',''),'BRL') end)$s$);
 d:=pg_temp.swap(d,$s$monthly=excluded.monthly,conditions=excluded.conditions;$s$,$s$monthly=excluded.monthly,conditions=excluded.conditions,currency=excluded.currency;$s$);
 execute d;

 -- Opportunity pipeline: the potential carries the currency of the proposal it comes from.
 d:=pg_get_functiondef('public.hub_opportunities_page(uuid,text,text,text,uuid,integer)'::regprocedure);
 d:=pg_temp.swap(d,$s$limit 1) end potential_monthly from public.hub_opportunities o$s$,
  $s$limit 1) end potential_monthly,
 case when public.hub_can(w,'finance') then (select coalesce(p.record->>'currency','BRL') from public.hub_proposals p where p.workspace_id=w and p.opportunity_id=o.id and p.status not in('Substituída','Recusada','Expirada') order by version desc,id limit 1) end potential_currency from public.hub_opportunities o$s$);
 execute d;
 d:=pg_get_functiondef('public.hub_opportunity_export(uuid,text,text,text,uuid)'::regprocedure);
 d:=pg_temp.swap(d,$s$then (p.record->>'monthly')::numeric end potential_monthly$s$,
  $s$then (p.record->>'monthly')::numeric end potential_monthly,case when public.hub_can(w,'finance') and p.record is not null then coalesce(p.record->>'currency','BRL') end potential_currency$s$);
 execute d;

 -- Monthly history: receita_* stay BRL; ARS revenue goes to receita_*_ars.
 d:=pg_get_functiondef('public.hub_metric_history(uuid,date,date,text,text)'::regprocedure);
 d:=pg_temp.swap(d,$s$select f.due_on,'receita_prevista',f.amount$s$,
  $s$select f.due_on,case when p.approved->>'currency'='ARS' then 'receita_prevista_ars' else 'receita_prevista' end,f.amount$s$);
 d:=pg_temp.swap(d,$s$select f.received_on,'receita_realizada',f.amount$s$,
  $s$select f.received_on,case when p.approved->>'currency'='ARS' then 'receita_realizada_ars' else 'receita_realizada' end,f.amount$s$);
 d:=pg_temp.swap(d,$s$'receita_realizada',coalesce((select amount from totals where bucket=m.bucket and k='receita_realizada'),0))$s$,
  $s$'receita_realizada',coalesce((select amount from totals where bucket=m.bucket and k='receita_realizada'),0),'receita_prevista_ars',coalesce((select amount from totals where bucket=m.bucket and k='receita_prevista_ars'),0),'receita_realizada_ars',coalesce((select amount from totals where bucket=m.bucket and k='receita_realizada_ars'),0))$s$);
 execute d;

 -- Weekly review: every item names its currency; income totals are BRL, with ARS income in totals_ars.
 -- Decifaz bills and expenses are BRL.
 d:=pg_get_functiondef('hub_private.financial_week_bundle(uuid,date,uuid)'::regprocedure);
 d:=pg_temp.swap(d,$s$coalesce(b.paid_amount,0) as actual,b.status$s$,$s$coalesce(b.paid_amount,0) as actual,b.status,'BRL'::text as currency$s$);
 d:=pg_temp.swap(d,$s$case when e.paid_on is null then 'Prevista' else 'Paga' end from public.hub_expenses e$s$,
  $s$case when e.paid_on is null then 'Prevista' else 'Paga' end,'BRL' from public.hub_expenses e$s$);
 d:=pg_temp.swap(d,$s$and r.reversed_at is null),0)),null,0,'Prevista'$s$,$s$and r.reversed_at is null),0)),null,0,'Prevista',coalesce(p.approved->>'currency','BRL')$s$);
 d:=pg_temp.swap(d,$s$r.received_on,0,0,r.received_on,r.amount,'Realizada'$s$,$s$r.received_on,0,0,r.received_on,r.amount,'Realizada',coalesce(p.approved->>'currency','BRL')$s$);
 d:=pg_temp.swap(d,$s$'forecast',coalesce(sum(expected) filter(where kind='forecast' and due_on$s$,
  $s$'forecast',coalesce(sum(expected) filter(where kind='forecast' and currency='BRL' and due_on$s$);
 d:=pg_temp.swap(d,$s$'received',coalesce(sum(actual) filter(where kind='receipt' and paid_on$s$,
  $s$'received',coalesce(sum(actual) filter(where kind='receipt' and currency='BRL' and paid_on$s$);
 d:=pg_temp.swap(d,$s$'overdue_income',coalesce(sum(outstanding) filter(where kind='forecast' and due_on<today),0),$s$,
  $s$'overdue_income',coalesce(sum(outstanding) filter(where kind='forecast' and currency='BRL' and due_on<today),0),$s$);
 d:=pg_temp.swap(d,$s$'items',coalesce((select jsonb_agg(to_jsonb(x))$s$,$s$'totals_ars',jsonb_build_object(
 'forecast',coalesce(sum(expected) filter(where kind='forecast' and currency='ARS' and due_on between start_on and start_on+6),0),
 'received',coalesce(sum(actual) filter(where kind='receipt' and currency='ARS' and paid_on between start_on and start_on+6),0),
 'overdue_income',coalesce(sum(outstanding) filter(where kind='forecast' and currency='ARS' and due_on<today),0)),
 'items',coalesce((select jsonb_agg(to_jsonb(x))$s$);
 execute d;
end$$;

-- Due center: each row names its currency. Only revenue forecasts follow their proposal (and so the contract made
-- from it); internal bills, subscriptions and expenses are BRL even when linked to an ARS project.
do $$declare d text;begin
 d:=pg_get_functiondef('public.hub_dues(uuid,text,uuid,text,uuid,uuid,integer,boolean)'::regprocedure);
 d:=pg_temp.swap(d,$s$jsonb_agg(to_jsonb(p) order by p.due_on,p.source_key)$s$,
  $s$jsonb_agg(to_jsonb(p)||jsonb_build_object('currency',case when p.kind='forecast' then coalesce((select o.approved->>'currency' from hub_private.finance_origins o where o.workspace_id=w and o.proposal_id=p.record_id),'BRL') else 'BRL' end) order by p.due_on,p.source_key)$s$);
 execute d;
end$$;
commit;
