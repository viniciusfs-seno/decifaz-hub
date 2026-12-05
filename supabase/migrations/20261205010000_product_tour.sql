begin;

-- Account-wide terminal state, not a workspace membership or an activity log.
create table hub_private.product_tours (
 user_id uuid not null references auth.users(id) on delete cascade,
 tour_version text not null check(tour_version='portal-intro-v1'),
 status text not null check(status in ('skipped','completed')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(user_id,tour_version)
);
alter table hub_private.product_tours enable row level security;
revoke all on hub_private.product_tours from public,anon,authenticated;

create function hub_private.tour_allowed() returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and hub_private.password_session()
 and hub_private.account_ready(auth.uid()) and exists(
  select 1 from public.hub_members where user_id=auth.uid() and active
 );
$$;
revoke all on function hub_private.tour_allowed() from public,anon,authenticated;

create function public.hub_product_tour(version text default 'portal-intro-v1') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare outcome text;
begin
 if not hub_private.tour_allowed() then raise exception 'Complete seu acesso e entre em um espaço ativo' using errcode='42501';end if;
 if $1 is distinct from 'portal-intro-v1' then raise exception 'Versão de orientação inválida' using errcode='22023';end if;
 select t.status into outcome from hub_private.product_tours t where t.user_id=auth.uid() and t.tour_version=$1;
 return jsonb_build_object('version',$1,'status',coalesce(outcome,'unseen'));
end;
$$;

create function public.hub_set_product_tour(version text,outcome text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare persisted text;
begin
 if not hub_private.tour_allowed() then raise exception 'Complete seu acesso e entre em um espaço ativo' using errcode='42501';end if;
 if $1 is distinct from 'portal-intro-v1' or $2 is null or $2 not in ('skipped','completed') then raise exception 'Orientação ou resultado inválido' using errcode='22023';end if;
 insert into hub_private.product_tours as t(user_id,tour_version,status) values(auth.uid(),$1,$2)
 on conflict(user_id,tour_version) do update set
  status=case when t.status='completed' then t.status else excluded.status end,
  updated_at=case when t.status='completed' or t.status=excluded.status then t.updated_at else now() end
 returning status into persisted;
 return jsonb_build_object('version',$1,'status',persisted);
end;
$$;
revoke all on function public.hub_product_tour(text),public.hub_set_product_tour(text,text) from public,anon;
grant execute on function public.hub_product_tour(text),public.hub_set_product_tour(text,text) to authenticated;
notify pgrst,'reload schema';
commit;
