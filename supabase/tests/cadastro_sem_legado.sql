begin;
insert into auth.users(id,raw_user_meta_data) values('00000000-0000-4000-8000-000000004001','{"name":"Pessoa Teste Fictícia"}');
insert into public.hub_workspaces(id,name) values('00000000-0000-4000-8000-000000004003','Legado fictício');
insert into public.hub_members(workspace_id,user_id,role) values('00000000-0000-4000-8000-000000004003','00000000-0000-4000-8000-000000004001','commercial');
do $$
declare w uuid:='00000000-0000-4000-8000-000000004003';r public.hub_leads;
begin
 -- References matched by label, case and spacing ignored.
 insert into public.hub_leads(workspace_id,name,segment,profile) values(w,'A','  restaurantes ','{"origin":"site da decifaz","owner":"pessoa teste fictícia"}') returning * into r;
 if r.profile->>'segment_id'<>'restaurant' or r.segment<>'Restaurantes' or r.profile->>'origin_id'<>'website' or r.profile->>'owner_id'<>'00000000-0000-4000-8000-000000004001' then raise exception 'Referências não convertidas: %',r;end if;

 -- Without a match: origin becomes "other" with the text; segment and owner go to the notes.
 insert into public.hub_leads(workspace_id,name,segment,notes,profile) values(w,'B','Inexistente','Nota original','{"origin":"Instagram","owner":"Desconhecido"}') returning * into r;
 if r.profile->>'origin_id'<>'other' or r.profile->>'origin_other'<>'Instagram' or r.segment<>'' or r.profile?'owner' or r.notes<>E'Nota original\n\nDados do cadastro antigo: Segmento: Inexistente; Responsável: Desconhecido.' then raise exception 'Sem correspondência: %',r;end if;

 -- Location text: region to district, map link to location link, address to street.
 insert into public.hub_leads(workspace_id,name,profile) values(w,'C','{"region":"Centro","address":"https://maps.example.invalid/x"}') returning * into r;
 if r.profile->>'district'<>'Centro' or r.profile->>'location_url'<>'https://maps.example.invalid/x' or r.profile?|array['region','address'] then raise exception 'Localização: %',r.profile;end if;
 insert into public.hub_leads(workspace_id,name,profile) values(w,'D','{"region":"Zona Sul","district":"Centro","address":"Rua Fictícia, 10"}') returning * into r;
 if r.profile->>'street'<>'Rua Fictícia, 10' or r.profile->>'district'<>'Centro' or r.notes<>'Dados do cadastro antigo: Região: Zona Sul.' then raise exception 'Endereço: %',r;end if;

 -- Old verification.
 insert into public.hub_leads(workspace_id,name,profile) values(w,'E','{"verification":"Verificado"}') returning * into r;
 if r.profile->>'verification_code'<>'pending' or r.profile->>'verification_note' not like '%Verificado%' or r.profile?'verification' then raise exception 'Verificação: %',r.profile;end if;
 insert into public.hub_leads(workspace_id,name,profile) values(w,'F','{"verification":"Não verificado"}') returning * into r;
 if r.profile->>'verification_code'<>'unassessed' then raise exception 'Não verificado: %',r.profile;end if;

 -- Classifying a record no longer leaves *_legacy copies, and old copies are dropped.
 update public.hub_leads set profile=profile||'{"segment_id":"food","origin_id":"social","origin_legacy":"x","owner_legacy":"y"}' where workspace_id=w and name='E' returning * into r;
 if r.profile?|array['segment_legacy','origin_legacy','owner_legacy','whatsapp_legacy'] then raise exception 'Cópia legada: %',r.profile;end if;
end $$;

-- The app's save path converts too, so a client sending old keys cannot bring them back.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000004001',true);
do $$
declare saved jsonb;
begin
 saved:=public.hub_save_lead('00000000-0000-4000-8000-000000004003',null,null,'{"name":"G","profile":{"region":"Bairro Fictício","verification":"Ok"}}');
 if saved->'current'->'profile'->>'district'<>'Bairro Fictício' or saved->'current'->'profile'->>'verification_code'<>'pending' or saved->'current'->'profile'?|array['region','verification'] then raise exception 'Gravação pelo app: %',saved;end if;
end $$;
rollback;
