-- The link's code only lets a device try the password. A correct password gives that
-- device its own random token, and every read and write needs a token.
create extension if not exists pgcrypto with schema extensions;
create table hub.sessions (hash text primary key, role text not null check (role in ('owner','family')), created_at timestamptz not null default now());
create table hub.gate (one boolean primary key default true check (one), password text, fails int not null default 0, fails_since timestamptz not null default now());
insert into hub.gate default values;
alter table hub.sessions enable row level security;
alter table hub.gate enable row level security;

create or replace function hub.role_of(k text) returns text language sql stable set search_path = '' as $$
  select role from hub.sessions where hash = encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function hub.role_of_link(k text) returns text language sql stable set search_path = '' as $$
  select role from hub.keys where hash = encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function hub.new_session(r text) returns text language plpgsql set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into hub.sessions (hash, role) values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), r);
  return t;
end $$;

-- answers are returned, not raised, so that a wrong guess is still counted
create function public.hub_login(link text, pw text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r text := hub.role_of_link(link); g hub.gate;
begin
  if r is null then return '{"error":"bad_link"}'; end if;
  select * into g from hub.gate for update;
  if g.password is null then return jsonb_build_object('error', case when r = 'owner' then 'choose' else 'not_ready' end); end if;
  if g.fails_since < now() - interval '15 minutes' then
    update hub.gate set fails = 0, fails_since = now() where true; g.fails := 0; end if;
  if g.fails >= 10 then return '{"error":"locked"}'; end if;
  if pw is null then return '{"error":"password"}'; end if;
  if length(pw) > 200 or extensions.crypt(pw, g.password) <> g.password then
    update hub.gate set fails = fails + 1 where true;
    return '{"error":"wrong"}'; end if;
  return jsonb_build_object('token', hub.new_session(r));
end $$;

-- the owner's link sets the first password; after that it takes an unlocked owner device
create function public.hub_set_password(k text, pw text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g hub.gate;
begin
  select * into g from hub.gate for update;
  if not (coalesce(hub.role_of(k), '') = 'owner' or (g.password is null and coalesce(hub.role_of_link(k), '') = 'owner')) then
    return '{"error":"not_allowed"}'; end if;
  if pw is null or length(pw) < 8 or octet_length(pw) > 72 then return '{"error":"length"}'; end if;
  update hub.gate set password = extensions.crypt(pw, extensions.gen_salt('bf', 10)), fails = 0, fails_since = now() where true;
  delete from hub.sessions where true;
  return jsonb_build_object('token', hub.new_session('owner'));
end $$;

create function public.hub_new_family_link(k text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if coalesce(hub.role_of(k), '') <> 'owner' then return '{"error":"not_allowed"}'; end if;
  delete from hub.keys where role = 'family';
  delete from hub.sessions where role = 'family';
  insert into hub.keys values (encode(sha256(convert_to(t, 'UTF8')), 'hex'), 'family');
  return jsonb_build_object('link', t);
end $$;

revoke all on all functions in schema hub from public, anon, authenticated;
revoke all on function public.hub_login(text, text), public.hub_set_password(text, text), public.hub_new_family_link(text) from public, authenticated;
grant execute on function public.hub_login(text, text), public.hub_set_password(text, text), public.hub_new_family_link(text) to anon;
