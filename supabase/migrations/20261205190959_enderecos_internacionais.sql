begin;

alter table hub_private.account_profiles
 add column work_country text not null default 'BR',
 add column work_region text not null default '',
 add column work_postal_code text not null default '';

create function hub_private.validate_address_fields(country text, region_name text, postal text) returns void
language plpgsql immutable set search_path='' as $$
begin
 if country is null or country <> all(string_to_array('BR AR AD AE AF AG AI AL AM AO AQ AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW',' ')) or length(coalesce(region_name,''))>120 then
  raise exception 'Confira o país e a região' using errcode='22023';
 end if;
 if coalesce(postal,'')<>'' and (length(postal)>24
  or country='BR' and postal !~ '^[0-9]{8}$'
  or country='AR' and postal !~ '^([A-Z][0-9]{4}[A-Z]{3}|[0-9]{4})$') then
  raise exception 'Confira o código postal para o país escolhido' using errcode='22023';
 end if;
end $$;
revoke all on function hub_private.validate_address_fields(text,text,text) from public,anon,authenticated;


create or replace function public.hub_save_my_profile(expected_revision bigint,body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();p hub_private.account_profiles;name_value text;phone_value text;avatar text;uf text;country text;region_value text;postal text;
begin
 if not hub_private.account_eligible(u) or not hub_private.password_session() then raise insufficient_privilege;end if;
 if body is null or jsonb_typeof(body)<>'object' or length(body::text)>4000 or exists(select 1 from jsonb_object_keys(body) k where k not in('full_name','phone','work_uf','work_country','work_region','work_postal_code','work_city','work_area','work_address','avatar_path')) then raise exception 'Perfil inválido' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('account-profile:'||u::text,0));
 select * into p from hub_private.account_profiles where user_id=u for update;
 if expected_revision is distinct from coalesce(p.revision,0) then return jsonb_build_object('status','conflict','current',to_jsonb(p)-'user_id');end if;
 country:=coalesce(body->>'work_country',p.work_country,'BR');
 region_value:=btrim(coalesce(body->>'work_region',p.work_region,''));
 postal:=btrim(coalesce(body->>'work_postal_code',p.work_postal_code,''));
 perform hub_private.validate_address_fields(country,region_value,postal);
 name_value:=btrim(regexp_replace(body->>'full_name','\s+',' ','g'));phone_value:=body->>'phone';avatar:=body->>'avatar_path';uf:=case when country='BR' then body->>'work_uf' else '' end;
 if name_value is null or name_value !~ '^\S+\s+\S+' or length(name_value)>120
 or phone_value is null or phone_value !~ '^\+[1-9][0-9]{7,14}$'
 or country<>'BR' and length(region_value)<2
 or country='BR' and (uf is null or uf not in('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'))
 or length(coalesce(btrim(body->>'work_city'),''))<2 or length(coalesce(btrim(body->>'work_area'),''))<2
 or avatar is null or split_part(avatar,'/',1)<>u::text
 or not exists(select 1 from storage.objects where bucket_id='hub-profile-photos' and name=avatar) then raise exception 'Confira nome completo, telefone, local de atuação e foto' using errcode='22023';end if;
 insert into hub_private.account_profiles(user_id,full_name,phone,work_uf,work_city,work_area,work_address,avatar_path,revision,work_country,work_region,work_postal_code)
 values(u,name_value,phone_value,uf,btrim(body->>'work_city'),btrim(body->>'work_area'),coalesce(btrim(body->>'work_address'),''),avatar,coalesce(p.revision,0)+1,country,case when country='BR' then '' else region_value end,postal)
 on conflict(user_id) do update set full_name=excluded.full_name,phone=excluded.phone,work_uf=excluded.work_uf,work_country=excluded.work_country,work_region=excluded.work_region,work_postal_code=excluded.work_postal_code,work_city=excluded.work_city,work_area=excluded.work_area,work_address=excluded.work_address,avatar_path=excluded.avatar_path,revision=excluded.revision,updated_at=clock_timestamp();
 insert into hub_private.account_profile_events(user_id,actor_id,revision,operation) values(u,u,coalesce(p.revision,0)+1,case when p.user_id is null then 'completed' else 'updated' end);
 return jsonb_build_object('status','saved','current',(select to_jsonb(x)-'user_id' from hub_private.account_profiles x where user_id=u));
end$$;

create or replace function hub_private.validate_commercial_lead() returns trigger language plpgsql security definer set search_path='' as $$
declare previous jsonb:=case when tg_op='UPDATE' then old.profile else '{}'::jsonb end;c public.hub_commercial_classifications;key text;k text;person uuid;digits text;code text;checked text[];
begin
 for key,k in select * from(values('segment_id','segment'),('origin_id','origin'),('next_action_id','action'))x(a,b) loop
  if nullif(new.profile->>key,'') is not null then
   select * into c from public.hub_commercial_classifications where workspace_id=new.workspace_id and kind=k and id=new.profile->>key for share;
   if not found or (new.profile->>key is distinct from previous->>key and not c.active) then raise exception 'Classificação indisponível; preserve o legado ou selecione uma opção ativa' using errcode='22023';end if;
   if key='segment_id' then
    if tg_op='UPDATE' and coalesce(previous->>'segment_id','')='' and old.segment<>'' then new.profile:=new.profile||jsonb_build_object('segment_legacy',old.segment);end if;new.segment:=c.label;
   elsif key='origin_id' then
    if coalesce(previous->>'origin_id','')='' and coalesce(previous->>'origin','')<>'' then new.profile:=new.profile||jsonb_build_object('origin_legacy',previous->>'origin');end if;new.profile:=new.profile||jsonb_build_object('origin',c.label);
   end if;
  end if;
 end loop;
 if new.profile->>'origin_id'='other' and nullif(btrim(new.profile->>'origin_other'),'') is null then raise exception 'Especifique a outra origem' using errcode='22023';end if;
 person:=nullif(new.profile->>'owner_id','')::uuid;
 if person is not null and (new.profile->>'owner_id' is distinct from previous->>'owner_id') then
  perform 1 from public.hub_members where workspace_id=new.workspace_id and user_id=person and active for share;
  if not found then raise exception 'Selecione um integrante ativo deste espaço' using errcode='22023';end if;
 end if;
 if person is not null then
  new.profile:=new.profile||jsonb_build_object('owner',coalesce((select p->>'name' from jsonb_array_elements(hub_private.workspace_people(new.workspace_id))p where p->>'id'=person::text),new.profile->>'owner'));
 end if;
 perform hub_private.validate_address_fields(coalesce(nullif(new.profile->>'country',''),'BR'),new.profile->>'address_region',new.profile->>'postal_code');
 if coalesce(new.profile->>'site_type','') not in ('','unknown','physical','none') then raise exception 'Tipo de sede inválido' using errcode='22023';end if;
 if coalesce(nullif(new.profile->>'country',''),'BR')<>'BR' and (coalesce(new.profile->>'uf','')<>'' or coalesce(new.profile->>'municipality_id','')<>'' or new.profile->>'municipality_mode'='ibge') then raise exception 'UF e código IBGE se aplicam a endereços brasileiros' using errcode='22023';end if;
 if nullif(new.profile->>'municipality_id','') is not null and not exists(select 1 from public.hub_municipalities where id=new.profile->>'municipality_id' and uf=new.profile->>'uf' and name=new.city) then raise exception 'Município e UF não correspondem à referência IBGE' using errcode='22023';end if;
 if coalesce(new.profile->>'uf','')<>'' and new.profile->>'uf' not in('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then raise exception 'UF inválida' using errcode='22023';end if;

 if new.profile->>'phone_kind'='br' and coalesce(new.profile->>'whatsapp','')<>'' then
  digits:=regexp_replace(new.profile->>'whatsapp','\D','','g');if length(digits) in(12,13) and left(digits,2)='55' then digits:=substr(digits,3);end if;
  if not(length(digits)=10 and substr(digits,3,1)~'^[2-5]$' or length(digits)=11 and substr(digits,3,1)='9') or left(digits,2) not in('11','12','13','14','15','16','17','18','19','21','22','24','27','28','31','32','33','34','35','37','38','41','42','43','44','45','46','47','48','49','51','53','54','55','61','62','63','64','65','66','67','68','69','71','73','74','75','77','79','81','82','83','84','85','86','87','88','89','91','92','93','94','95','96','97','98','99') then raise exception 'Telefone brasileiro inválido; informe DDD ou mantenha como internacional/legado' using errcode='22023';end if;
  new.profile:=new.profile||jsonb_build_object('phone_normalized','+55'||digits);
 elsif new.profile->>'phone_kind'='international' and coalesce(new.profile->>'whatsapp','')<>'' then
  digits:=regexp_replace(new.profile->>'whatsapp','[[:space:]().-]','','g');if digits!~'^\+[1-9]\d{7,14}$' then raise exception 'Telefone internacional exige + e código do país' using errcode='22023';end if;new.profile:=new.profile||jsonb_build_object('phone_normalized',digits);
 else new.profile:=new.profile-'phone_normalized';end if;
 code:=new.profile->>'verification_code';
 new.profile:=new.profile-'verification_by'-'verification_at';
 if code is distinct from previous->>'verification_code' or new.profile->>'verification_criteria' is distinct from previous->>'verification_criteria' or new.profile->>'verification_note' is distinct from previous->>'verification_note' then
  if coalesce(code,'')<>'' then
   if code not in('unassessed','pending','partial','checked') then raise exception 'Verificação inválida' using errcode='22023';end if;
   checked:=string_to_array(coalesce(new.profile->>'verification_criteria',''),',');
   if exists(select 1 from unnest(checked)x where x not in('identity','location','contact')) or code='partial' and cardinality(checked) not between 1 and 2 or code='checked' and (not checked @> array['identity','location','contact'] or nullif(btrim(new.profile->>'verification_note'),'') is null or new.segment='' or new.city='' or coalesce(nullif(new.profile->>'whatsapp',''),nullif(new.profile->>'website',''),nullif(new.profile->>'instagram',''),nullif(new.profile->>'contactInfo','')) is null) then raise exception 'Confira os critérios e registre a evidência da verificação' using errcode='22023';end if;
   new.profile:=new.profile||jsonb_build_object('verification_by',coalesce(auth.uid()::text,''),'verification_at',clock_timestamp()::text);
  end if;
 else
  if previous?'verification_by' then new.profile:=new.profile||jsonb_build_object('verification_by',previous->>'verification_by','verification_at',previous->>'verification_at');end if;
 end if;return new;end $$;

create or replace function public.hub_save_lead(w uuid,l uuid,expected_revision bigint,body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actual public.hub_leads; patch jsonb; k text;
begin
 if not public.hub_can(w,'commercial',true) then raise exception 'Acesso negado' using errcode='42501'; end if;
 if jsonb_typeof(body) is distinct from 'object' or nullif(btrim(body->>'name'),'') is null or length(body::text)>40000
 or exists(select 1 from jsonb_object_keys(body) x where x not in ('name','segment','city','notes','profile')) then
  raise exception 'Cadastro inválido' using errcode='22023'; end if;
 patch:=coalesce(body->'profile','{}'::jsonb);
 if jsonb_typeof(patch) is distinct from 'object' then raise exception 'Perfil inválido' using errcode='22023'; end if;
 for k in select jsonb_object_keys(patch) loop
  if k not in ('region','address','instagram','website','whatsapp','other','contact','contactInfo','origin','verification','owner','next','due','noDueReason','needs','services','segment_id','origin_id','origin_other','owner_id','next_action_id','next_details','postal_code','uf','country','address_region','site_type','municipality_id','municipality_mode','district','street','number','complement','location_url','phone_kind','phone_normalized','verification_code','verification_criteria','verification_note') then
   raise exception 'Campo inválido' using errcode='22023'; end if;
  if k='services' then
   if jsonb_typeof(patch->k) is distinct from 'array' or exists(select 1 from jsonb_array_elements(patch->k) v where jsonb_typeof(v)<>'string') then
    raise exception 'Serviços inválidos' using errcode='22023'; end if;
  elsif jsonb_typeof(patch->k) is distinct from 'string' then raise exception 'Campo inválido' using errcode='22023'; end if;
 end loop;
 if coalesce(patch->>'due','')<>'' then perform (patch->>'due')::date; end if;
 if l is null then
  if expected_revision is not null then raise exception 'Revisão inválida' using errcode='22023'; end if;
  insert into public.hub_leads(workspace_id,name,segment,city,notes,profile)
  values(w,btrim(body->>'name'),coalesce(body->>'segment',''),coalesce(body->>'city',''),coalesce(body->>'notes',''),patch) returning * into actual;
 else
  select * into actual from public.hub_leads where workspace_id=w and id=l for update;
  if not found then raise exception 'Registro indisponível' using errcode='42501'; end if;
  if expected_revision is null or expected_revision<>actual.revision then return jsonb_build_object('status','conflict','current',to_jsonb(actual)); end if;
  update public.hub_leads set name=btrim(body->>'name'),segment=coalesce(body->>'segment',segment),city=coalesce(body->>'city',city),
   notes=coalesce(body->>'notes',notes),profile=profile||patch where workspace_id=w and id=l returning * into actual;
 end if;
 return jsonb_build_object('status','saved','current',to_jsonb(actual));
end $$;

create or replace function public.hub_save_commercial_triage(p_workspace uuid,p_lead uuid,p_record jsonb,p_scores smallint[],p_completed boolean,p_profile jsonb,p_name text,p_segment text,p_city text,p_qualify boolean,expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_lead public.hub_leads;current_triage public.hub_triages;
begin
 if not public.hub_can(p_workspace,'commercial',true) then raise exception 'Acesso negado' using errcode='42501';end if;
 if jsonb_typeof(p_record) is distinct from 'object' or jsonb_typeof(p_profile) is distinct from 'object' or length(p_record::text)>40000 or nullif(btrim(p_name),'') is null or length(p_name)>300 or exists(select 1 from jsonb_each(p_profile)e where e.key not in('region','address','instagram','website','whatsapp','other','services','owner','next','due','contact','contactInfo','origin','verification','noDueReason','needs','segment_id','origin_id','origin_other','owner_id','next_action_id','next_details','postal_code','uf','country','address_region','site_type','municipality_id','municipality_mode','district','street','number','complement','location_url','phone_kind','phone_normalized','verification_code','verification_criteria','verification_note') or e.key<>'services' and jsonb_typeof(e.value)<>'string' or e.key='services' and jsonb_typeof(e.value)<>'array') then raise exception 'Dados de triagem inválidos' using errcode='22023';end if;
 select * into current_lead from public.hub_leads where workspace_id=p_workspace and id=p_lead for update;
 if not found then raise exception 'Registro indisponível' using errcode='42501';end if;
 if expected_revision is distinct from current_lead.revision then
  select * into current_triage from public.hub_triages where workspace_id=p_workspace and lead_id=p_lead;
  return jsonb_build_object('status','conflict','current',to_jsonb(current_lead),'triage',to_jsonb(current_triage));end if;
 perform public.hub_save_triage(p_workspace,p_lead,p_record,p_scores,p_completed,p_profile,p_name,p_segment,p_city,p_qualify);
 perform hub_private.sync_commercial_followup(p_workspace,p_lead);
 select * into current_lead from public.hub_leads where workspace_id=p_workspace and id=p_lead;
 select * into current_triage from public.hub_triages where workspace_id=p_workspace and lead_id=p_lead;
 return jsonb_build_object('status','saved','current',to_jsonb(current_lead),'triage',to_jsonb(current_triage));
end $$;

create or replace function public.hub_import_lead(w uuid,operation_id uuid,body jsonb,initial_stage text,decision text default 'preview',target uuid default null,expected_revision bigint default null,acknowledged uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare matches jsonb; ids uuid[]; errors text[]:='{}'; k text; receipt hub_private.command_receipts; payload jsonb; answer jsonb;
begin
 if not public.hub_can(w,'commercial',true) then raise exception 'Acesso negado' using errcode='42501';end if;
 if operation_id is null or jsonb_typeof(body) is distinct from 'object' or length(body::text)>40000 then raise exception 'Linha inválida' using errcode='22023';end if;
 if initial_stage not in ('Identificado','Em pesquisa') or initial_stage is null then errors:=array_append(errors,'Escolha Identificado ou Em pesquisa; demais etapas exigem o fluxo comercial.');end if;
 if nullif(btrim(body->>'name'),'') is null then errors:=array_append(errors,'Nome obrigatório: mapeie uma coluna com o nome do estabelecimento.');end if;
 if length(body->>'name')>300 then errors:=array_append(errors,'Nome deve ter até 300 caracteres.');end if;
 if exists(select 1 from jsonb_object_keys(body) f where f not in ('name','segment','city','notes','profile')) then errors:=array_append(errors,'A linha contém campos que não podem ser importados.');end if;
 if body ? 'profile' and jsonb_typeof(body->'profile') is distinct from 'object' then errors:=array_append(errors,'Perfil inválido.');
 else
  for k in select jsonb_object_keys(coalesce(body->'profile','{}')) loop
   if k not in ('region','address','whatsapp','instagram','website','other','contact','contactInfo','origin','owner','needs','segment_id','origin_id','origin_other','owner_id','country','address_region','site_type','municipality_id','uf','postal_code','district','street','number','complement','phone_kind') or jsonb_typeof(body->'profile'->k) is distinct from 'string' then errors:=array_append(errors,'Coluna não importável: use somente os campos do modelo.');end if;
  end loop;
  if nullif(body->'profile'->>'country','') is not null then
   begin
    perform hub_private.validate_address_fields(body->'profile'->>'country',body->'profile'->>'address_region',body->'profile'->>'postal_code');
    if body->'profile'->>'country'<>'BR' and (coalesce(body->'profile'->>'uf','')<>'' or coalesce(body->'profile'->>'municipality_id','')<>'') then
     errors:=array_append(errors,'UF e código IBGE se aplicam a endereços brasileiros.');
    end if;
   exception when invalid_parameter_value then errors:=array_append(errors,sqlerrm);end;
  end if;
  if coalesce(body->'profile'->>'site_type','') not in ('','unknown','physical','none') then errors:=array_append(errors,'Tipo de sede: use physical, none ou unknown.');end if;
  if coalesce(body->'profile'->>'phone_kind','') not in('international','legacy') and coalesce(body->'profile'->>'whatsapp','')<>'' and length(regexp_replace(body->'profile'->>'whatsapp','\D','','g')) not in (10,11,12,13) then errors:=array_append(errors,'WhatsApp: informe DDD e número, com código 55 opcional.');end if;
  if coalesce(body->'profile'->>'website','')<>'' and (body->'profile'->>'website' !~* '^https?://[^ /]+\.[^ /]+' or body->'profile'->>'website' ~ '^https?://[^/]*@') then errors:=array_append(errors,'Site: informe URL HTTP/HTTPS completa, sem usuário ou senha no endereço.');end if;
 end if;
 for k in select unnest(array['segment_id','origin_id']) loop
  if coalesce(body->'profile'->>k,'')<>'' and not exists(select 1 from public.hub_commercial_classifications where workspace_id=w and kind=case k when 'segment_id' then 'segment' else 'origin' end and id=body->'profile'->>k and active) then errors:=array_append(errors,'Identificador de classificação indisponível: selecione opção ativa no espaço ou preserve texto legado.');end if;
 end loop;
 if coalesce(body->'profile'->>'owner_id','')<>'' and not exists(select 1 from public.hub_members where workspace_id=w and user_id::text=body->'profile'->>'owner_id' and active) then errors:=array_append(errors,'Responsável deve ser um identificador de integrante ativo deste espaço.');end if;
 if coalesce(body->'profile'->>'municipality_id','')<>'' and not exists(select 1 from public.hub_municipalities where id=body->'profile'->>'municipality_id' and uf=body->'profile'->>'uf' and name=body->>'city') then errors:=array_append(errors,'Confira município, código IBGE e UF.');end if;
 if body->'profile'->>'origin_id'='other' and nullif(btrim(body->'profile'->>'origin_other'),'') is null then errors:=array_append(errors,'Especifique a outra origem.');end if;
 if cardinality(errors)>0 then return jsonb_build_object('status','invalid','errors',errors,'matches','[]'::jsonb);end if;
 payload:=jsonb_build_object('body',body,'stage',initial_stage,'decision',decision,'target',target,'revision',expected_revision,'acknowledged',acknowledged);
 -- Serializes duplicate detection against other imports in the same workspace.
 perform pg_advisory_xact_lock(hashtextextended(w::text||'csv-import',0));
 select * into receipt from hub_private.command_receipts r where r.workspace_id=w and r.operation_id=hub_import_lead.operation_id;
 if found and decision='preview' then
  if receipt.actor_id<>auth.uid() or receipt.kind<>'import' or receipt.payload->'body'<>body or receipt.payload->>'stage'<>initial_stage then raise exception 'Identificador já usado em outra operação' using errcode='22023';end if;
  return receipt.result;
 elsif found then
  if receipt.actor_id<>auth.uid() or receipt.kind<>'import' or receipt.payload<>payload then raise exception 'Operação já concluída com outra seleção' using errcode='22023';end if;
  return receipt.result;
 end if;
 select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb),coalesce(array_agg(m.id),'{}'::uuid[]) into matches,ids from hub_private.import_matches(w,body) m;
 if decision='preview' then return jsonb_build_object('status',case when cardinality(ids)>0 then 'review' else 'ready' end,'matches',matches,'errors',errors);end if;
 if decision='skip' then answer:=jsonb_build_object('status','skipped');
 elsif decision='create' then
  if not ids<@coalesce(acknowledged,'{}') then return jsonb_build_object('status','review','matches',matches,'errors','[]'::jsonb);end if;
  answer:=public.hub_save_lead(w,null,null,body);
  if initial_stage='Em pesquisa' then update public.hub_leads set stage=initial_stage where workspace_id=w and id=(answer->'current'->>'id')::uuid;end if;
  answer:=jsonb_build_object('status','created','lead_id',answer->'current'->>'id');
 elsif decision='update' then
  if target is null or not target=any(ids) then return jsonb_build_object('status','review','matches',matches,'errors','[]'::jsonb);end if;
  answer:=public.hub_save_lead(w,target,expected_revision,body);
  if answer->>'status'='conflict' then return answer;end if;
  answer:=jsonb_build_object('status','updated','lead_id',target);
 else raise exception 'Escolha criar, atualizar ou ignorar' using errcode='22023';end if;
 insert into hub_private.command_receipts values(w,operation_id,auth.uid(),'import',payload,answer);
 return answer;
end $$;

create or replace function hub_private.crm_filter(w uuid,q text,s text,o text,p text)
returns setof public.hub_leads language sql stable set search_path='' as $$
 select l.* from public.hub_leads l left join public.hub_triages t on t.workspace_id=l.workspace_id and t.lead_id=l.id
 where l.workspace_id=w
 and (coalesce(q,'')='' or strpos(hub_private.crm_normalize(concat_ws(' ',l.name,l.segment,l.city,l.profile->>'region',l.profile->>'whatsapp',l.profile->>'instagram',l.profile->>'contact',l.profile->>'postal_code',l.profile->>'address_region',l.profile->>'country',(case coalesce(nullif(l.profile->>'country',''),'BR') when 'BR' then 'Brasil' when 'AR' then 'Argentina' end),l.profile->>'street',l.profile->>'origin',l.profile->>'origin_id',(select c.label from public.hub_commercial_classifications c where c.workspace_id=l.workspace_id and c.kind='segment' and c.id=l.profile->>'segment_id'))),hub_private.crm_normalize(btrim(q)))>0)
 and (coalesce(s,'')='' or l.stage=s) and (coalesce(o,'')='' or l.profile->>'owner'=o or 'id:'||(l.profile->>'owner_id')=o)
 and (coalesce(p,'')='' or p=case when t.completed and t.scores[1] between 0 and 3 and t.scores[2] between 0 and 3 and t.scores[3] between 0 and 2 and t.scores[4] between 0 and 2 and t.scores[5] between 0 and 2 and t.scores[6] between 0 and 2 and t.scores[7] between 0 and 1 and cardinality(t.scores)=7 and array_position(t.scores,null) is null
 then case when (select sum(v) from unnest(t.scores) v)>=11 then 'A' when (select sum(v) from unnest(t.scores) v)>=7 then 'B' else 'C' end else 'Sem classificação' end)
$$;

create or replace function public.hub_crm_export(w uuid,q text default '',s text default '',o text default '',p text default '',sort_by text default 'Recentes')
returns text language plpgsql stable security definer set search_path='' as $$
declare content text;
begin
 if not public.hub_can(w,'commercial') then raise exception 'Acesso negado' using errcode='42501'; end if;
 if sort_by not in ('Recentes','Nome','Prazo') or length(coalesce(q,''))>300 then raise exception 'Recorte inválido' using errcode='22023'; end if;
 select string_agg(hub_private.csv_cell(name)||';'||hub_private.csv_cell(segment)||';'||hub_private.csv_cell(city)||';'||hub_private.csv_cell(stage)||';'||hub_private.csv_cell(profile->>'owner')||';'||hub_private.csv_cell(profile->>'next')||';'||hub_private.csv_cell(profile->>'due')||';'||hub_private.csv_cell(profile->>'segment_id')||';'||hub_private.csv_cell(profile->>'origin_id')||';'||hub_private.csv_cell(profile->>'owner_id')||';'||hub_private.csv_cell(profile->>'municipality_id')||';'||hub_private.csv_cell(profile->>'uf')||';'||hub_private.csv_cell(profile->>'postal_code')||';'||hub_private.csv_cell(profile->>'origin_other')||';'||hub_private.csv_cell(profile->>'commercial_outcome')||';'||hub_private.csv_cell(profile->>'commercial_reason')||';'||hub_private.csv_cell(profile->>'resume_on')||';'||hub_private.csv_cell(profile->>'country')||';'||hub_private.csv_cell(profile->>'address_region')||';'||hub_private.csv_cell(profile->>'site_type')||';'||hub_private.csv_cell(profile->>'street')||';'||hub_private.csv_cell(profile->>'number')||';'||hub_private.csv_cell(profile->>'district')||';'||hub_private.csv_cell(profile->>'complement'),E'\r\n' order by case when sort_by='Nome' then name end collate "C",case when sort_by='Prazo' then nullif(profile->>'due','') end nulls last,case when sort_by='Recentes' then created_at end desc,id) into content
 from hub_private.crm_filter(w,q,s,o,p);
 return '"Nome da empresa";"Segmento";"Cidade";"Etapa";"Responsável";"Próxima ação";"Prazo";"segment_id";"origin_id";"owner_id";"municipality_id";"UF";"CEP";"Outra origem";"Resultado comercial";"Motivo comercial";"Retomada";"País (ISO)";"Estado ou província";"Tipo de sede";"Logradouro";"Número";"Bairro";"Complemento"'||E'\r\n'||coalesce(content,'');
end $$;

create or replace function hub_private.regularization_issues(l public.hub_leads,missing boolean default false) returns jsonb
language plpgsql immutable set search_path='' as $$
declare issues jsonb:='[]';p jsonb:=l.profile;k text;v text;
begin
 for k,v in select * from(values('segment',l.segment),('origin',p->>'origin'),('owner',p->>'owner'))x(k,v) loop
  if coalesce(p->>(case k when 'segment' then 'segment_id' when 'origin' then 'origin_id' else 'owner_id' end),'')='' and nullif(btrim(v),'') is not null then
   issues:=issues||jsonb_build_object('field',k,'state','legacy','old_value',v);
  elsif missing and coalesce(v,'')='' then issues:=issues||jsonb_build_object('field',k,'state','optional','old_value','');end if;
 end loop;
 if coalesce(nullif(p->>'country',''),'BR')='BR' and coalesce(p->>'site_type','')<>'none' and coalesce(l.city,'')<>'' and coalesce(p->>'municipality_id','')='' and not p?'location_checked_at' then issues:=issues||jsonb_build_object('field','location','state','legacy','old_value',concat_ws(' · ',nullif(p->>'address',''),l.city));
 elsif missing and l.city='' then issues:=issues||jsonb_build_object('field','location','state','optional','old_value',coalesce(p->>'address',''));end if;
 if coalesce(p->>'whatsapp','')<>'' and coalesce(p->>'phone_kind','legacy')='legacy' and not p?'contact_checked_at' then issues:=issues||jsonb_build_object('field','contact','state','legacy','old_value',p->>'whatsapp');
 elsif coalesce(p->>'website','')~'(^[[:space:]]|[[:space:]]|^(javascript|data|file):)' then issues:=issues||jsonb_build_object('field','contact','state','invalid','old_value',p->>'website');
 elsif missing and coalesce(nullif(p->>'whatsapp',''),nullif(p->>'website',''),nullif(p->>'instagram',''),'')='' then issues:=issues||jsonb_build_object('field','contact','state','optional','old_value','');end if;
 return issues;
end $$;

create or replace function hub_private.regularization_legacy() returns trigger language plpgsql security definer set search_path='' as $$
declare k text;previous jsonb:=case when tg_op='UPDATE' then old.profile else '{}'::jsonb end;
begin
 foreach k in array array['owner_legacy','whatsapp_legacy'] loop
  new.profile:=new.profile-k;if previous?k then new.profile:=new.profile||jsonb_build_object(k,previous->k);end if;
 end loop;
 if tg_op='UPDATE' then
  if coalesce(previous->>'owner_id','')='' and coalesce(new.profile->>'owner_id','')<>'' and coalesce(previous->>'owner','')<>'' and not previous?'owner_legacy' then new.profile:=new.profile||jsonb_build_object('owner_legacy',previous->>'owner');end if;
  if coalesce(previous->>'phone_kind','legacy')='legacy' and new.profile->>'phone_kind' in('br','international') and coalesce(previous->>'whatsapp','')<>'' and not previous?'whatsapp_legacy' then new.profile:=new.profile||jsonb_build_object('whatsapp_legacy',previous->>'whatsapp');end if;
  if new.city is distinct from old.city or new.profile->>'country' is distinct from previous->>'country' or new.profile->>'address_region' is distinct from previous->>'address_region' or new.profile->>'site_type' is distinct from previous->>'site_type' or new.profile->>'postal_code' is distinct from previous->>'postal_code' or new.profile->>'municipality_id' is distinct from previous->>'municipality_id' or new.profile->>'street' is distinct from previous->>'street' or new.profile->>'number' is distinct from previous->>'number' or new.profile->>'district' is distinct from previous->>'district' or new.profile->>'complement' is distinct from previous->>'complement' or new.profile->>'uf' is distinct from previous->>'uf' or new.profile->>'address' is distinct from previous->>'address' then new.profile:=new.profile-'location_checked_at'-'location_checked_by';end if;
  if new.profile->>'whatsapp' is distinct from previous->>'whatsapp' or new.profile->>'website' is distinct from previous->>'website' then new.profile:=new.profile-'contact_checked_at'-'contact_checked_by';end if;
 end if;return new;
end $$;

notify pgrst,'reload schema';
commit;
