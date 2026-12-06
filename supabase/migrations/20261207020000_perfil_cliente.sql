begin;
-- Commercial profile of a lead: kind of client, legal form, CNPJ, registry and service area.
-- Every key is optional: old records stay unclassified and nothing is backfilled.
-- Rules run only on values that changed, so a hidden or legacy value never blocks saving.

-- CNPJ, numeric or the alphanumeric format adopted in 2026: 12 characters [0-9A-Z] and 2 numeric check digits.
-- Each character is worth its ASCII code minus 48 (the same as src/client-profile.ts).
create function hub_private.valid_cnpj(value text) returns boolean language plpgsql immutable set search_path='' as $$
declare v text:=upper(regexp_replace(coalesce(value,''),'[./[:space:]-]','','g'));weights int[]:=array[6,5,4,3,2,9,8,7,6,5,4,3,2];size int;total int;r int;
begin
 if v!~'^[0-9A-Z]{12}[0-9]{2}$' or v~'^(\d)\1{13}$' then return false;end if;
 foreach size in array array[12,13] loop
  total:=0;
  for i in 1..size loop total:=total+(ascii(substr(v,i,1))-48)*weights[i+13-size];end loop;
  r:=total%11;
  if (case when r<2 then 0 else 11-r end)<>substr(v,size+1,1)::int then return false;end if;
 end loop;
 return true;
end $$;

create or replace function pg_temp.swap(definition text,old_text text,new_text text) returns text language plpgsql as $f$
begin
 if strpos(definition,old_text)=0 then raise exception 'Trecho não encontrado: %',left(old_text,120); end if;
 return replace(definition,old_text,new_text);
end $f$;

do $m$
declare d text;
begin
 d:=pg_get_functiondef('public.hub_save_lead(uuid,uuid,bigint,jsonb)'::regprocedure);
 d:=pg_temp.swap(d,$s$'verification_code','verification_criteria','verification_note') then$s$,
  $s$'verification_code','verification_criteria','verification_note','client_kind','legal_form','cnpj','legal_name','professional_registry','contact_same','service_area') then$s$);
 execute d;

 d:=pg_get_functiondef('hub_private.validate_commercial_lead()'::regprocedure);
 d:=pg_temp.swap(d,$s$ code:=new.profile->>'verification_code';$s$,
  $s$ if coalesce(new.profile->>'client_kind','') not in('','company','professional','person','institution') then raise exception 'Perfil comercial inválido' using errcode='22023';end if;
 if coalesce(new.profile->>'legal_form','') not in('','pj','pf') then raise exception 'Formalização inválida' using errcode='22023';end if;
 if coalesce(new.profile->>'contact_same','') not in('','true') then raise exception 'Contato do responsável inválido' using errcode='22023';end if;
 if new.profile->>'legal_form'='pj' and coalesce(new.profile->>'cnpj','')<>'' and (new.profile->>'cnpj' is distinct from previous->>'cnpj' or new.profile->>'legal_form' is distinct from previous->>'legal_form') then
  if not hub_private.valid_cnpj(new.profile->>'cnpj') then raise exception 'CNPJ inválido' using errcode='22023';end if;
  new.profile:=new.profile||jsonb_build_object('cnpj',upper(regexp_replace(new.profile->>'cnpj','[./[:space:]-]','','g')));
 end if;
 if new.profile->>'next_action_id'='other' and new.profile->>'next_action_id' is distinct from previous->>'next_action_id' and nullif(btrim(new.profile->>'next_details'),'') is null then raise exception 'Descreva a próxima ação' using errcode='22023';end if;
 code:=new.profile->>'verification_code';$s$);
 execute d;
end $m$;
commit;
