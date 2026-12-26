// Друзья, мировой рейтинг и турниры.
import { net } from './net.js';
import { store } from './storage.js';
import { playerAvatarUrl } from './avatars.js';
import { view, go, esc, setCleanup, TC_GROUPS, tcLabel, CAT_LABEL, CAT_ICON, toast } from './ui.js';

const offline = () => (net.connected ? '' : '<div class="net-warn">Нет связи с сервером — переподключаемся…</div>');

// ───────────── Друзья ─────────────
export function renderFriends() {
  let data = { friends: [], requests: [] };
  const subs = [];
  view.innerHTML = `
  <main class="page">
    <div class="section-head"><h1>Друзья</h1><p>Добавляйте друзей по нику, смотрите, кто в сети, и вызывайте на партию.</p></div>
    <div class="net-slot"></div>
    <form class="add-friend side-card">
      <label for="fr-nick"><b>Добавить друга</b></label>
      <div class="nick-row"><input id="fr-nick" maxlength="20" placeholder="Ник игрока" autocomplete="off"><button class="btn primary">Отправить заявку</button></div>
      <p class="muted small">Ваш ник: <b>${esc(net.name())}</b> — скажите его другу, чтобы он добавил вас.</p>
    </form>
    <div class="fr-requests"></div>
    <div class="fr-list"></div>
  </main>`;
  const form = view.querySelector('.add-friend');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = form.querySelector('input');
    if (inp.value.trim().length < 2) return;
    net.send('friendAdd', { name: inp.value.trim() });
    inp.value = '';
  });

  function draw() {
    view.querySelector('.net-slot').innerHTML = offline();
    const req = view.querySelector('.fr-requests');
    req.innerHTML = data.requests.length ? `<h2 class="sub-h">Заявки в друзья <span class="count">${data.requests.length}</span></h2>
      <div class="people">${data.requests.map((p) => `<div class="person">
        <img src="${playerAvatarUrl(p.name)}" alt=""><div class="pp-main"><b>${esc(p.name)}</b><span>⚡ ${p.ratings.blitz} · ⏱ ${p.ratings.rapid}</span></div>
        <button class="btn primary small" data-acc="${p.id}">Принять</button><button class="btn ghost small" data-dec="${p.id}">Отклонить</button>
      </div>`).join('')}</div>` : '';
    const list = view.querySelector('.fr-list');
    const sorted = [...data.friends].sort((a, b) => b.online - a.online);
    list.innerHTML = `<h2 class="sub-h">Мои друзья <span class="count">${data.friends.length}</span></h2>
      ${sorted.length ? `<div class="people">${sorted.map((p) => `<div class="person ${p.online ? 'is-online' : ''}">
        <span class="ava-wrap"><img src="${playerAvatarUrl(p.name)}" alt=""><i class="net-dot ${p.online ? 'on' : ''}"></i></span>
        <div class="pp-main"><b>${esc(p.name)}</b><span>${p.playing ? '♟ играет' : p.online ? 'в сети' : 'не в сети'} · 🚀 ${p.ratings.bullet} · ⚡ ${p.ratings.blitz} · ⏱ ${p.ratings.rapid}</span></div>
        <div class="challenge-wrap">
          <button class="btn primary small" data-ch="${p.id}" ${!p.online || p.playing ? 'disabled' : ''}>⚔ Вызвать</button>
        </div>
        <button class="icon-btn" data-rm="${p.id}" title="Удалить из друзей" aria-label="Удалить из друзей">✕</button>
      </div>`).join('')}</div>` : '<div class="empty-state"><p>Пока нет друзей. Добавьте кого-нибудь по нику!</p></div>'}`;
    view.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => net.send('friendAccept', { id: b.dataset.acc })));
    view.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => net.send('friendDecline', { id: b.dataset.dec })));
    view.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.sure) net.send('friendRemove', { id: b.dataset.rm });
      else { b.dataset.sure = '1'; b.textContent = 'Удалить?'; b.classList.add('warn'); }
    }));
    view.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', () => openChallenge(b)));
  }

  function openChallenge(btn) {
    document.querySelectorAll('.ch-pop').forEach((x) => x.remove());
    const pop = document.createElement('div');
    pop.className = 'ch-pop';
    let tc = store.get('challengeTc', '10+0');
    pop.innerHTML = `${TC_GROUPS.map((g) => `<div class="tc-label">${g.icon} ${g.label}</div><div class="tc-row">${g.items.map(([v, n]) => `<button class="tc-chip ${v === tc ? 'on' : ''}" data-v="${v}">${n}</button>`).join('')}</div>`).join('')}
      <button class="btn primary" data-send>Отправить вызов</button>`;
    btn.parentElement.appendChild(pop);
    pop.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => {
      tc = b.dataset.v; store.set('challengeTc', tc);
      pop.querySelectorAll('[data-v]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    pop.querySelector('[data-send]').addEventListener('click', () => { net.send('challenge', { to: btn.dataset.ch, tc }); pop.remove(); });
  }

  subs.push(net.on('friends', (m) => { data = m; draw(); }));
  subs.push(net.on('status', draw));
  setCleanup(() => subs.forEach((u) => u()));
  draw();
  net.send('friendsList');
}

// ───────────── Мировой рейтинг ─────────────
export function renderRating(arg = {}) {
  let cat = arg.cat || store.get('ratingCat', 'blitz');
  const subs = [];
  view.innerHTML = `
  <main class="page">
    <div class="section-head"><h1>Мировой рейтинг</h1><p>Все игроки арены по очкам. У каждого режима — своя таблица.</p></div>
    <div class="net-slot"></div>
    <div class="seg five">${['bullet', 'blitz', 'rapid', 'nardy', 'puzzle'].map((c) => `<button data-cat="${c}" class="${c === cat ? 'on' : ''}">${CAT_ICON[c]} ${CAT_LABEL[c]}</button>`).join('')}</div>
    <div class="my-rank side-card"></div>
    <div class="lb-table"></div>
  </main>`;
  function load() {
    view.querySelector('.net-slot').innerHTML = offline();
    view.querySelector('.lb-table').innerHTML = '<p class="muted">Загружаем…</p>';
    net.send('leaderboard', { cat });
  }
  view.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    cat = b.dataset.cat; store.set('ratingCat', cat);
    view.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
    load();
  }));
  subs.push(net.on('leaderboard', (m) => {
    if (m.cat !== cat) return;
    const myId = net.identity().id;
    view.querySelector('.my-rank').innerHTML = `
      <img src="${playerAvatarUrl(net.name())}" alt="">
      <div><span class="muted">${CAT_ICON[cat]} ${CAT_LABEL[cat]} · ваше место</span><b class="rank-num">${m.rank ? `#${m.rank}` : '—'}</b><span class="muted">из ${m.total} игроков</span></div>
      <div class="mr-rating"><span class="muted">Рейтинг</span><b>★ ${net.rating(cat)}</b></div>`;
    view.querySelector('.lb-table').innerHTML = m.list.length ? `<ol class="lb-list big">${m.list.map((p, i) => `
      <li class="${p.id === myId ? 'me' : ''}"><span class="lb-pos">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
        <span class="ava-wrap"><img src="${playerAvatarUrl(p.name)}" alt="">${p.online ? '<i class="net-dot on"></i>' : ''}</span>
        <span class="lb-name">${esc(p.name)}${p.id === myId ? ' <em>(вы)</em>' : ''}</span><span class="lb-games">${p.games} ${cat === 'puzzle' ? 'задач' : 'партий'}</span><b>${p.rating}</b></li>`).join('')}</ol>`
      : '<p class="muted">Пока пусто.</p>';
  }));
  subs.push(net.on('me', load));
  setCleanup(() => subs.forEach((u) => u()));
  load();
}

// ───────────── Турниры ─────────────
export function renderTourneys() {
  let list = [];
  let open = store.get('openTourney', null);
  const subs = [];
  view.innerHTML = `
  <main class="page">
    <div class="section-head"><h1>Турниры</h1><p>Арены идут по кругу: пуля, блиц и рапид. Присоединяйтесь — сервер сам подбирает соперников, пока идёт турнир. Победа — 2 очка, ничья — 1.</p></div>
    <div class="net-slot"></div>
    <div class="t-grid"></div>
    <div class="t-standings"></div>
  </main>`;
  const left = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function draw() {
    view.querySelector('.net-slot').innerHTML = offline();
    const now = Date.now();
    view.querySelector('.t-grid').innerHTML = list.filter((t) => t.status !== 'finished' || t.id === open).map((t) => `
      <div class="t-card ${t.cat} ${t.status} ${t.id === open ? 'open' : ''}" data-open="${t.id}">
        <div class="t-top"><span class="t-icon">${CAT_ICON[t.cat]}</span><div><b>${esc(t.name)}</b><span>${esc(tcLabel(t.tc))}</span></div></div>
        <div class="t-status">${t.status === 'upcoming' ? `Старт через <b data-cd="${t.startsAt}">${left(t.startsAt - now)}</b>` : t.status === 'running' ? `<i class="live"></i>Идёт · осталось <b data-cd="${t.endsAt}">${left(t.endsAt - now)}</b>` : 'Завершён'}</div>
        <div class="t-foot"><span>👥 ${t.count}</span>
          ${t.status === 'finished' ? '' : t.joined ? `<button class="btn ghost small" data-leave="${t.id}">Выйти</button>` : `<button class="btn primary small" data-join="${t.id}">Участвовать</button>`}
        </div>
        ${t.joined && t.status === 'running' ? '<div class="t-wait"><span class="spinner"></span>Подбираем соперника…</div>' : ''}
        ${t.joined && t.status === 'upcoming' ? '<div class="t-wait">Вы в списке. Ждём начала!</div>' : ''}
      </div>`).join('') || '<p class="muted">Загружаем турниры…</p>';
    const t = list.find((x) => x.id === open) || list[0];
    view.querySelector('.t-standings').innerHTML = t ? `<h2 class="sub-h">${esc(t.name)} — таблица</h2>
      ${t.standings.length ? `<ol class="lb-list big">${t.standings.map((s, i) => `<li class="${s.id === net.identity().id ? 'me' : ''}">
        <span class="lb-pos">${i < 3 && s.games ? ['🥇', '🥈', '🥉'][i] : i + 1}</span><img src="${playerAvatarUrl(s.name)}" alt="">
        <span class="lb-name">${esc(s.name)} ${s.playing ? '<em>♟ играет</em>' : ''}</span>
        <span class="t-res">${s.results.map((r) => `<i class="r-${r}">${r === 'W' ? '1' : r === 'D' ? '½' : '0'}</i>`).join('')}</span>
        <b>${s.score}</b></li>`).join('')}</ol>` : '<p class="muted">Участников пока нет — станьте первым!</p>'}` : '';
    view.querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); open = b.dataset.join; store.set('openTourney', open); net.send('tourneyJoin', { id: b.dataset.join }); }));
    view.querySelectorAll('[data-leave]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); net.send('tourneyLeave', { id: b.dataset.leave }); }));
    view.querySelectorAll('[data-open]').forEach((c) => c.addEventListener('click', () => { open = c.dataset.open; store.set('openTourney', open); draw(); }));
  }
  let lastJson = '';
  subs.push(net.on('tourneys', (m) => {
    const j = JSON.stringify(m.list.map((t) => ({ ...t, standings: t.standings })));
    if (j === lastJson) return;
    lastJson = j; list = m.list; draw();
  }));
  subs.push(net.on('me', () => net.send('tourneyList')));
  const poll = setInterval(() => net.send('tourneyList'), 3000);
  const tick = setInterval(() => view.querySelectorAll('[data-cd]').forEach((el) => { el.textContent = left(+el.dataset.cd - Date.now()); }), 1000);
  setCleanup(() => { subs.forEach((u) => u()); clearInterval(poll); clearInterval(tick); });
  draw();
  net.send('tourneyList');
}

// Глобальные уведомления: вызовы, заявки, итоги турниров
export function initNotifications() {
  net.on('challenge', (m) => toast(`<b>⚔ ${esc(m.from.name)}</b> вызывает вас на партию · ${esc(tcLabel(m.tc))}`, {
    timeout: 60000,
    actions: [
      { label: 'Принять', primary: true, onClick: () => net.send('challengeAnswer', { id: m.id, accept: true }) },
      { label: 'Отклонить', onClick: () => net.send('challengeAnswer', { id: m.id, accept: false }) },
    ],
  }));
  net.on('notice', (m) => {
    if (m.kind === 'friendRequest') {
      toast(`<b>👋 ${esc(m.from.name)}</b> хочет добавить вас в друзья`, {
        timeout: 15000,
        actions: [{ label: 'Принять', primary: true, onClick: () => net.send('friendAccept', { id: m.from.id }) }, { label: 'Позже' }],
      });
    } else toast(esc(m.msg));
  });
  net.on('error', (m) => toast(`⚠ ${esc(m.msg)}`));
  net.on('tourneyOver', (m) => toast(`🏆 «${esc(m.name)}» завершён${m.winner ? `. Победитель: <b>${esc(m.winner)}</b>` : ''}`, { timeout: 10000, actions: [{ label: 'Таблица', onClick: () => go('tourneys') }] }));
}
