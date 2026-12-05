begin;

-- Expansion only. Activate after the compatible frontend, email and Edge rollout.
create table hub_private.account_settings(singleton boolean primary key default true check(singleton),enforced boolean not null default false);
insert into hub_private.account_settings values(true,false);
revoke all on hub_private.account_settings from public,anon,authenticated;

create table hub_private.account_profiles(
 user_id uuid primary key references auth.users(id) on delete cascade,
 full_name text not null,phone text not null,work_uf text not null,work_city text not null,work_area text not null,
 work_address text not null default '',avatar_path text not null,
 revision bigint not null default 1,completed_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 check(length(full_name)<=120 and length(phone)<=24 and length(work_city)<=120 and length(work_area)<=300 and length(work_address)<=500)
);
create table hub_private.account_profile_events(
 id bigint generated always as identity primary key,user_id uuid not null,actor_id uuid not null,revision bigint not null,
 recorded_at timestamptz not null default clock_timestamp(),operation text not null check(operation in('completed','updated'))
);
revoke all on hub_private.account_profiles,hub_private.account_profile_events from public,anon,authenticated;

create function hub_private.password_session() returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='password');
$$;
create function hub_private.account_ready(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from hub_private.account_profiles p join auth.users a on a.id=p.user_id
 where p.user_id=u and a.email_confirmed_at is not null and coalesce(a.encrypted_password,'')<>'');
$$;
create function hub_private.account_eligible(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users a where a.id=u and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until<now()) and (
 exists(select 1 from public.hub_members m where m.user_id=u and m.active)
 or exists(select 1 from public.hub_invites i join public.hub_members m on m.workspace_id=i.workspace_id and m.user_id=i.created_by
 where i.recipient_email=lower(btrim(a.email)) and i.status='pending' and i.expires_at>now() and m.active and 'admin'=any(array[m.role]||m.extra_roles)
 and not exists(select 1 from public.hub_members x where x.workspace_id=i.workspace_id and x.user_id=u and not x.active))));
$$;
revoke all on function hub_private.password_session(),hub_private.account_ready(uuid),hub_private.account_eligible(uuid) from public,anon,authenticated;

create function public.hub_account_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a auth.users;p hub_private.account_profiles;
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 select * into a from auth.users where id=auth.uid();
 select * into p from hub_private.account_profiles where user_id=auth.uid();
 return jsonb_build_object('enforced',(select enforced from hub_private.account_settings),'eligible',hub_private.account_eligible(a.id),
 'password_ready',coalesce(a.encrypted_password,'')<>'','password_session',hub_private.password_session(),
 'profile',case when p.user_id is not null then to_jsonb(p)-'user_id' else null end);
end$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('hub-profile-photos','hub-profile-photos',false,5242880,array['image/jpeg','image/png','image/webp']);
create function public.hub_profile_photo_access(path text,writing boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and path~'^[0-9a-f-]{36}/[0-9a-f-]{36}[.](jpg|png|webp)$' and (
 (split_part(path,'/',1)=auth.uid()::text and hub_private.account_eligible(auth.uid()) and hub_private.password_session())
 or (not writing and exists(select 1 from public.hub_members m join hub_private.account_profiles p on p.user_id=m.user_id
 where m.active and p.avatar_path=path and public.hub_can(m.workspace_id,'admin'))));
$$;
revoke all on function public.hub_profile_photo_access(text,boolean) from public,anon;
grant execute on function public.hub_profile_photo_access(text,boolean) to authenticated;
create policy profile_photo_insert on storage.objects for insert to authenticated with check(
 bucket_id='hub-profile-photos' and public.hub_profile_photo_access(name,true));
create policy profile_photo_read on storage.objects for select to authenticated using(
 bucket_id='hub-profile-photos' and public.hub_profile_photo_access(name,false));
-- No direct update/delete; profile changes use a new private object, preserving prior revisions.

create function public.hub_save_my_profile(expected_revision bigint,body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();p hub_private.account_profiles;name_value text;phone_value text;avatar text;uf text;
begin
 if not hub_private.account_eligible(u) or not hub_private.password_session() then raise insufficient_privilege;end if;
 if body is null or jsonb_typeof(body)<>'object' or length(body::text)>4000 or exists(select 1 from jsonb_object_keys(body) k where k not in('full_name','phone','work_uf','work_city','work_area','work_address','avatar_path')) then raise exception 'Perfil inválido' using errcode='22023';end if;
 name_value:=btrim(regexp_replace(body->>'full_name','\s+',' ','g'));phone_value:=body->>'phone';avatar:=body->>'avatar_path';uf:=body->>'work_uf';
 if name_value is null or name_value !~ '^\S+\s+\S+' or length(name_value)>120
 or phone_value is null or phone_value !~ '^\+[1-9][0-9]{7,14}$'
 or uf is null or uf not in('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')
 or length(coalesce(btrim(body->>'work_city'),''))<2 or length(coalesce(btrim(body->>'work_area'),''))<2
 or avatar is null or split_part(avatar,'/',1)<>u::text
 or not exists(select 1 from storage.objects where bucket_id='hub-profile-photos' and name=avatar) then raise exception 'Confira nome completo, telefone, local de atuação e foto' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('account-profile:'||u::text,0));
 select * into p from hub_private.account_profiles where user_id=u for update;
 if expected_revision is distinct from coalesce(p.revision,0) then return jsonb_build_object('status','conflict','current',to_jsonb(p)-'user_id');end if;
 insert into hub_private.account_profiles(user_id,full_name,phone,work_uf,work_city,work_area,work_address,avatar_path,revision)
 values(u,name_value,phone_value,uf,btrim(body->>'work_city'),btrim(body->>'work_area'),coalesce(btrim(body->>'work_address'),''),avatar,coalesce(p.revision,0)+1)
 on conflict(user_id) do update set full_name=excluded.full_name,phone=excluded.phone,work_uf=excluded.work_uf,work_city=excluded.work_city,work_area=excluded.work_area,work_address=excluded.work_address,avatar_path=excluded.avatar_path,revision=excluded.revision,updated_at=clock_timestamp();
 insert into hub_private.account_profile_events(user_id,actor_id,revision,operation) values(u,u,coalesce(p.revision,0)+1,case when p.user_id is null then 'completed' else 'updated' end);
 return jsonb_build_object('status','saved','current',(select to_jsonb(x)-'user_id' from hub_private.account_profiles x where user_id=u));
end$$;

create function public.hub_team_profiles(w uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.hub_can(w,'admin') then raise insufficient_privilege;end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'active',m.active,'profile',to_jsonb(p)-'user_id') order by p.full_name,m.user_id),'[]') from public.hub_members m left join hub_private.account_profiles p on p.user_id=m.user_id where m.workspace_id=w);
end$$;
revoke all on function public.hub_account_status(),public.hub_save_my_profile(bigint,jsonb),public.hub_team_profiles(uuid) from public,anon;
grant execute on function public.hub_account_status(),public.hub_save_my_profile(bigint,jsonb),public.hub_team_profiles(uuid) to authenticated;

-- Setup can read its own pending invitations, but acceptance requires the completed password flow.
do $$declare definition text;begin
 definition:=pg_get_functiondef('public.hub_accept_invite(uuid)'::regprocedure);
 if position('if a is null then' in definition)=0 then raise exception 'Implementação de convite inesperada';end if;
 definition:=replace(definition,'if a is null then', $gate$
 if (select enforced from hub_private.account_settings) and (not hub_private.password_session() or not hub_private.account_ready(auth.uid())) then raise insufficient_privilege;end if;
 if a is null then$gate$);
 execute definition;
end$$;

-- Preserve existing role rules. Enforcement is deliberately off during expansion.
do $$declare definition text;begin
 definition:=pg_get_functiondef('public.hub_can(uuid,text,boolean)'::regprocedure);
 definition:=replace(definition,'FUNCTION public.hub_can(','FUNCTION hub_private.can_before_account(');execute definition;
end$$;
revoke all on function hub_private.can_before_account(uuid,text,boolean) from public,anon,authenticated;
create or replace function public.hub_can(w uuid,module text,writing boolean default false) returns boolean
language sql stable security definer set search_path='' as $$
 select hub_private.can_before_account(w,module,writing) and (not (select enforced from hub_private.account_settings)
 or (hub_private.password_session() and hub_private.account_ready(auth.uid()) and hub_private.account_eligible(auth.uid())));
$$;

-- Name is display data, never an authorization claim. Workspace overrides stay authoritative.
do $$declare definition text;begin
 definition:=pg_get_functiondef('hub_private.workspace_people(uuid)'::regprocedure);
 definition:=replace(definition,'nullif(l.display_name,'''')','nullif(l.display_name,''''),nullif(ap.full_name,'''')');
 definition:=replace(definition,'left join hub_private.member_labels l','left join hub_private.account_profiles ap on ap.user_id=m.user_id left join hub_private.member_labels l');
 execute definition;
end$$;

-- Edge-only recipient resolution: an admin cannot send arbitrary mail through this RPC.
create table hub_private.auth_invite_delivery(invite_id uuid primary key,last_requested_at timestamptz not null,actor_id uuid not null);
revoke all on hub_private.auth_invite_delivery from public,anon,authenticated;
create function public.hub_prepare_invite_mail(w uuid,i uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare invitation public.hub_invites;a auth.users;previous hub_private.auth_invite_delivery;
begin
 if not public.hub_can(w,'admin',true) then raise insufficient_privilege;end if;
 select * into invitation from public.hub_invites where workspace_id=w and id=i and status='pending' and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Convite indisponível' using errcode='22023';end if;
 if not exists(select 1 from public.hub_members m where m.workspace_id=w and m.user_id=invitation.created_by and m.active and 'admin'=any(array[m.role]||m.extra_roles)) then raise insufficient_privilege;end if;
 select * into previous from hub_private.auth_invite_delivery where invite_id=i for update;
 if found and previous.last_requested_at>clock_timestamp()-interval '60 seconds' then raise exception 'Aguarde antes de reenviar' using errcode='P0001';end if;
 insert into hub_private.auth_invite_delivery values(i,clock_timestamp(),auth.uid()) on conflict(invite_id) do update set last_requested_at=excluded.last_requested_at,actor_id=excluded.actor_id;
 select * into a from auth.users where lower(btrim(email))=invitation.recipient_email;
 return jsonb_build_object('email',invitation.recipient_email,'workspace_name',(select name from public.hub_workspaces where id=w),'expires_at',invitation.expires_at,
 'account_exists',a.id is not null,'email_confirmed',a.email_confirmed_at is not null,'password_ready',coalesce(a.encrypted_password,'')<>'');
end$$;
revoke all on function public.hub_prepare_invite_mail(uuid,uuid) from public,anon,authenticated;
-- The Edge uses the admin's JWT; it never accepts a recipient address from the request body.
grant execute on function public.hub_prepare_invite_mail(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
