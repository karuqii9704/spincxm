-- spincxm: semua tabel di schema private (tidak diekspos API). Akses hanya lewat fungsi public di bawah.
-- Password admin TIDAK ada di file ini; hash bcrypt diisi terpisah ke private.admin_secret.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.admin_secret (
  id boolean primary key default true check (id),
  hash text not null
);

create table private.login_fail (
  ip text not null,
  at timestamptz not null default now()
);
create index on private.login_fail (ip, at);

create table private.config (
  id boolean primary key default true check (id),
  title text not null,
  remove_winner boolean not null default false,
  items jsonb not null,
  version bigint not null default 1
);

create table private.spins (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  name text not null,
  prize text not null,
  ip text not null,
  lat double precision,
  lon double precision,
  accuracy_m double precision,
  loc_source text not null check (loc_source in ('gps', 'ip', 'none')),
  loc_text text
);
create index on private.spins (ip, at);

alter table private.admin_secret enable row level security;
alter table private.login_fail enable row level security;
alter table private.config enable row level security;
alter table private.spins enable row level security;
revoke all on all tables in schema private from public, anon, authenticated;

create function private.client_ip() returns text
language sql stable set search_path = '' as $$
  select coalesce(
    nullif(h ->> 'cf-connecting-ip', ''),
    nullif(trim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''),
    'unknown')
  from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb as h) s
$$;

-- Mengembalikan null bila benar, atau kode error. Tidak melempar exception agar catatan gagal tidak ter-rollback.
create function private.check_admin(p_password text) returns text
language plpgsql volatile set search_path = '' as $$
declare v_ip text := private.client_ip(); v_hash text;
begin
  perform pg_advisory_xact_lock(hashtext('login:' || v_ip));
  delete from private.login_fail where at < now() - interval '1 day';
  if (select count(*) from private.login_fail where ip = v_ip and at > now() - interval '15 minutes') >= 10 then
    return 'locked';
  end if;
  select hash into v_hash from private.admin_secret;
  if v_hash is not null and p_password is not null and length(p_password) <= 72
     and extensions.crypt(p_password, v_hash) = v_hash then
    return null;
  end if;
  insert into private.login_fail (ip) values (v_ip);
  return 'password';
end $$;

create function private.config_json() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('title', title, 'removeWinner', remove_winner, 'items', items, 'version', version)
  from private.config
$$;

create function public.get_wheel() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.config_json()
$$;

-- Pilih pemenang, catat, dan kembalikan isi roda SEBELUM pemenang dinonaktifkan.
create function public.spin(
  p_name text, p_lat double precision default null, p_lon double precision default null,
  p_accuracy double precision default null, p_loc_source text default 'none', p_loc_text text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ip text := private.client_ip();
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_src text := coalesce(p_loc_source, 'none');
  v_cfg private.config; v_before jsonb; v_active jsonb; v_n int; v_win jsonb; v_id bigint; v_at timestamptz;
begin
  if v_name = '' then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  if v_src not in ('gps', 'ip') then v_src := 'none'; end if;
  if p_lat is null or p_lon is null or not (p_lat between -90 and 90 and p_lon between -180 and 180) then
    p_lat := null; p_lon := null; p_accuracy := null;
    if v_src = 'gps' then v_src := 'none'; end if;
  end if;

  -- kunci satu baris config: putaran bersamaan diproses bergantian
  select * into v_cfg from private.config for update;
  if (select count(*) from private.spins where ip = v_ip and at > now() - interval '1 minute') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'rate');
  end if;

  select coalesce(jsonb_agg(e order by o), '[]') into v_active
  from jsonb_array_elements(v_cfg.items) with ordinality t(e, o) where (e ->> 'enabled')::boolean;
  v_n := jsonb_array_length(v_active);
  if v_n = 0 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;

  v_win := v_active -> ((('x' || encode(extensions.gen_random_bytes(6), 'hex'))::bit(48)::bigint % v_n)::int);
  v_before := private.config_json();

  insert into private.spins (name, prize, ip, lat, lon, accuracy_m, loc_source, loc_text)
  values (v_name, v_win ->> 'label', v_ip, p_lat, p_lon, p_accuracy, v_src, nullif(left(trim(p_loc_text), 120), ''))
  returning id, at into v_id, v_at;

  if v_cfg.remove_winner then
    update private.config set version = version + 1, items = (
      select jsonb_agg(case when e ->> 'id' = v_win ->> 'id' then jsonb_set(e, '{enabled}', 'false') else e end order by o)
      from jsonb_array_elements(v_cfg.items) with ordinality t(e, o))
    where id;
  end if;
  return jsonb_build_object('ok', true, 'winnerId', v_win ->> 'id', 'prize', v_win ->> 'label', 'at', v_at, 'wheel', v_before);
end $$;

create function public.admin_login(p_password text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e text := private.check_admin(p_password);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_save_wheel(p_password text, p_title text, p_remove_winner boolean, p_items jsonb, p_version bigint)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e text := private.check_admin(p_password); v_items jsonb; v_cur bigint;
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if jsonb_typeof(p_items) is distinct from 'array' then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;
  if jsonb_array_length(p_items) > 200
     or exists (
       select 1 from jsonb_array_elements(p_items) i where
         jsonb_typeof(i) <> 'object'
         or coalesce(jsonb_typeof(i -> 'enabled'), '') <> 'boolean'
         or coalesce(length(trim(i ->> 'label')), 0) not between 1 and 100
         or coalesce(length(i ->> 'id'), 0) not between 1 and 40
         or coalesce(i ->> 'color', '') !~ '^#[0-9a-fA-F]{6}$')
     or (select count(*) <> count(distinct i ->> 'id') from jsonb_array_elements(p_items) i)
  then return jsonb_build_object('ok', false, 'error', 'invalid'); end if;

  select version into v_cur from private.config for update;
  if v_cur is distinct from p_version then
    return jsonb_build_object('ok', false, 'error', 'conflict', 'wheel', private.config_json());
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i ->> 'id', 'label', trim(i ->> 'label'),
    'color', lower(i ->> 'color'), 'enabled', i -> 'enabled') order by o), '[]') into v_items
  from jsonb_array_elements(p_items) with ordinality t(i, o);
  update private.config set title = coalesce(nullif(left(trim(p_title), 80), ''), 'Spin Nataru'),
    remove_winner = coalesce(p_remove_winner, false), items = v_items, version = version + 1
  where id;
  return jsonb_build_object('ok', true, 'wheel', (select jsonb_build_object('title', title, 'removeWinner', remove_winner,
    'items', items, 'version', version) from private.config));
end $$;

-- Halaman data: p_before_id null = terbaru; maksimal 1000 baris per panggilan.
create function public.admin_list_spins(p_password text, p_before_id bigint default null, p_limit int default 200)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e text := private.check_admin(p_password);
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true,
    'total', (select count(*) from private.spins),
    'by_prize', (select coalesce(jsonb_agg(jsonb_build_object('prize', prize, 'n', n) order by n desc, prize), '[]')
                 from (select prize, count(*) as n from private.spins group by prize) g),
    'rows', (select coalesce(jsonb_agg(to_jsonb(s) order by s.id desc), '[]') from (
      select * from private.spins where p_before_id is null or id < p_before_id
      order by id desc limit least(greatest(coalesce(p_limit, 200), 1), 1000)) s));
end $$;

-- p_id null = hapus semua (UI wajib konfirmasi).
create function public.admin_delete_spins(p_password text, p_id bigint, p_all boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare e text := private.check_admin(p_password); n int;
begin
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if p_all is true and p_id is null then delete from private.spins where id > 0;
  else delete from private.spins where id = p_id; end if;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.get_wheel(), public.spin(text, double precision, double precision, double precision, text, text),
  public.admin_login(text), public.admin_save_wheel(text, text, boolean, jsonb, bigint),
  public.admin_list_spins(text, bigint, int), public.admin_delete_spins(text, bigint, boolean) from public, authenticated;
grant execute on function public.get_wheel(), public.spin(text, double precision, double precision, double precision, text, text),
  public.admin_login(text), public.admin_save_wheel(text, text, boolean, jsonb, bigint),
  public.admin_list_spins(text, bigint, int), public.admin_delete_spins(text, bigint, boolean) to anon;

-- Isi awal: 24 section, sama dengan versi localStorage.
insert into private.config (title, items)
select 'Spin Nataru', jsonb_agg(jsonb_build_object('id', 'd' || pi || '-' || k, 'label', label, 'color', color, 'enabled', true)
  order by case when pi = 5 and k = 7 then 0.91 else (k + 0.5) / cnt end, pi)
from (values (1, 'Tumblr', 2, '#b3122b'), (2, 'Kipas', 3, '#e0a526'), (3, 'Payung', 5, '#1d4f91'),
             (4, 'Goodiebag', 6, '#8e2c6b'), (5, 'Refreshment', 8, '#0b6e4f')) p(pi, label, cnt, color),
     lateral generate_series(0, cnt - 1) k;
