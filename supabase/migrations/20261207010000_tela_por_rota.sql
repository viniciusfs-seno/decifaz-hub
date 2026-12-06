begin;
-- Direct peer-to-peer media goes from the presenter's browser to each viewer and costs nothing, so sessions
-- get 60 minutes and up to three viewers. The paid relay (TURN) is capped per peer instead: one credential
-- of at most 5 minutes, requested only when the direct route fails.
-- Each approved viewer negotiates its own peer, so offer and host candidates move to the request.
alter table hub_private.screen_requests
 add column offer jsonb,
 add column host_ice jsonb not null default '[]',
 add column offer_epoch integer not null default 0;
alter table hub_private.screen_sessions
 alter column invite_until set default clock_timestamp()+interval '10 minutes',
 alter column ends_at set default clock_timestamp()+interval '60 minutes';

create or replace function hub_private.close_screen(s uuid,automatic boolean default false) returns void language plpgsql security definer set search_path='' as $$
declare r hub_private.screen_sessions;
begin
 update hub_private.screen_sessions set ended_at=clock_timestamp(),token_hash=null,offer=null,host_ice='[]' where id=s and ended_at is null returning * into r;
 if not found then return;end if;
 update hub_private.screen_requests set answer=null,viewer_ice='[]',offer=null,host_ice='[]',state='denied' where session_id=s;
 insert into public.hub_registry_events(workspace_id,kind,record_id,lead_id,project_id,actor_id,action)
 select r.workspace_id,'meeting',r.meeting_id,m.lead_id,m.project_id,case when automatic then null else auth.uid() end,case when automatic then 'Compartilhamento de tela encerrado automaticamente' else 'Compartilhamento de tela encerrado' end from public.hub_meetings m where m.workspace_id=r.workspace_id and m.id=r.meeting_id and m.lead_id=r.lead_id;
end $$;

create or replace function public.hub_screen_host(s uuid,action text default 'poll',viewer uuid default null,payload jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r hub_private.screen_sessions;v hub_private.screen_requests;
begin
 select * into r from hub_private.screen_sessions where id=s for update;
 if not found or auth.uid() is null or r.host_id<>auth.uid() then raise insufficient_privilege using message='Acesso negado';end if;
 if r.ended_at is not null then return jsonb_build_object('state','ended');end if;
 if not public.hub_can(r.workspace_id,'projects',true) or r.ends_at<clock_timestamp() or r.heartbeat<clock_timestamp()-interval '45 seconds' then
  perform hub_private.close_screen(s,true);return jsonb_build_object('state','ended');end if;
 if action in ('offer','ice') then
  select * into v from hub_private.screen_requests where session_id=s and id=viewer and state='approved' for update;
  if not found then raise exception 'Espectador indisponível';end if;
 end if;
 if action='stop' then perform hub_private.close_screen(s);return jsonb_build_object('state','ended');
 elsif action='approve' then
  if r.invite_until<clock_timestamp() or not exists(select 1 from hub_private.screen_requests where session_id=s and id=viewer and state='pending')
  or (select count(*) from hub_private.screen_requests where session_id=s and state='approved')>=3 then raise exception 'Entrada indisponível';end if;
  update hub_private.screen_requests set state='approved' where session_id=s and id=viewer;
 elsif action='deny' then update hub_private.screen_requests set state='denied',answer=null,viewer_ice='[]',offer=null,host_ice='[]' where session_id=s and id=viewer;
 elsif action='ice' then
  if payload->>'epoch' is null or (payload->>'epoch')::integer is distinct from v.offer_epoch or v.offer is null then raise exception 'Revisão de negociação inválida';end if;
  update hub_private.screen_requests set host_ice=hub_private.screen_ice(host_ice,payload->'candidates') where session_id=s and id=viewer;
 elsif action='offer' then
  if payload is null or pg_catalog.pg_column_size(payload)>65536 or payload->>'type' is distinct from 'offer' or coalesce(length(payload->>'sdp'),0) not between 1 and 60000 then raise exception 'Negociação inválida';end if;
  update hub_private.screen_requests set offer=payload,host_ice='[]',offer_epoch=offer_epoch+1,answer=null,viewer_ice='[]',epoch=null where session_id=s and id=viewer;
 elsif action<>'poll' then raise exception 'Operação inválida';end if;
 update hub_private.screen_sessions set heartbeat=clock_timestamp() where id=s returning * into r;
 return jsonb_build_object('state','open','invite_until',r.invite_until,'ends_at',r.ends_at,'viewers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'state',state,'answer',answer,'candidates',viewer_ice,'epoch',epoch,'offer_epoch',offer_epoch,'seen_at',seen_at) order by seen_at) from hub_private.screen_requests where session_id=s),'[]'::jsonb));
end $$;

create or replace function public.hub_screen_watch(s uuid,credential text,viewer uuid,display_name text default null,answer jsonb default null,offer_epoch integer default null,candidates jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r hub_private.screen_sessions; v hub_private.screen_requests;n text;
begin
 select * into r from hub_private.screen_sessions where id=s for update;
 if not found or credential is null or length(credential)<>43 or r.token_hash is distinct from extensions.digest(credential,'sha256') or r.ended_at is not null then return jsonb_build_object('state','unavailable');end if;
 if r.ends_at<clock_timestamp() or r.heartbeat<clock_timestamp()-interval '45 seconds' or not exists(select 1 from public.hub_members where workspace_id=r.workspace_id and user_id=r.host_id and active and (array[role]||extra_roles)&&array['admin','operations']) then
  perform hub_private.close_screen(s,true);return jsonb_build_object('state','unavailable');end if;
 select * into v from hub_private.screen_requests where session_id=s and id=viewer for update;
 if not found then
  if r.invite_until<clock_timestamp() or viewer is null or display_name is null then return jsonb_build_object('state','unavailable');end if;
  n:=btrim(regexp_replace(display_name,'\s+',' ','g'));
  if length(n) not between 1 and 60 or n~'[[:cntrl:]]' then raise exception 'Informe um nome válido';end if;
  if (select count(*) from hub_private.screen_requests where session_id=s)>=8 or (select count(*) from hub_private.screen_requests where session_id=s and state='approved')>=3 then return jsonb_build_object('state','unavailable');end if;
  insert into hub_private.screen_requests(session_id,id,name) values(s,viewer,n) returning * into v;
 end if;
 if v.state='pending' and r.invite_until<clock_timestamp() then return jsonb_build_object('state','unavailable');end if;
 if candidates is not null then
  if v.state<>'approved' or hub_screen_watch.offer_epoch is distinct from v.offer_epoch or v.offer is null then raise exception 'Revisão de negociação inválida';end if;
  update hub_private.screen_requests set viewer_ice=hub_private.screen_ice(viewer_ice,hub_screen_watch.candidates) where session_id=s and id=viewer;
 end if;
 if answer is not null then
  if v.state<>'approved' or hub_screen_watch.offer_epoch is distinct from v.offer_epoch or v.offer is null or pg_catalog.pg_column_size(answer)>65536 or answer->>'type' is distinct from 'answer' or coalesce(length(answer->>'sdp'),0) not between 1 and 60000 then raise exception 'Negociação inválida';end if;
  update hub_private.screen_requests set answer=hub_screen_watch.answer,epoch=hub_screen_watch.offer_epoch where session_id=s and id=viewer;
 end if;
 update hub_private.screen_requests set seen_at=clock_timestamp() where session_id=s and id=viewer returning * into v;
 return jsonb_build_object('state',v.state,'epoch',v.offer_epoch,'offer',case when v.state='approved' then v.offer else null end,'candidates',case when v.state='approved' then v.host_ice else '[]'::jsonb end,'ends_at',r.ends_at);
end $$;

-- Relay is the only part that costs money: one credential per peer and session, valid for up to 5 minutes.
create or replace function public.hub_screen_relay(s uuid,credential text default null,viewer uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r hub_private.screen_sessions;v hub_private.screen_requests;
begin
 select * into r from hub_private.screen_sessions where id=s for update;
 if not found or r.ended_at is not null or r.ends_at<=clock_timestamp() or r.heartbeat<clock_timestamp()-interval '45 seconds'
 or not exists(select 1 from public.hub_members where workspace_id=r.workspace_id and user_id=r.host_id and active and (array[role]||extra_roles)&&array['admin','operations']) then raise insufficient_privilege using message='Emissão indisponível';end if;
 if viewer is null then
  if auth.uid() is null or auth.uid()<>r.host_id or not public.hub_can(r.workspace_id,'projects',true) then raise insufficient_privilege using message='Emissão indisponível';end if;
  if r.relay_at is not null then raise exception 'Retransmissão já utilizada nesta sessão';end if;
  update hub_private.screen_sessions set relay_at=clock_timestamp() where id=s;
 else
  if credential is null or length(credential)<>43 or r.token_hash is distinct from extensions.digest(credential,'sha256') then raise insufficient_privilege using message='Emissão indisponível';end if;
  select * into v from hub_private.screen_requests where session_id=s and id=viewer and state='approved' for update;
  if not found then raise insufficient_privilege using message='Emissão indisponível';end if;
  if v.relay_at is not null then raise exception 'Retransmissão já utilizada nesta sessão';end if;
  update hub_private.screen_requests set relay_at=clock_timestamp() where session_id=s and id=viewer;
 end if;
 return jsonb_build_object('ttl',least(300,greatest(1,floor(extract(epoch from r.ends_at-clock_timestamp()))::integer)));
end $$;
commit;
