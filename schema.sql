create schema if not exists hub;
revoke all on schema hub from public, anon, authenticated;

create table hub.keys (hash text primary key, role text not null check (role in ('owner','family')));
create table hub.docs (
  c text not null, i text not null, d jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (c, i));
create table hub.state (one boolean primary key default true check (one), version bigint not null default 1);
insert into hub.state default values;
-- every replaced or deleted document is kept here, so a mistake can be put back
create table hub.history (id bigint generated always as identity primary key, c text, i text, d jsonb, op text, at timestamptz default now());
alter table hub.keys enable row level security;
alter table hub.docs enable row level security;
alter table hub.state enable row level security;
alter table hub.history enable row level security;

create function hub.changed() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'INSERT' then insert into hub.history (c, i, d, op) values (old.c, old.i, old.d, tg_op); end if;
  update hub.state set version = version + 1 where one;
  return null;
end $$;
create trigger docs_changed after insert or update or delete on hub.docs for each row execute function hub.changed();

create function hub.role_of(k text) returns text language sql stable set search_path = '' as $$
  select role from hub.keys where hash = encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;

create function public.hub_read(k text, since bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r text := hub.role_of(k); v bigint;
begin
  if r is null then raise exception 'bad_key' using errcode = '28000'; end if;
  select version into v from hub.state;
  if v = since then return jsonb_build_object('role', r, 'version', v); end if;
  return jsonb_build_object('role', r, 'version', v, 'docs',
    (select coalesce(jsonb_agg(jsonb_build_object('c', c, 'i', i, 'd', d)), '[]'::jsonb)
       from hub.docs where r = 'owner' or c <> 'feedback'));
end $$;

create function public.hub_write(k text, op text, c text, i text, d jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r text := hub.role_of(k); n int;
begin
  if r is null then raise exception 'bad_key' using errcode = '28000'; end if;
  if hub_write.c not in ('people','days','todos','plans','expenses','travel','settings','feedback','wishes','supplies')
     or hub_write.i !~ '^[A-Za-z0-9_-]{1,64}$' or hub_write.op not in ('set','update','delete') then
    raise exception 'bad_request' using errcode = '22023'; end if;
  if r <> 'owner' and (hub_write.c = 'settings' or (hub_write.c = 'feedback' and (hub_write.op <> 'set'
       or exists (select 1 from hub.docs x where x.c = 'feedback' and x.i = hub_write.i)))) then
    raise exception 'not_allowed' using errcode = '42501'; end if;
  if hub_write.op = 'delete' then
    delete from hub.docs x where x.c = hub_write.c and x.i = hub_write.i; return; end if;
  if hub_write.d is null or jsonb_typeof(hub_write.d) <> 'object' or octet_length(hub_write.d::text) > 20000 then
    raise exception 'bad_request' using errcode = '22023'; end if;
  if hub_write.op = 'update' then
    update hub.docs x set d = x.d || hub_write.d, updated_at = now() where x.c = hub_write.c and x.i = hub_write.i;
    get diagnostics n = row_count;
    if n = 0 then raise exception 'missing' using errcode = '22023'; end if;
    return; end if;
  if (select count(*) from hub.docs) >= 5000 then raise exception 'full' using errcode = '53400'; end if;
  insert into hub.docs (c, i, d) values (hub_write.c, hub_write.i, hub_write.d)
    on conflict on constraint docs_pkey do update set d = excluded.d, updated_at = now();
end $$;

revoke all on all functions in schema hub from public, anon, authenticated;
revoke all on function public.hub_read(text, bigint), public.hub_write(text, text, text, text, jsonb) from public, authenticated;
grant execute on function public.hub_read(text, bigint), public.hub_write(text, text, text, text, jsonb) to anon;
