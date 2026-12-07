begin;
-- Ends the legacy fields of the lead record (free-text region, address, verification, segment, origin
-- and owner without a reference, and the *_legacy copies). Nothing is lost:
-- - a text that matches a reference becomes that reference;
-- - an origin without a match becomes "Outros — especificar" with the text as the specification;
-- - a map link moves to the location link, an address to the street, a region to the district;
-- - the old verification becomes "Pendente" with the old text as its note ("Não verificado" becomes "Não avaliado");
-- - whatever is left goes to the notes, under "Dados do cadastro antigo".
-- A trigger applies the same rules on every write, so imports and old clients cannot bring legacy fields back.
-- The previous values stay in hub_lead_audit.

create or replace function pg_temp.swap(definition text,old_text text,new_text text) returns text language plpgsql as $f$
begin
 if strpos(definition,old_text)=0 then raise exception 'Trecho não encontrado: %',left(old_text,120); end if;
 return replace(definition,old_text,new_text);
end $f$;

create function hub_private.absorb_lead_legacy() returns trigger language plpgsql security definer set search_path='' as $$
declare p jsonb:=coalesce(new.profile,'{}'::jsonb)-'segment_legacy'-'origin_legacy'-'owner_legacy'-'whatsapp_legacy';kept text[]:='{}';v text;match text;
begin
 -- Segment text without a reference.
 v:=btrim(coalesce(new.segment,''));
 if v<>'' and coalesce(p->>'segment_id','')='' then
  select id into match from public.hub_commercial_classifications where workspace_id=new.workspace_id and kind='segment' and active and lower(btrim(label))=lower(v) order by parent_id nulls first limit 1;
  if match is not null then p:=p||jsonb_build_object('segment_id',match);else kept:=kept||('Segmento: '||v);new.segment:='';end if;
 end if;
 -- Origin text without a reference.
 v:=btrim(coalesce(p->>'origin',''));match:=null;
 if v<>'' and coalesce(p->>'origin_id','')='' then
  select id into match from public.hub_commercial_classifications where workspace_id=new.workspace_id and kind='origin' and active and lower(btrim(label))=lower(v) limit 1;
  if match is not null then p:=p||jsonb_build_object('origin_id',match);
  elsif exists(select 1 from public.hub_commercial_classifications where workspace_id=new.workspace_id and kind='origin' and id='other' and active) then p:=p||jsonb_build_object('origin_id','other','origin_other',v);
  else kept:=kept||('Origem: '||v);p:=p-'origin';end if;
 end if;
 -- Owner name without an account.
 v:=btrim(coalesce(p->>'owner',''));match:=null;
 if v<>'' and coalesce(p->>'owner_id','')='' then
  select x->>'id' into match from jsonb_array_elements(hub_private.workspace_people(new.workspace_id))x where lower(btrim(x->>'name'))=lower(v) and coalesce((x->>'active')::boolean,true) limit 1;
  if match is not null then p:=p||jsonb_build_object('owner_id',match);else kept:=kept||('Responsável: '||v);p:=p-'owner';end if;
 end if;
 -- Region and address text.
 v:=btrim(coalesce(p->>'region',''));
 if v<>'' then if coalesce(btrim(p->>'district'),'')='' then p:=p||jsonb_build_object('district',v);elsif lower(v)<>lower(btrim(p->>'district')) then kept:=kept||('Região: '||v);end if;end if;
 v:=btrim(coalesce(p->>'address',''));
 if v<>'' then
  if v~*'^https?://' and coalesce(btrim(p->>'location_url'),'')='' then p:=p||jsonb_build_object('location_url',v);
  elsif v!~*'^https?://' and coalesce(btrim(p->>'street'),'')='' then p:=p||jsonb_build_object('street',v);
  elsif lower(v)<>lower(coalesce(btrim(p->>'street'),'')) and lower(v)<>lower(coalesce(btrim(p->>'location_url'),'')) then kept:=kept||('Endereço: '||v);end if;
 end if;
 p:=p-'region'-'address';
 -- Old verification text.
 v:=btrim(coalesce(p->>'verification',''));
 if v<>'' and coalesce(p->>'verification_code','')='' then
  if lower(v) in('não verificado','nao verificado','não avaliado','nao avaliado') then p:=p||jsonb_build_object('verification_code','unassessed');
  else p:=p||jsonb_build_object('verification_code','pending','verification_note',coalesce(nullif(btrim(p->>'verification_note'),''),'Verificação no sistema antigo: '||v||'. Sem evidência registrada.'));end if;
 end if;
 p:=p-'verification';
 if cardinality(kept)>0 then new.notes:=concat_ws(E'\n\n',nullif(btrim(new.notes),''),'Dados do cadastro antigo: '||array_to_string(kept,'; ')||'.');end if;
 new.profile:=p;return new;
end $$;
revoke all on function hub_private.absorb_lead_legacy() from public,anon,authenticated;
-- Runs after aaa_opportunity_context and before hub_commercial_lead_validate (triggers fire in name order).
create trigger aab_lead_legacy_absorb before insert or update on public.hub_leads for each row execute function hub_private.absorb_lead_legacy();

-- Stop making *_legacy copies: hub_lead_audit already keeps every previous value.
do $m$
declare d text;
begin
 d:=pg_get_functiondef('hub_private.validate_commercial_lead()'::regprocedure);
 d:=pg_temp.swap(d,$s$if tg_op='UPDATE' and coalesce(previous->>'segment_id','')='' and old.segment<>'' then new.profile:=new.profile||jsonb_build_object('segment_legacy',old.segment);end if;$s$,'');
 d:=pg_temp.swap(d,$s$if coalesce(previous->>'origin_id','')='' and coalesce(previous->>'origin','')<>'' then new.profile:=new.profile||jsonb_build_object('origin_legacy',previous->>'origin');end if;$s$,'');
 execute d;
end $m$;
-- Same function without the owner/whatsapp copies: it only clears review stamps when location or contact change.
create or replace function hub_private.regularization_legacy() returns trigger language plpgsql security definer set search_path='' as $$
declare previous jsonb:=case when tg_op='UPDATE' then old.profile else '{}'::jsonb end;
begin
 if tg_op='UPDATE' then
  if new.city is distinct from old.city or new.profile->>'country' is distinct from previous->>'country' or new.profile->>'address_region' is distinct from previous->>'address_region' or new.profile->>'site_type' is distinct from previous->>'site_type' or new.profile->>'postal_code' is distinct from previous->>'postal_code' or new.profile->>'municipality_id' is distinct from previous->>'municipality_id' or new.profile->>'street' is distinct from previous->>'street' or new.profile->>'number' is distinct from previous->>'number' or new.profile->>'district' is distinct from previous->>'district' or new.profile->>'complement' is distinct from previous->>'complement' or new.profile->>'uf' is distinct from previous->>'uf' or new.profile->>'location_url' is distinct from previous->>'location_url' then new.profile:=new.profile-'location_checked_at'-'location_checked_by';end if;
  if new.profile->>'whatsapp' is distinct from previous->>'whatsapp' or new.profile->>'website' is distinct from previous->>'website' then new.profile:=new.profile-'contact_checked_at'-'contact_checked_by';end if;
 end if;return new;
end $$;

-- Records whose conversion needs a human decision get it before this migration, outside version control.

-- Next-action text that matches an action exactly becomes that action. Other next-action texts are the
-- current free description written by meetings and follow-ups, not legacy, and stay.
update public.hub_leads l set profile=l.profile||jsonb_build_object('next_action_id',c.id)
from public.hub_commercial_classifications c
where c.workspace_id=l.workspace_id and c.kind='action' and c.active and c.id<>'other' and coalesce(l.profile->>'next_action_id','')=''
 and lower(btrim(l.profile->>'next'))=lower(btrim(c.label));

-- Every other record with a legacy field goes through the trigger once.
update public.hub_leads set profile=profile
where profile ?| array['region','address','verification','segment_legacy','origin_legacy','owner_legacy','whatsapp_legacy']
 or btrim(segment)<>'' and coalesce(profile->>'segment_id','')=''
 or coalesce(btrim(profile->>'origin'),'')<>'' and coalesce(profile->>'origin_id','')=''
 or coalesce(btrim(profile->>'owner'),'')<>'' and coalesce(profile->>'owner_id','')='';
commit;
