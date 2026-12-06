begin;
insert into auth.users(id) values('00000000-0000-4000-8000-000000003001');
insert into public.hub_workspaces(id,name) values('00000000-0000-4000-8000-000000003003','Perfis fictícios');
insert into public.hub_members(workspace_id,user_id,role) values('00000000-0000-4000-8000-000000003003','00000000-0000-4000-8000-000000003001','commercial');
-- Legacy record: an "other" action without details and an invalid CNPJ saved before the rule existed.
insert into public.hub_leads(workspace_id,id,name,profile) values
 ('00000000-0000-4000-8000-000000003003','00000000-0000-4000-8000-000000003004','Registro antigo · fictício','{"region":"Centro antigo"}');
alter table public.hub_leads disable trigger user;
update public.hub_leads set profile=profile||'{"next_action_id":"other","legal_form":"pj","cnpj":"11.111.111/1111-00"}' where id='00000000-0000-4000-8000-000000003004';
alter table public.hub_leads enable trigger user;
do $$
begin
 if not hub_private.valid_cnpj('11.222.333/0001-81') or not hub_private.valid_cnpj('12.abc.345/01de-35') then raise exception 'CNPJ válido recusado';end if;
 if hub_private.valid_cnpj('11.222.333/0001-82') or hub_private.valid_cnpj('00000000000000') or hub_private.valid_cnpj('12ABC34501DEAB') then raise exception 'CNPJ inválido aceito';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000003001',true);
do $$
declare w uuid:='00000000-0000-4000-8000-000000003003'; old uuid:='00000000-0000-4000-8000-000000003004'; saved jsonb; rev bigint;
begin

 -- Only the name is required: a lead without profile still saves and nothing is classified.
 saved:=public.hub_save_lead(w,null,null,'{"name":"Somente nome · fictício"}');
 if saved->'current'->'profile'?'client_kind' then raise exception 'Perfil inventado';end if;

 saved:=public.hub_save_lead(w,null,null,'{"name":"Clínica fictícia","profile":{"client_kind":"professional","legal_form":"pj","cnpj":"12.abc.345/01de-35","legal_name":"Clínica Fictícia Ltda","professional_registry":"CRP 00/0000","contact_same":"true","site_type":"none","service_area":"Atendimento online"}}');
 if saved->'current'->'profile'->>'cnpj'<>'12ABC34501DE35' then raise exception 'CNPJ não normalizado: %',saved->'current'->'profile'->>'cnpj';end if;

 begin perform public.hub_save_lead(w,null,null,'{"name":"x","profile":{"legal_form":"pj","cnpj":"11.222.333/0001-82"}}');raise exception 'aceitou CNPJ inválido';exception when sqlstate '22023' then null;end;
 begin perform public.hub_save_lead(w,null,null,'{"name":"x","profile":{"client_kind":"robot"}}');raise exception 'aceitou perfil inválido';exception when sqlstate '22023' then null;end;
 begin perform public.hub_save_lead(w,null,null,'{"name":"x","profile":{"legal_form":"mei"}}');raise exception 'aceitou formalização inválida';exception when sqlstate '22023' then null;end;
 begin perform public.hub_save_lead(w,null,null,'{"name":"x","profile":{"next_action_id":"other"}}');raise exception 'aceitou outra ação sem detalhes';exception when sqlstate '22023' then null;end;
 -- A CNPJ kept while the form is not PJ is hidden, not validated, and not erased.
 saved:=public.hub_save_lead(w,null,null,'{"name":"Pessoa física fictícia","profile":{"legal_form":"pf","cnpj":"rascunho"}}');
 if saved->'current'->'profile'->>'cnpj'<>'rascunho' then raise exception 'Valor oculto apagado';end if;

 -- Legacy values that break today's rules do not block an unrelated edit, and stay as they were.
 select revision into rev from public.hub_leads where id=old;
 saved:=public.hub_save_lead(w,old,rev,'{"name":"Registro antigo · fictício","profile":{"needs":"Nova necessidade"}}');
 if saved->>'status'<>'saved' or saved->'current'->'profile'->>'cnpj'<>'11.111.111/1111-00' or saved->'current'->'profile'->>'region'<>'Centro antigo' then raise exception 'Legado alterado: %',saved;end if;
end $$;
rollback;
