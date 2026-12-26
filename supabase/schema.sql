-- ЛадьяАрена: база для Supabase (аккаунты по нику, рейтинги, подбор соперника, онлайн-шахматы и нарды, друзья и вызовы).
-- Как установить: Supabase → SQL Editor → вставить весь файл → Run. Запускать повторно можно — данные не удаляются.
--
-- Таблицы лежат в отдельной схеме arena, к которой у браузера нет доступа.
-- Браузер вызывает только одну функцию public.arena_call(id, token, type, data): она проверяет токен игрока,
-- очередь хода, часы и сама бросает кости. Правильность шахматных ходов проверяют браузеры игроков.

create schema if not exists arena;

-- ───────────── Таблицы ─────────────
create table if not exists arena.players (
  id text primary key,
  name text not null,
  token_hash text not null,
  ratings jsonb not null default '{"bullet":300,"blitz":300,"rapid":300,"nardy":300,"puzzle":300}',
  stats jsonb not null default '{}',
  last_seen timestamptz not null default now(),
  created timestamptz not null default now()
);
create unique index if not exists players_name_lower on arena.players (lower(name));

create table if not exists arena.applied (
  player_id text not null references arena.players(id) on delete cascade,
  key text not null,
  created timestamptz not null default now(),
  primary key (player_id, key)
);

create table if not exists arena.seeks (
  player_id text primary key references arena.players(id) on delete cascade,
  kind text not null, tc text not null, rated boolean not null,
  created timestamptz not null default now()
);

create table if not exists arena.rooms (
  code text primary key,
  host text not null references arena.players(id) on delete cascade,
  kind text not null, tc text not null,
  created timestamptz not null default now()
);

create table if not exists arena.games (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'chess',
  white text not null references arena.players(id) on delete cascade,
  black text not null references arena.players(id) on delete cascade,
  tc text not null default 'none', cat text not null, rated boolean not null default true,
  status text not null default 'active', result text, reason text,
  moves jsonb not null default '[]',
  nlog jsonb not null default '[]',
  roll jsonb,
  rev int not null default 0,
  turn text not null default 'w',
  clock_w bigint not null default 0, clock_b bigint not null default 0, inc_ms bigint not null default 0,
  last_ts timestamptz not null default now(),
  deadline timestamptz,
  draw_offer text,
  off_w int not null default 0, off_b int not null default 0,
  delta jsonb, after jsonb, mars boolean not null default false,
  created timestamptz not null default now()
);
create index if not exists games_white_active on arena.games (white) where status = 'active';
create index if not exists games_black_active on arena.games (black) where status = 'active';

create table if not exists arena.friends (
  a text not null references arena.players(id) on delete cascade,
  b text not null references arena.players(id) on delete cascade,
  primary key (a, b)
);
create table if not exists arena.requests (
  from_id text not null references arena.players(id) on delete cascade,
  to_id text not null references arena.players(id) on delete cascade,
  primary key (from_id, to_id)
);
create table if not exists arena.challenges (
  id text primary key,
  from_id text not null references arena.players(id) on delete cascade,
  to_id text not null references arena.players(id) on delete cascade,
  kind text not null, tc text not null,
  created timestamptz not null default now()
);
create table if not exists arena.notices (
  id bigserial primary key,
  player_id text not null references arena.players(id) on delete cascade,
  payload jsonb not null,
  created timestamptz not null default now()
);
create index if not exists notices_player on arena.notices (player_id);

-- Браузер не видит таблицы напрямую
alter table arena.players enable row level security;
alter table arena.applied enable row level security;
alter table arena.seeks enable row level security;
alter table arena.rooms enable row level security;
alter table arena.games enable row level security;
alter table arena.friends enable row level security;
alter table arena.requests enable row level security;
alter table arena.challenges enable row level security;
alter table arena.notices enable row level security;
revoke all on all tables in schema arena from public, anon, authenticated;
revoke all on all sequences in schema arena from public, anon, authenticated;
revoke all on schema arena from public, anon, authenticated;

-- ───────────── Вспомогательные функции ─────────────
create or replace function arena.ms(t interval) returns bigint
language sql immutable set search_path = '' as $$ select (extract(epoch from t) * 1000)::bigint $$;

create or replace function arena.epoch_ms(t timestamptz) returns bigint
language sql immutable set search_path = '' as $$ select (extract(epoch from t) * 1000)::bigint $$;

create or replace function arena.tc_parts(tc text) returns int[]
language sql immutable set search_path = '' as $$
  select case tc
    when '1+0' then array[60, 0] when '1+1' then array[60, 1] when '2+1' then array[120, 1]
    when '3+0' then array[180, 0] when '3+2' then array[180, 2] when '5+0' then array[300, 0]
    when '10+0' then array[600, 0] when '10+5' then array[600, 5] when '15+10' then array[900, 10]
    else null end
$$;

create or replace function arena.cat_of(tc text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then 'rapid'
    when p[1] + 40 * p[2] < 180 then 'bullet'
    when p[1] + 40 * p[2] < 480 then 'blitz' else 'rapid' end
  from (select arena.tc_parts(tc) as p) x
$$;

create or replace function arena.round_ratings(r jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, round((v #>> '{}')::numeric)), '{}'::jsonb) from jsonb_each(r) as e(k, v)
$$;

create or replace function arena.brief(pid text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'ratings', arena.round_ratings(p.ratings))
  from arena.players p where p.id = pid
$$;

create or replace function arena.pub(pid text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'ratings', arena.round_ratings(p.ratings), 'stats', p.stats)
  from arena.players p where p.id = pid
$$;

create or replace function arena.is_online(pid text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select last_seen > now() - interval '30 seconds' from arena.players where id = pid), false)
$$;

create or replace function arena.active_game(pid text) returns uuid
language sql stable set search_path = '' as $$
  select id from arena.games where status = 'active' and (white = pid or black = pid) order by created desc limit 1
$$;

create or replace function arena.notify(pid text, payload jsonb) returns void
language sql set search_path = '' as $$ insert into arena.notices (player_id, payload) values (pid, payload) $$;

-- Эло: K = 40 первые 20 партий, потом 24, минимум 100
create or replace function arena.apply_result(pid text, cat text, opp numeric, score numeric) returns int
language plpgsql set search_path = '' as $$
declare
  p arena.players; r numeric; s jsonb; g int; k int; d numeric;
begin
  select * into p from arena.players where id = pid for update;
  r := coalesce((p.ratings ->> cat)::numeric, 300);
  s := coalesce(p.stats -> cat, '{"g":0,"w":0,"l":0,"d":0}'::jsonb);
  g := coalesce((s ->> 'g')::int, 0);
  k := case when g < 20 then 40 else 24 end;
  d := k * (score - 1 / (1 + power(10::numeric, (opp - r) / 400)));
  s := jsonb_build_object(
    'g', g + 1,
    'w', coalesce((s ->> 'w')::int, 0) + case when score = 1 then 1 else 0 end,
    'l', coalesce((s ->> 'l')::int, 0) + case when score = 0 then 1 else 0 end,
    'd', coalesce((s ->> 'd')::int, 0) + case when score = 0.5 then 1 else 0 end);
  update arena.players
     set ratings = jsonb_set(ratings, array[cat], to_jsonb(greatest(100, r + d))),
         stats = jsonb_set(stats, array[cat], s)
   where id = pid;
  return round(d)::int;
end $$;

create or replace function arena.clock_now(g arena.games, c text) returns bigint
language sql stable set search_path = '' as $$
  select case
    when g.status = 'active' and jsonb_array_length(g.moves) >= 2 and g.turn = c
      then greatest(0, (case when c = 'w' then g.clock_w else g.clock_b end) - arena.ms(now() - g.last_ts))
    else case when c = 'w' then g.clock_w else g.clock_b end end
$$;

create or replace function arena.state(gid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select case when g.kind = 'nardy' then jsonb_build_object(
      'id', g.id, 'kind', 'nardy', 'tc', 'none', 'cat', 'nardy', 'rated', g.rated, 'moves', g.moves,
      'status', g.status, 'result', g.result, 'reason', g.reason,
      'white', arena.brief(g.white), 'black', arena.brief(g.black),
      'nlog', g.nlog, 'roll', g.roll, 'turn', g.turn, 'deadline', arena.epoch_ms(g.deadline),
      'delta', g.delta, 'after', g.after, 'mars', g.mars, 'rev', g.rev)
    else jsonb_build_object(
      'id', g.id, 'kind', 'chess', 'tc', g.tc, 'cat', g.cat, 'rated', g.rated, 'tourneyId', null, 'moves', g.moves,
      'status', g.status, 'result', g.result, 'reason', g.reason,
      'white', arena.brief(g.white), 'black', arena.brief(g.black),
      'clock', jsonb_build_object('w', arena.clock_now(g, 'w'), 'b', arena.clock_now(g, 'b')),
      'turn', g.turn, 'drawOffer', g.draw_offer, 'delta', g.delta, 'after', g.after, 'rev', g.rev) end
  from arena.games g where g.id = gid
$$;

-- Конец партии: рейтинг меняется ровно один раз
create or replace function arena.finish(gid uuid, res text, why text) returns void
language plpgsql set search_path = '' as $$
declare
  g arena.games; sw numeric; rw numeric; rb numeric; dw int := 0; db int := 0;
begin
  select * into g from arena.games where id = gid for update;
  if g.status <> 'active' then return; end if;
  sw := case res when '1-0' then 1 when '0-1' then 0 else 0.5 end;
  if g.rated and jsonb_array_length(g.moves) >= 2 then
    select coalesce((ratings ->> g.cat)::numeric, 300) into rw from arena.players where id = g.white;
    select coalesce((ratings ->> g.cat)::numeric, 300) into rb from arena.players where id = g.black;
    dw := arena.apply_result(g.white, g.cat, rb, sw);
    db := arena.apply_result(g.black, g.cat, rw, 1 - sw);
  end if;
  update arena.games set
    status = 'over', result = res, reason = why,
    clock_w = arena.clock_now(g, 'w'), clock_b = arena.clock_now(g, 'b'), last_ts = now(),
    draw_offer = null, rev = rev + 1,
    delta = jsonb_build_object('w', dw, 'b', db),
    after = jsonb_build_object(
      'w', (select round((ratings ->> g.cat)::numeric) from arena.players where id = g.white),
      'b', (select round((ratings ->> g.cat)::numeric) from arena.players where id = g.black))
  where id = gid;
end $$;

-- Проверка времени и брошенных партий (серверных таймеров нет — проверяем при каждом обращении)
create or replace function arena.settle(gid uuid) returns void
language plpgsql set search_path = '' as $$
declare
  g arena.games; n int; loser text; seen_w timestamptz; seen_b timestamptz;
begin
  if gid is null then return; end if;
  select * into g from arena.games where id = gid for update;
  if not found or g.status <> 'active' then return; end if;
  n := jsonb_array_length(g.moves);
  loser := null;
  if g.kind = 'chess' then
    if n >= 2 and arena.clock_now(g, g.turn) <= 0 then
      perform arena.finish(gid, case when g.turn = 'w' then '0-1' else '1-0' end, 'Время вышло'); return;
    elsif n < 2 and now() - g.last_ts > interval '60 seconds' then
      perform arena.finish(gid, case when g.turn = 'w' then '0-1' else '1-0' end, 'Партия прервана'); return;
    end if;
  elsif g.deadline is not null and g.deadline < now() then
    perform arena.finish(gid, case when g.turn = 'w' then '0-1' else '1-0' end, 'Время на ход вышло'); return;
  end if;
  select last_seen into seen_w from arena.players where id = g.white;
  select last_seen into seen_b from arena.players where id = g.black;
  if seen_w < now() - interval '90 seconds' and seen_w <= seen_b then loser := 'w';
  elsif seen_b < now() - interval '90 seconds' then loser := 'b';
  end if;
  if loser is not null then
    perform arena.finish(gid, case when loser = 'w' then '0-1' else '1-0' end,
      case when n < 2 then 'Партия прервана' else 'Соперник покинул партию' end);
  end if;
end $$;

create or replace function arena.start_game(a text, b text, k text, tc text, rated boolean) returns uuid
language plpgsql set search_path = '' as $$
declare
  w text; bl text; p int[]; gid uuid;
begin
  if random() < 0.5 then w := a; bl := b; else w := b; bl := a; end if;
  delete from arena.seeks where player_id in (a, b);
  delete from arena.rooms where host in (a, b);
  if k = 'nardy' then
    insert into arena.games (kind, white, black, tc, cat, rated, deadline)
    values ('nardy', w, bl, 'none', 'nardy', rated, now() + interval '120 seconds') returning id into gid;
  else
    p := coalesce(arena.tc_parts(tc), array[300, 0]);
    insert into arena.games (kind, white, black, tc, cat, rated, clock_w, clock_b, inc_ms)
    values ('chess', w, bl, tc, arena.cat_of(tc), rated, p[1] * 1000, p[1] * 1000, p[2] * 1000) returning id into gid;
  end if;
  return gid;
end $$;

create or replace function arena.friends_payload(pid text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('type', 'friends',
    'friends', coalesce((select jsonb_agg(arena.brief(f.b) || jsonb_build_object('online', arena.is_online(f.b), 'playing', arena.active_game(f.b) is not null) order by p.name)
                         from arena.friends f join arena.players p on p.id = f.b where f.a = pid), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(arena.brief(r.from_id) || jsonb_build_object('online', arena.is_online(r.from_id), 'playing', false))
                          from arena.requests r where r.to_id = pid), '[]'::jsonb))
$$;

-- ───────────── Единая точка входа для браузера ─────────────
create or replace function public.arena_call(p_id text, p_token text, p_type text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me arena.players;
  msgs jsonb := '[]'::jsonb;
  nm text; k text; v_tc text; v_rated boolean; gid uuid; g arena.games; c text; other_id text;
  v_code text; uci text; ply int; steps jsonb; offs int; v_cat text; v_key text; v_exists boolean;
  score numeric; opp numeric; d int; t_id text; ch arena.challenges; total int; rnk int;
begin
  if p_data is null then p_data := '{}'::jsonb; end if;
  if coalesce(p_id, '') !~ '^[A-Za-z0-9_-]{8,64}$' or coalesce(p_token, '') = '' then
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'authError', 'msg', 'Нет идентификатора игрока')));
  end if;

  -- Вход / смена ника
  if p_type = 'hello' then
    nm := regexp_replace(btrim(coalesce(p_data ->> 'name', '')), '\s+', ' ', 'g');
    if nm !~ '^[A-Za-z0-9А-Яа-яЁёЎўҚқҒғҲҳ_ -]{2,20}$' then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'authError', 'msg', 'Ник: 2–20 символов — буквы, цифры, _ или -')));
    end if;
    select * into me from arena.players where id = p_id for update;
    v_exists := found;
    if v_exists and me.token_hash <> md5(p_token) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'authError', 'msg', 'Неверный токен игрока')));
    end if;
    if exists (select 1 from arena.players where lower(name) = lower(nm) and id <> p_id) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'authError', 'code', 'taken', 'msg', format('Ник «%s» уже занят', nm))));
    end if;
    if v_exists then
      update arena.players set name = nm, last_seen = now() where id = p_id;
    else
      insert into arena.players (id, name, token_hash) values (p_id, nm, md5(p_token));
    end if;
    -- уборка старого
    delete from arena.notices where created < now() - interval '1 hour';
    delete from arena.challenges where created < now() - interval '2 minutes';
    delete from arena.rooms where created < now() - interval '1 day';
    delete from arena.seeks where player_id in (select id from arena.players where last_seen < now() - interval '1 minute');
    gid := arena.active_game(p_id);
    perform arena.settle(gid);
    msgs := jsonb_build_array(jsonb_build_object('type', 'me', 'player', arena.pub(p_id)), arena.friends_payload(p_id));
    gid := arena.active_game(p_id);
    if gid is not null then msgs := msgs || jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))); end if;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', msgs);
  end if;

  -- Остальные запросы — только для своего игрока
  select * into me from arena.players where id = p_id;
  if not found or me.token_hash <> md5(p_token) then
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'authError', 'msg', 'Войдите заново')));
  end if;
  update arena.players set last_seen = now() where id = p_id;

  if p_type = 'sync' then
    -- Состояние для опроса: текущая/наблюдаемая партия, ожидание соперника, уведомления
    gid := arena.active_game(p_id);
    perform arena.settle(gid);
    if p_data ? 'watch' and (p_data ->> 'watch') <> '' then
      select * into g from arena.games where id = (p_data ->> 'watch')::uuid and (white = p_id or black = p_id);
      if found then perform arena.settle(g.id); gid := g.id; end if;
    end if;
    if gid is null then gid := arena.active_game(p_id); end if;
    other_id := null;
    if gid is not null then
      select case when white = p_id then black else white end into other_id from arena.games where id = gid;
    end if;
    with popped as (delete from arena.notices where player_id = p_id returning id, payload)
      select coalesce(jsonb_agg(payload order by id), '[]'::jsonb) into msgs from popped;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', msgs,
      'game', case when gid is null then null else arena.state(gid) end,
      'oppSeenMs', case when other_id is null then null else (select arena.ms(now() - last_seen) from arena.players where id = other_id) end,
      'seeking', (select jsonb_build_object('kind', kind, 'tc', tc, 'rated', rated) from arena.seeks where player_id = p_id),
      'me', arena.pub(p_id));
  end if;

  if p_type = 'seek' then
    gid := arena.active_game(p_id);
    perform arena.settle(gid);
    gid := arena.active_game(p_id);
    if gid is not null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
    end if;
    k := case when p_data ->> 'kind' = 'nardy' then 'nardy' else 'chess' end;
    v_tc := case when k = 'nardy' then 'none' when arena.tc_parts(p_data ->> 'tc') is not null then p_data ->> 'tc' else '5+0' end;
    v_rated := coalesce((p_data ->> 'rated')::boolean, true);
    delete from arena.seeks where player_id = p_id;
    delete from arena.rooms where host = p_id;
    select s.player_id into other_id from arena.seeks s join arena.players p on p.id = s.player_id
     where s.kind = k and s.tc = v_tc and s.rated = v_rated and s.player_id <> p_id
       and p.last_seen > now() - interval '15 seconds'
       and arena.active_game(s.player_id) is null
     order by s.created limit 1 for update of s skip locked;
    if other_id is not null then
      gid := arena.start_game(other_id, p_id, k, v_tc, v_rated);
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
    end if;
    insert into arena.seeks (player_id, kind, tc, rated) values (p_id, k, v_tc, v_rated);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'seeking', 'tc', v_tc, 'rated', v_rated, 'kind', k)));
  end if;

  if p_type = 'cancel' then
    delete from arena.seeks where player_id = p_id;
    delete from arena.rooms where host = p_id;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'cancelled')));
  end if;

  if p_type = 'createRoom' then
    delete from arena.seeks where player_id = p_id;
    delete from arena.rooms where host = p_id;
    k := case when p_data ->> 'kind' = 'nardy' then 'nardy' else 'chess' end;
    v_tc := case when k = 'nardy' then 'none' when arena.tc_parts(p_data ->> 'tc') is not null then p_data ->> 'tc' else '10+0' end;
    loop
      v_code := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6));
      exit when not exists (select 1 from arena.rooms r where r.code = v_code);
    end loop;
    insert into arena.rooms (code, host, kind, tc) values (v_code, p_id, k, v_tc);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'room', 'code', v_code, 'tc', v_tc, 'kind', k)));
  end if;

  if p_type = 'joinRoom' then
    v_code := upper(coalesce(p_data ->> 'code', ''));
    select r.host, r.kind, r.tc into other_id, k, v_tc from arena.rooms r where r.code = v_code for update;
    if other_id is null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Комната не найдена или уже занята')));
    end if;
    if other_id = p_id then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'room', 'code', v_code, 'tc', v_tc, 'kind', k)));
    end if;
    perform arena.settle(arena.active_game(p_id));
    perform arena.settle(arena.active_game(other_id));
    if arena.active_game(p_id) is not null or arena.active_game(other_id) is not null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Игрок уже в партии')));
    end if;
    delete from arena.rooms r where r.code = v_code;
    gid := arena.start_game(other_id, p_id, k, v_tc, true);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
  end if;

  -- ── Действия в партии ──
  if p_type in ('move', 'nRoll', 'nTurn', 'resign', 'draw', 'declineDraw', 'claim', 'settle') then
    begin
      gid := (p_data ->> 'gameId')::uuid;
    exception when others then gid := null;
    end;
    perform arena.settle(gid);
    select * into g from arena.games where id = gid for update;
    if not found then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', '[]'::jsonb);
    end if;
    c := case when g.white = p_id then 'w' when g.black = p_id then 'b' else null end;
    if c is null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', '[]'::jsonb);
    end if;

    if g.status <> 'active' or p_type = 'settle' then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', case when g.status = 'active' then 'game' else 'over' end, 'game', arena.state(gid))));
    end if;

    if p_type = 'resign' then
      perform arena.finish(gid, case when c = 'w' then '0-1' else '1-0' end,
        case when jsonb_array_length(g.moves) < 2 then 'Партия прервана' else 'Сдался' end);

    elsif p_type = 'draw' and g.kind = 'chess' then
      if g.draw_offer is not null and g.draw_offer <> c then
        perform arena.finish(gid, '1/2-1/2', 'Ничья по соглашению');
      else
        update arena.games set draw_offer = c, rev = rev + 1 where id = gid;
        msgs := jsonb_build_array(jsonb_build_object('type', 'drawOffer', 'gameId', gid, 'from', c));
      end if;

    elsif p_type = 'declineDraw' then
      if g.draw_offer is not null then
        update arena.games set draw_offer = null, rev = rev + 1 where id = gid;
        msgs := jsonb_build_array(jsonb_build_object('type', 'drawOffer', 'gameId', gid, 'from', null));
      end if;

    elsif p_type = 'claim' and g.kind = 'chess' then
      -- Конец по правилам шахмат: мат признаёт только тот, кому его поставили; ничьи — любой
      if p_data ->> 'reason' = 'Мат' and g.turn = c then
        perform arena.finish(gid, case when c = 'w' then '0-1' else '1-0' end, 'Мат');
      elsif p_data ->> 'reason' in ('Пат', 'Недостаточно материала', 'Троекратное повторение', 'Правило 50 ходов') then
        perform arena.finish(gid, '1/2-1/2', p_data ->> 'reason');
      end if;

    elsif p_type = 'move' and g.kind = 'chess' then
      uci := coalesce(p_data ->> 'uci', '');
      ply := coalesce((p_data ->> 'ply')::int, jsonb_array_length(g.moves) + 1);
      if g.turn <> c or uci !~ '^[a-h][1-8][a-h][1-8][qrbn]?$' or ply <> jsonb_array_length(g.moves) + 1 then
        return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
      end if;
      if jsonb_array_length(g.moves) >= 2 then
        if arena.clock_now(g, c) <= 0 then
          perform arena.finish(gid, case when c = 'w' then '0-1' else '1-0' end, 'Время вышло');
          return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'over', 'game', arena.state(gid))));
        end if;
        if c = 'w' then
          update arena.games set clock_w = arena.clock_now(g, 'w') + inc_ms where id = gid;
        else
          update arena.games set clock_b = arena.clock_now(g, 'b') + inc_ms where id = gid;
        end if;
      end if;
      update arena.games set
        moves = moves || to_jsonb(uci), turn = case when c = 'w' then 'b' else 'w' end, last_ts = now(), rev = rev + 1,
        draw_offer = case when draw_offer is not null and draw_offer <> c then null else draw_offer end
      where id = gid;
      select * into g from arena.games where id = gid;
      msgs := jsonb_build_array(jsonb_build_object('type', 'move', 'gameId', gid, 'uci', uci, 'ply', jsonb_array_length(g.moves),
        'clock', jsonb_build_object('w', arena.clock_now(g, 'w'), 'b', arena.clock_now(g, 'b')), 'turn', g.turn));

    elsif p_type = 'nRoll' and g.kind = 'nardy' then
      if g.turn <> c or g.roll is not null then
        return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
      end if;
      update arena.games set roll = jsonb_build_array(1 + floor(random() * 6)::int, 1 + floor(random() * 6)::int), rev = rev + 1 where id = gid;
      msgs := jsonb_build_array(jsonb_build_object('type', 'nState', 'game', arena.state(gid),
        'event', jsonb_build_object('kind', 'roll', 'color', c, 'roll', (select roll from arena.games where id = gid))));

    elsif p_type = 'nTurn' and g.kind = 'nardy' then
      steps := coalesce(p_data -> 'steps', '[]'::jsonb);
      if g.turn <> c or g.roll is null or jsonb_typeof(steps) <> 'array' or jsonb_array_length(steps) > 4 then
        return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
      end if;
      select count(*) into offs from jsonb_array_elements(steps) s where s ->> 'to' = 'off';
      update arena.games set
        nlog = nlog || jsonb_build_array(jsonb_build_object('color', c, 'roll', g.roll, 'steps', steps)),
        moves = moves || to_jsonb(case when jsonb_array_length(steps) = 0 then 'pass'
                  else (select string_agg((s ->> 'from') || '>' || (s ->> 'to'), ' ') from jsonb_array_elements(steps) s) end),
        off_w = off_w + case when c = 'w' then offs else 0 end,
        off_b = off_b + case when c = 'b' then offs else 0 end,
        turn = case when c = 'w' then 'b' else 'w' end, roll = null, rev = rev + 1,
        deadline = now() + interval '120 seconds'
      where id = gid;
      select * into g from arena.games where id = gid;
      msgs := jsonb_build_array(jsonb_build_object('type', 'nState', 'game', arena.state(gid),
        'event', jsonb_build_object('kind', case when jsonb_array_length(steps) = 0 then 'pass' else 'turn' end, 'color', c,
          'roll', g.nlog -> -1 -> 'roll', 'steps', steps)));
      if (c = 'w' and g.off_w >= 15) or (c = 'b' and g.off_b >= 15) then
        update arena.games set mars = (case when c = 'w' then g.off_b else g.off_w end) = 0 where id = gid;
        perform arena.finish(gid, case when c = 'w' then '1-0' else '0-1' end,
          case when (case when c = 'w' then g.off_b else g.off_w end) = 0 then 'Марс — все шашки сняты' else 'Все шашки сняты' end);
      end if;
    end if;

    select * into g from arena.games where id = gid;
    if g.status <> 'active' then
      msgs := msgs || jsonb_build_array(jsonb_build_object('type', 'over', 'game', arena.state(gid)), jsonb_build_object('type', 'me', 'player', arena.pub(p_id)));
    end if;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', msgs);
  end if;

  -- ── Боты и практика (результат считается один раз по ключу) ──
  if p_type in ('botResult', 'puzzleResult') then
    v_key := left(coalesce(p_data ->> 'key', ''), 100);
    if v_key = '' then return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', '[]'::jsonb); end if;
    if p_type = 'botResult' then
      v_cat := p_data ->> 'cat';
      opp := greatest(100, least(3200, coalesce((p_data ->> 'elo')::numeric, 300)));
      score := coalesce((p_data ->> 'score')::numeric, 0);
      if score not in (0, 0.5, 1) then score := 0; end if;
    else
      v_cat := 'puzzle';
      opp := greatest(100, least(3000, coalesce((p_data ->> 'rating')::numeric, 800)));
      score := case when coalesce((p_data ->> 'solved')::boolean, false) then 1 else 0 end;
    end if;
    insert into arena.applied (player_id, key) values (p_id, v_key) on conflict do nothing;
    if not found or v_cat not in ('bullet', 'blitz', 'rapid', 'nardy', 'puzzle') then
      -- уже засчитано (или неизвестный режим): просто подтверждаем, чтобы клиент убрал из очереди
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(
        jsonb_build_object('type', case when p_type = 'botResult' then 'botApplied' else 'puzzleApplied' end, 'key', v_key, 'delta', 0)));
    end if;
    d := arena.apply_result(p_id, v_cat, opp, score);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(
      jsonb_build_object('type', case when p_type = 'botResult' then 'botApplied' else 'puzzleApplied' end, 'key', v_key, 'delta', d, 'cat', v_cat,
        'rating', (select round((ratings ->> v_cat)::numeric) from arena.players where id = p_id)),
      jsonb_build_object('type', 'me', 'player', arena.pub(p_id))));
  end if;

  if p_type = 'leaderboard' then
    v_cat := case when p_data ->> 'cat' in ('bullet', 'blitz', 'rapid', 'nardy', 'puzzle') then p_data ->> 'cat' else 'blitz' end;
    select count(*) into total from arena.players;
    select count(*) + 1 into rnk from arena.players where (ratings ->> v_cat)::numeric > (select (ratings ->> v_cat)::numeric from arena.players where id = p_id);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object(
      'type', 'leaderboard', 'cat', v_cat, 'total', total, 'rank', rnk,
      'online', (select count(*) from arena.players where last_seen > now() - interval '30 seconds'),
      'list', coalesce((select jsonb_agg(x order by (x ->> 'rating')::numeric desc) from (
        select jsonb_build_object('id', id, 'name', name, 'rating', round((ratings ->> v_cat)::numeric),
          'games', coalesce((stats -> v_cat ->> 'g')::int, 0), 'online', last_seen > now() - interval '30 seconds') as x
        from arena.players order by (ratings ->> v_cat)::numeric desc, created limit 100) t), '[]'::jsonb))));
  end if;

  -- ── Друзья ──
  if p_type = 'friendsList' then
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(arena.friends_payload(p_id)));
  end if;

  if p_type = 'friendAdd' then
    select id into t_id from arena.players where lower(name) = lower(btrim(coalesce(p_data ->> 'name', '')));
    if t_id is null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Игрок с таким ником не найден')));
    elsif t_id = p_id then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Нельзя добавить себя')));
    elsif exists (select 1 from arena.friends where a = p_id and b = t_id) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Уже в друзьях')));
    end if;
    if exists (select 1 from arena.requests where from_id = t_id and to_id = p_id) then
      p_type := 'friendAccept'; p_data := jsonb_build_object('id', t_id);
    else
      insert into arena.requests (from_id, to_id) values (p_id, t_id) on conflict do nothing;
      perform arena.notify(t_id, jsonb_build_object('type', 'notice', 'kind', 'friendRequest', 'from', arena.brief(p_id)));
      perform arena.notify(t_id, jsonb_build_object('type', 'friendsDirty'));
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(
        jsonb_build_object('type', 'notice', 'kind', 'info', 'msg', format('Заявка отправлена: %s', (select name from arena.players where id = t_id)))));
    end if;
  end if;

  if p_type = 'friendAccept' then
    t_id := p_data ->> 'id';
    if not exists (select 1 from arena.requests where from_id = t_id and to_id = p_id) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(arena.friends_payload(p_id)));
    end if;
    delete from arena.requests where (from_id = t_id and to_id = p_id) or (from_id = p_id and to_id = t_id);
    insert into arena.friends (a, b) values (p_id, t_id), (t_id, p_id) on conflict do nothing;
    perform arena.notify(t_id, jsonb_build_object('type', 'notice', 'kind', 'info', 'msg', format('%s принял(а) заявку в друзья', me.name)));
    perform arena.notify(t_id, jsonb_build_object('type', 'friendsDirty'));
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(arena.friends_payload(p_id)));
  end if;

  if p_type = 'friendDecline' then
    delete from arena.requests where from_id = p_data ->> 'id' and to_id = p_id;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(arena.friends_payload(p_id)));
  end if;

  if p_type = 'friendRemove' then
    t_id := p_data ->> 'id';
    delete from arena.friends where (a = p_id and b = t_id) or (a = t_id and b = p_id);
    perform arena.notify(t_id, jsonb_build_object('type', 'friendsDirty'));
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(arena.friends_payload(p_id)));
  end if;

  if p_type = 'challenge' then
    t_id := p_data ->> 'to';
    if not exists (select 1 from arena.friends where a = p_id and b = t_id) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Вызывать можно только друзей')));
    elsif not arena.is_online(t_id) then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Друг сейчас не в сети')));
    elsif arena.active_game(t_id) is not null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Друг сейчас играет')));
    end if;
    k := case when p_data ->> 'kind' = 'nardy' then 'nardy' else 'chess' end;
    v_tc := case when k = 'nardy' then 'none' when arena.tc_parts(p_data ->> 'tc') is not null then p_data ->> 'tc' else '10+0' end;
    v_code := substr(md5(random()::text || clock_timestamp()::text), 1, 8);
    insert into arena.challenges (id, from_id, to_id, kind, tc) values (v_code, p_id, t_id, k, v_tc);
    perform arena.notify(t_id, jsonb_build_object('type', 'challenge', 'id', v_code, 'from', arena.brief(p_id), 'tc', v_tc, 'kind', k,
      'cat', case when k = 'nardy' then 'nardy' else arena.cat_of(v_tc) end));
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'notice', 'kind', 'info',
      'msg', format('Вызов отправлен: %s · %s', (select name from arena.players where id = t_id), case when k = 'nardy' then 'нарды' else v_tc end))));
  end if;

  if p_type = 'challengeAnswer' then
    select * into ch from arena.challenges where id = p_data ->> 'id' and to_id = p_id and created > now() - interval '2 minutes' for update;
    if not found then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Вызов уже недействителен')));
    end if;
    delete from arena.challenges where id = ch.id;
    if not coalesce((p_data ->> 'accept')::boolean, false) then
      perform arena.notify(ch.from_id, jsonb_build_object('type', 'notice', 'kind', 'info', 'msg', format('%s отклонил(а) вызов', me.name)));
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', '[]'::jsonb);
    end if;
    perform arena.settle(arena.active_game(p_id));
    perform arena.settle(arena.active_game(ch.from_id));
    if not arena.is_online(ch.from_id) or arena.active_game(ch.from_id) is not null or arena.active_game(p_id) is not null then
      return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'error', 'msg', 'Сейчас начать партию нельзя')));
    end if;
    gid := arena.start_game(ch.from_id, p_id, ch.kind, ch.tc, true);
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'game', 'game', arena.state(gid))));
  end if;

  if p_type = 'deleteAccount' then
    for gid in select id from arena.games where status = 'active' and (white = p_id or black = p_id) loop
      perform arena.finish(gid, case when (select white from arena.games where id = gid) = p_id then '0-1' else '1-0' end, 'Соперник покинул партию');
    end loop;
    delete from arena.games where white = p_id or black = p_id;
    delete from arena.players where id = p_id;
    return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', jsonb_build_array(jsonb_build_object('type', 'deleted')));
  end if;

  return jsonb_build_object('now', arena.epoch_ms(now()), 'msgs', '[]'::jsonb);
end $$;

-- Доступ: браузер может вызывать только arena_call
revoke all on all functions in schema arena from public, anon, authenticated;
revoke all on function public.arena_call(text, text, text, jsonb) from public;
grant execute on function public.arena_call(text, text, text, jsonb) to anon, authenticated;

-- Обновить кеш API, чтобы функция сразу стала доступна
notify pgrst, 'reload schema';
