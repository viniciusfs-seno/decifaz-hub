begin;
insert into auth.users(id) values('00000000-0000-4000-8000-000000002001'),('00000000-0000-4000-8000-000000002002');
insert into public.hub_workspaces(id,name) values('00000000-0000-4000-8000-000000002003','Moedas fictícias');
insert into public.hub_members(workspace_id,user_id,role) values
 ('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002001','admin'),
 ('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002002','commercial');
insert into public.hub_leads(workspace_id,id,name,city,profile) values
 ('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002004','Estudio Rosario · ficticio','Rosario','{"country":"AR","address_region":"Santa Fe"}'),
 ('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002005','Café Fortaleza · fictício','Fortaleza','{"uf":"CE"}');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000002001',true);
do $$
declare w uuid:='00000000-0000-4000-8000-000000002003'; ar uuid:='00000000-0000-4000-8000-000000002004'; br uuid:='00000000-0000-4000-8000-000000002005';
 p1 uuid:='00000000-0000-4000-8000-000000002011'; p2 uuid:='00000000-0000-4000-8000-000000002012'; p3 uuid:='00000000-0000-4000-8000-000000002013'; p4 uuid:='00000000-0000-4000-8000-000000002014';
 dt date:=(now() at time zone 'America/Fortaleza')::date; week date; report jsonb; history jsonb; saved jsonb;
 body text:='{"title":"Teste","scope":"Escopo","validity":"2030-12-31","setup":%s,"monthly":10,"services":[]%s}';
begin
 -- Without a currency, an Argentine establishment is priced in ARS and a Brazilian one in BRL.
 if not public.hub_save_proposal(w,ar,p1,p1,1,null,format(body,'200000','')::jsonb,null,null,null)
 or not public.hub_save_proposal(w,br,p2,p2,1,null,format(body,'100','')::jsonb,null,null,null) then raise exception 'save'; end if;
 if (select record->>'currency' from public.hub_proposals_visible where workspace_id=w and id=p1) is distinct from 'ARS'
 or (select record->>'currency' from public.hub_proposals_visible where workspace_id=w and id=p2) is distinct from 'BRL' then raise exception 'default currency'; end if;
 -- An explicit choice wins over the suggestion; anything but BRL or ARS is refused.
 if not public.hub_save_proposal(w,ar,p3,p3,1,null,format(body,'50',',"currency":"BRL"')::jsonb,null,null,null) then raise exception 'explicit'; end if;
 if (select record->>'currency' from public.hub_proposals_visible where workspace_id=w and id=p3) is distinct from 'BRL' then raise exception 'explicit currency'; end if;
 if public.hub_save_proposal(w,ar,p4,p4,1,null,format(body,'50',',"currency":"USD"')::jsonb,null,null,null) then raise exception 'invalid currency accepted'; end if;

 -- Without price rights, the currency cannot be sent, and an edit keeps the current one.
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000002002',true);
 if public.hub_save_proposal(w,ar,p3,p3,1,null,'{"title":"Teste","scope":"Novo","validity":"2030-12-31","services":[],"currency":"ARS"}',null,null,null) then raise exception 'commercial currency'; end if;
 if not public.hub_save_proposal(w,ar,p3,p3,1,null,'{"title":"Teste","scope":"Novo","validity":"2030-12-31","services":[]}',null,null,null) then raise exception 'commercial edit'; end if;
 if not public.hub_save_proposal(w,ar,p4,p4,1,null,'{"title":"Teste","scope":"Novo","validity":"2030-12-31","services":[]}',null,null,null) then raise exception 'commercial new'; end if;
 -- The commercial role does not see prices or currency; check as admin.
 perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000002001',true);
 if (select record->>'currency' from public.hub_proposals_visible where workspace_id=w and id=p3) is distinct from 'BRL' then raise exception 'commercial edit kept currency'; end if;
 if (select record->>'currency' from public.hub_proposals_visible where workspace_id=w and id=p4) is distinct from 'ARS' then raise exception 'commercial new currency'; end if;

 -- Accepted proposals carry the currency into the project, forecasts and receipts.
 if not public.hub_save_proposal(w,ar,p1,p1,1,null,null,'Enviada',dt,'Envio') or not public.hub_save_proposal(w,ar,p1,p1,1,null,null,'Aceita',dt,'Aceite')
 or not public.hub_save_proposal(w,br,p2,p2,1,null,null,'Enviada',dt,'Envio') or not public.hub_save_proposal(w,br,p2,p2,1,null,null,'Aceita',dt,'Aceite')
 or not public.hub_open_project(w,p1) or not public.hub_open_project(w,p2)
 or not public.hub_forecast(w,p1,'Implantação',dt) or not public.hub_forecast(w,p2,'Implantação',dt)
 or not public.hub_receive(w,p1,'Implantação','0001-01-01',gen_random_uuid(),dt,150000)
 or not public.hub_receive(w,p2,'Implantação','0001-01-01',gen_random_uuid(),dt,40) then raise exception 'project flow'; end if;
 if (select approved->>'currency' from public.hub_projects_visible where workspace_id=w and proposal_id=p1) is distinct from 'ARS' then raise exception 'project currency'; end if;

 -- Weekly review: BRL totals keep their keys; ARS has its own and never adds to BRL.
 week:=dt-(extract(isodow from dt)::integer-1);
 report:=public.hub_financial_week(w,week);
 if (report->'totals'->>'forecast')::numeric is distinct from 100 or (report->'totals'->>'received')::numeric is distinct from 40
 or (report->'totals_ars'->>'forecast')::numeric is distinct from 200000 or (report->'totals_ars'->>'received')::numeric is distinct from 150000 then raise exception 'week totals %',report->'totals'||report->'totals_ars'; end if;
 if not exists(select 1 from jsonb_array_elements(report->'items') i where i->>'kind'='forecast' and i->>'currency'='ARS' and (i->>'expected')::numeric=200000) then raise exception 'week item currency'; end if;

 -- Monthly history splits revenue by currency the same way.
 history:=public.hub_metric_history(w,dt,dt);
 if (history->'rows'->0->>'receita_prevista')::numeric is distinct from 100 or (history->'rows'->0->>'receita_prevista_ars')::numeric is distinct from 200000
 or (history->'rows'->0->>'receita_realizada_ars')::numeric is distinct from 150000 then raise exception 'history %',history->'rows'->0; end if;

 -- Contracts from a proposal follow its currency; standalone contracts choose it.
 saved:=public.hub_save_contract(w,gen_random_uuid(),null,gen_random_uuid(),jsonb_build_object('lead_id',ar,'proposal_id',p1,'title','Contrato','owner','Equipe','status','Vigente','starts_on',dt,'notice_days',30,'amount',200000,'monthly',10,'conditions','','confirmation','Teste','currency','BRL'));
 if saved->'current'->'financial'->>'currency' is distinct from 'ARS' then raise exception 'contract from proposal %',saved; end if;
 saved:=public.hub_save_contract(w,gen_random_uuid(),null,gen_random_uuid(),jsonb_build_object('lead_id',ar,'title','Contrato avulso','owner','Equipe','status','Vigente','starts_on',dt,'notice_days',30,'amount',10,'monthly',10,'conditions','','confirmation','Teste','currency','ARS'));
 if saved->'current'->'financial'->>'currency' is distinct from 'ARS' then raise exception 'standalone contract'; end if;
 begin
  perform public.hub_save_contract(w,gen_random_uuid(),null,gen_random_uuid(),jsonb_build_object('lead_id',ar,'title','Contrato avulso','owner','Equipe','status','Vigente','starts_on',dt,'notice_days',30,'amount',10,'monthly',10,'conditions','','confirmation','Teste','currency','USD'));
  raise exception 'invalid contract currency accepted';
 exception when sqlstate '22023' then null;
 end;
end $$;
-- Due center: revenue rows carry their proposal currency; a Decifaz bill linked to the ARS project stays BRL.
reset role;
insert into public.hub_internal_obligations(workspace_id,id,title,supplier,category,owner,amount,frequency,anchor_on,status,project_id)
 values('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002021','Conta fictícia','Exemplo','Teste','Equipe',50,0,current_date,'Ativa','00000000-0000-4000-8000-000000002011');
insert into public.hub_internal_bills(workspace_id,obligation_id,competency,due_on,amount)
 values('00000000-0000-4000-8000-000000002003','00000000-0000-4000-8000-000000002021',current_date,current_date,50);
set local role authenticated;
do $$
declare rows jsonb:=public.hub_dues('00000000-0000-4000-8000-000000002003','all',closed=>true)->'rows';
begin
 if not exists(select 1 from jsonb_array_elements(rows) r where r->>'kind'='forecast' and r->>'record_id'='00000000-0000-4000-8000-000000002011' and r->>'currency'='ARS')
 or not exists(select 1 from jsonb_array_elements(rows) r where r->>'kind'='forecast' and r->>'record_id'='00000000-0000-4000-8000-000000002012' and r->>'currency'='BRL')
 or not exists(select 1 from jsonb_array_elements(rows) r where r->>'kind'='bill' and r->>'project_id'='00000000-0000-4000-8000-000000002011' and r->>'currency'='BRL')
 then raise exception 'due currency %',rows; end if;
end $$;
rollback;
