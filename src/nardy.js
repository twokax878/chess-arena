// Длинные нарды: лобби (бот / вдвоём / онлайн) и экран партии.
// Доска каждый раз полностью перерисовывается из состояния — картинка не может разойтись с позицией.
import * as R from './nardy-rules.js';
import { avatarSvg, svgUrl, playerAvatarUrl } from './avatars.js';
import { net, OFFLINE } from './net.js';
import { store } from './storage.js';
import { sfx } from './sound.js';
import { view, go, esc, sleep, setCleanup, markPlayedToday, toast, rulesBox } from './ui.js';

const BOT_AVATARS = {
  'n-novice': { bg: '#5b7fb0', skin: '#e9be98', hair: '#2a1d14', hairStyle: 'short', shirt: '#d9822b', mouth: 'grin' },
  'n-amateur': { bg: '#a05f8a', skin: '#f1c9a5', hair: '#3a2416', hairStyle: 'bob', shirt: '#2f7d6b', mouth: 'smile' },
  'n-master': { bg: '#6d5a3a', skin: '#d9a77f', hair: '#cfcac2', hairStyle: 'bald', beard: '#d9d4cc', cap: '#3b5a8a', shirt: '#7a3b2e', mouth: 'smirk' },
};
export const NBOTS = R.NARDY_BOTS.map((b) => ({ ...b, avatarUrl: svgUrl(avatarSvg(BOT_AVATARS[b.id])) }));
const COLOR_NAME = { w: 'Белые', b: 'Чёрные' };

// ───────────── Доска ─────────────
const PIP = {
  1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};
function dieSvg(v, used, rolling) {
  return `<svg class="die ${used ? 'used' : ''} ${rolling ? 'rolling' : ''}" viewBox="0 0 100 100" aria-label="${v}">
    <rect x="4" y="4" width="92" height="92" rx="18"/>${PIP[v].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9"/>`).join('')}</svg>`;
}

/**
 * opts: { viewer, mover, sources:Set(rel mover), sel (rel mover), targets: Map(viewerKey -> step), dice:[{v,used}], center: html }
 */
function boardHtml(s, opts) {
  const { viewer } = opts;
  const toViewer = (c, rel) => R.relOf(viewer, R.absOf(c, rel));
  const srcV = new Set([...(opts.sources || [])].map((r) => toViewer(opts.mover, r)));
  const selV = opts.sel != null ? toViewer(opts.mover, opts.sel) : null;
  const tgtV = new Set([...(opts.targets?.keys() || [])].filter((k) => k !== 'off'));
  const point = (vr) => {
    const abs = R.absOf(viewer, vr);
    const [w, b] = s.pts[abs];
    const color = w ? 'w' : b ? 'b' : null;
    const n = w || b;
    const shown = Math.min(n, 5);
    const chips = Array.from({ length: shown }, (_, i) => `<i class="nc ${color}">${i === shown - 1 && n > 5 ? n : ''}</i>`).join('');
    const top = vr >= 12;
    const cls = ['npt', top ? 'top' : 'bot', vr % 2 ? 'odd' : 'even'];
    if (srcV.has(vr)) cls.push('src');
    if (selV === vr) cls.push('sel');
    if (tgtV.has(vr)) cls.push('tgt');
    return `<button type="button" class="${cls.join(' ')}" data-v="${vr}" aria-label="Пункт ${vr + 1}${n ? `, ${n} ${color === 'w' ? 'белых' : 'чёрных'}` : ''}"><span class="tri"></span><span class="stack">${chips}</span></button>`;
  };
  const topRow = []; const botRow = [];
  for (let col = 0; col < 12; col++) {
    topRow.push(point(12 + col));
    botRow.push(point(11 - col));
    if (col === 5) { topRow.push('<span class="nbar"></span>'); botRow.push('<span class="nbar"></span>'); }
  }
  const opp = R.other(viewer);
  const offTgt = opts.targets?.has('off');
  return `<div class="nboard">
    <div class="nrow top">${topRow.join('')}</div>
    <div class="nmid">${opts.center || ''}</div>
    <div class="nrow bot">${botRow.join('')}</div>
    <div class="noff">
      <div class="tray opp"><b>${s.off[opp]}</b><span>${opp === 'w' ? 'белых' : 'чёрных'} снято</span></div>
      <button type="button" class="tray mine ${offTgt ? 'tgt' : ''}" data-v="off" ${offTgt ? '' : 'tabindex="-1"'}><b>${s.off[viewer]}</b><span>${offTgt ? 'Снять сюда' : `${viewer === 'w' ? 'белых' : 'чёрных'} снято`}</span></button>
    </div>
  </div>`;
}

// Последняя активная онлайн-партия в нарды (для кнопки «Вернуться»)
let activeNardy = null;
net.on('game', (m) => { if (m.game.kind === 'nardy') activeNardy = m.game.status === 'active' ? m.game : null; });
net.on('nState', (m) => { activeNardy = m.game.status === 'active' ? m.game : null; });
net.on('over', (m) => { if (m.game.kind === 'nardy') activeNardy = null; });

// ───────────── Лобби ─────────────
export function renderNardyLobby() {
  const subs = [];
  let seeking = false;
  const st = { bot: store.get('nardyBot', 'n-novice'), color: store.get('nardyColor', 'w') };
  view.innerHTML = `
  <main class="page nardy-lobby">
    <div class="section-head"><h1>Длинные нарды</h1><p>Бросайте кости и ведите все 15 шашек по кругу в свой дом. Бить шашки нельзя — побеждает тот, кто первым снимет все. Свой рейтинг: ★ ${net.rating('nardy')}.</p></div>
    ${rulesBox('nardy')}
    <div class="n-modes">
      <section class="side-card n-mode">
        <h2>🤖 Против бота</h2>
        <div class="n-bots">${NBOTS.map((b) => `<button class="n-bot ${b.id === st.bot ? 'on' : ''}" data-bot="${b.id}"><img src="${b.avatarUrl}" alt=""><b>${esc(b.name)}</b><span>${esc(b.title)} · ${b.elo}</span></button>`).join('')}</div>
        <div class="seg two">${['w', 'b'].map((c) => `<button data-color="${c}" class="${c === st.color ? 'on' : ''}">${c === 'w' ? '⚪ Белыми (ход первым)' : '⚫ Чёрными'}</button>`).join('')}</div>
        <button class="btn primary big" data-start="bot">Играть с ботом</button>
      </section>
      <section class="side-card n-mode">
        <h2>👥 Вдвоём на одном устройстве</h2>
        <p class="muted">Играйте с другом за одним телефоном или компьютером: бросайте кости по очереди. Доска поворачивается к тому, чей ход.</p>
        <label class="toggle-row small"><span>Поворачивать доску к игроку</span><input type="checkbox" class="rotate-toggle" ${store.get('nardyRotate', true) ? 'checked' : ''}><i class="switch"></i></label>
        <button class="btn primary big" data-start="local">Начать партию вдвоём</button>
      </section>
      <section class="side-card n-mode">
        <h2>🌐 Онлайн</h2>
        ${OFFLINE ? '<p class="muted">В демо-версии на GitHub онлайна нет — он работает в полной версии с сервером.</p>' : `
        <p class="muted">Нажмите — и сервер найдёт соперника. Рейтинговая партия, на ход 2 минуты.</p>
        <button class="resume-bar hidden" data-resume>⚡ У вас идёт партия в нарды — вернуться</button>
        <div class="n-seek"></div>
        <button class="btn primary big" data-seek>Найти соперника</button>
        <button class="btn ghost" data-room>🤝 Играть с другом по ссылке</button>`}
      </section>
    </div>
  </main>`;
  view.querySelectorAll('[data-bot]').forEach((b) => b.addEventListener('click', () => {
    st.bot = b.dataset.bot; store.set('nardyBot', st.bot);
    view.querySelectorAll('[data-bot]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  view.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
    st.color = b.dataset.color; store.set('nardyColor', st.color);
    view.querySelectorAll('[data-color]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  view.querySelector('.rotate-toggle').addEventListener('change', (e) => store.set('nardyRotate', e.target.checked));
  view.querySelector('[data-start="bot"]').addEventListener('click', () => go('nardyGame', { mode: 'bot', botId: st.bot, color: st.color }));
  view.querySelector('[data-start="local"]').addEventListener('click', () => go('nardyGame', { mode: 'local', rotate: store.get('nardyRotate', true) }));

  if (!OFFLINE) {
    const seekBox = view.querySelector('.n-seek');
    const seekBtn = view.querySelector('[data-seek]');
    const roomBtn = view.querySelector('[data-room]');
    const resume = view.querySelector('[data-resume]');
    resume.addEventListener('click', () => activeNardy && go('nardyGame', { mode: 'online', game: activeNardy }));
    const draw = (html = '') => {
      resume.classList.toggle('hidden', !activeNardy);
      seekBox.innerHTML = !net.connected ? '<div class="net-warn">Нет связи с сервером — переподключаемся…</div>' : html;
      seekBtn.disabled = !net.connected || seeking;
      roomBtn.disabled = !net.connected || seeking;
    };
    seekBtn.addEventListener('click', () => net.send('seek', { kind: 'nardy', rated: true }));
    roomBtn.addEventListener('click', () => net.send('createRoom', { kind: 'nardy' }));
    subs.push(net.on('seeking', (m) => {
      if (m.kind !== 'nardy') return;
      seeking = true;
      draw('<div class="searching"><span class="spinner"></span><div><b>Ищем соперника…</b></div><button class="btn ghost small" data-cancel>Отмена</button></div>');
      seekBox.querySelector('[data-cancel]').addEventListener('click', () => { net.send('cancel'); seeking = false; draw(); });
    }));
    subs.push(net.on('room', (m) => {
      if (m.kind !== 'nardy') return;
      seeking = true;
      const link = `${location.origin}${location.pathname}?room=${m.code}`;
      draw(`<div class="room-box"><b>Отправьте ссылку другу</b><div class="link-row"><input readonly value="${esc(link)}"><button class="btn primary small" data-copy>Копировать</button></div>
        <div class="searching small"><span class="spinner"></span><span>Ждём друга… Код: <b>${m.code}</b></span><button class="btn ghost small" data-cancel>Отмена</button></div></div>`);
      seekBox.querySelector('[data-copy]').addEventListener('click', (e) => { navigator.clipboard?.writeText(link).then(() => { e.target.textContent = 'Скопировано ✓'; }); });
      seekBox.querySelector('[data-cancel]').addEventListener('click', () => { net.send('cancel'); seeking = false; draw(); });
    }));
    subs.push(net.on('status', () => { if (!net.connected) seeking = false; draw(); }));
    draw();
  }
  setCleanup(() => { subs.forEach((u) => u()); if (seeking) net.send('cancel'); });
}

// ───────────── Партия ─────────────
export function renderNardyGame(arg = {}) {
  const mode = arg.mode || 'bot';
  const isOnline = mode === 'online';
  const subs = [];
  let alive = true;
  const bot = mode === 'bot' ? NBOTS.find((b) => b.id === arg.botId) || NBOTS[0] : null;
  const myName = net.name();
  const myId = net.identity().id;

  // общее состояние
  let s = R.initialState();
  let roll = null; // текущие кости
  let turns = []; let max = 0; let done = []; let base = null; let info = null; // base — позиция до начала хода
  let sel = null; let busy = false; let over = null; let rolling = false; let msg = '';
  let og = isOnline ? arg.game : null; // онлайн-состояние с сервера
  let me = mode === 'bot' ? (arg.color || 'w') : isOnline ? (og.white.id === myId ? 'w' : 'b') : null;
  const gid = `n${Date.now()}`;
  let turnsPlayed = 0;

  if (isOnline) { s = og.nst; roll = og.roll; }

  const names = () => {
    if (mode === 'bot') return { [me]: myName, [R.other(me)]: bot.name };
    if (isOnline) return { w: og.white.name, b: og.black.name };
    return { w: 'Игрок 1 (белые)', b: 'Игрок 2 (чёрные)' };
  };
  const avatars = () => {
    if (mode === 'bot') return { [me]: playerAvatarUrl(myName), [R.other(me)]: bot.avatarUrl };
    if (isOnline) return { w: playerAvatarUrl(og.white.name), b: playerAvatarUrl(og.black.name) };
    return { w: playerAvatarUrl('Игрок 1'), b: playerAvatarUrl('Игрок 2') };
  };
  const viewer = () => (mode === 'local' ? (arg.rotate ? s.turn : 'w') : me);
  const humanTurn = () => !over && (mode === 'local' || s.turn === me);

  view.innerHTML = `
  <main class="game nardy-game">
    <section class="play-area">
      <div class="player-strip top" data-strip="top"></div>
      <div class="nboard-wrap"></div>
      <div class="player-strip bottom" data-strip="bottom"></div>
    </section>
    <aside class="side">
      <div class="side-card">
        <div class="game-meta"><span class="pill">🎲 Длинные нарды</span><span class="pill ${mode === 'local' ? '' : 'accent'}">${mode === 'bot' ? `Бот · ${esc(bot.title)}` : isOnline ? (og.rated === false ? 'Онлайн' : 'Онлайн · рейтинговая') : 'Вдвоём на одном устройстве'}</span></div>
        <div class="n-status"></div>
        <div class="n-actions"></div>
        <div class="n-pips"></div>
        <details class="n-rules"><summary>Правила коротко</summary>
          <ul>
            <li>Все 15 шашек стартуют с «головы» и идут по кругу против часовой стрелки в дом (последняя четверть).</li>
            <li>На пункт, где стоит хоть одна шашка соперника, ходить нельзя. Бить шашки нельзя.</li>
            <li>С головы за ход можно снять одну шашку. Исключение — первый бросок 6-6, 4-4 или 3-3: тогда две.</li>
            <li>Дубль (одинаковые кости) играется 4 раза. Нужно использовать обе кости, если это возможно.</li>
            <li>Нельзя выстроить 6 своих пунктов подряд, если впереди нет ни одной шашки соперника.</li>
            <li>Когда все 15 шашек в доме — их можно снимать. Кто снял все первым — победил. Если соперник не снял ни одной — это «марс».</li>
          </ul>
        </details>
        <div class="game-btns">
          <button class="btn danger" data-act="resign">${mode === 'local' ? '✕ Закончить партию' : '⚑ Сдаться'}</button>
        </div>
      </div>
    </aside>
  </main>`;
  const wrap = view.querySelector('.nboard-wrap');
  const statusEl = view.querySelector('.n-status');
  const actionsEl = view.querySelector('.n-actions');

  function strip(c, pos) {
    const n = names(); const a = avatars();
    const active = !over && s.turn === c;
    let extra = '';
    if (isOnline) {
      const p = c === 'w' ? og.white : og.black;
      extra = ` · ★ ${p.ratings?.nardy ?? ''}`;
    }
    const timer = isOnline && active && og.deadline ? `<div class="clock ${active ? 'run' : ''}" data-deadline="${og.deadline}"></div>` : '';
    view.querySelector(`[data-strip="${pos}"]`).innerHTML = `
      <img src="${a[c]}" alt=""><div class="ps-info"><b>${esc(n[c])}${(mode === 'bot' || isOnline) && c === me ? ' (вы)' : ''}</b><span>${COLOR_NAME[c]}${extra} · снято ${s.off[c]}/15</span></div>
      <span class="turn-dot ${active ? 'on' : ''}">${active ? 'Ходит' : ''}</span>${timer}`;
  }

  function remainingDice() {
    if (!roll) return [];
    const all = roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [roll[0], roll[1]];
    const used = [...done.map((d) => d.die)];
    return all.map((v) => { const i = used.indexOf(v); if (i >= 0) { used.splice(i, 1); return { v, used: true }; } return { v, used: false }; });
  }

  function render() {
    if (!alive) return;
    const v = viewer();
    const mover = s.turn;
    let sources = new Set(); let targets = new Map();
    if (humanTurn() && roll && !busy && done.length < max) {
      const next = R.nextSteps(base, s.turn, roll, done, info);
      sources = new Set(next.map((x) => x.from));
      if (sel != null) {
        for (const x of next.filter((y) => y.from === sel)) {
          const k = x.to === 'off' ? 'off' : R.relOf(v, R.absOf(mover, x.to));
          const prev = targets.get(k);
          if (!prev || x.die < prev.die) targets.set(k, x);
        }
      }
    }
    const dice = remainingDice();
    const center = roll ? `<div class="dice">${dice.map((d) => dieSvg(d.v, d.used, rolling)).join('')}</div>` : `<div class="dice empty">${msg ? `<span>${esc(msg)}</span>` : ''}</div>`;
    wrap.innerHTML = boardHtml(s, { viewer: v, mover, sources, sel, targets, center });
    strip(R.other(v), 'top');
    strip(v, 'bottom');

    // статус и кнопки
    const n = names();
    let status = ''; let actions = '';
    if (over) {
      status = `<b>${over.title}</b><span>${esc(over.reason)}</span>`;
      actions = `<button class="btn primary big" data-a="again">${isOnline ? 'В лобби нард' : 'Сыграть ещё'}</button>`;
    } else if (!humanTurn()) {
      status = `<b>${esc(n[s.turn])} ${rolling ? 'бросает кости…' : 'ходит…'}</b><span>${msg ? esc(msg) : ''}</span>`;
    } else if (!roll) {
      status = `<b>${mode === 'local' ? `Ход: ${esc(n[s.turn])}` : 'Ваш ход'}</b><span>${msg ? esc(msg) : 'Бросьте кости'}</span>`;
      actions = '<button class="btn primary big roll-btn" data-a="roll">🎲 Бросить кости</button>';
    } else if (max === 0) {
      status = '<b>Нет ходов</b><span>Ни одна шашка не может пойти — ход переходит</span>';
    } else {
      const left = max - done.length;
      status = left > 0
        ? `<b>${mode === 'local' ? esc(n[s.turn]) : 'Ваш ход'}: ${roll.join(' и ')}</b><span>${sel == null ? 'Нажмите на шашку, которой хотите пойти' : 'Выберите пункт, куда идти'} · осталось ходов: ${left}</span>`
        : '<b>Все кости сыграны</b><span>Подтвердите ход или отмените, чтобы переиграть</span>';
      actions = `${left === 0 ? '<button class="btn primary big" data-a="confirm">✓ Готово</button>' : ''}
        <button class="btn ghost" data-a="undo" ${done.length ? '' : 'disabled'}>↶ Отменить ход</button>`;
    }
    statusEl.innerHTML = status;
    actionsEl.innerHTML = actions;
    const pv = viewer();
    view.querySelector('.n-pips').innerHTML = `<span>Пипсы: <b>${esc(n[pv])}</b> ${R.pips(s, pv)}</span><span><b>${esc(n[R.other(pv)])}</b> ${R.pips(s, R.other(pv))}</span>`;
    tickTimer();
  }

  function tickTimer() {
    const el = view.querySelector('[data-deadline]');
    if (!el) return;
    const left = Math.max(0, +el.dataset.deadline - Date.now());
    el.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    el.classList.toggle('low', left < 20000);
  }

  // ── броски и ходы ──
  async function animateRoll(r) {
    rolling = true; roll = r; sfx.dice(); render();
    await sleep(550);
    rolling = false;
  }

  function startMoving() {
    info = R.enumerate(s, s.turn, roll);
    turns = info.turns; max = info.max; done = []; base = s; sel = null;
  }

  async function localRoll() {
    if (busy) return;
    busy = true; msg = '';
    await animateRoll(R.rollDice());
    busy = false;
    startMoving();
    render();
    if (max === 0) { await sleep(1400); if (alive) passTurn(); }
  }

  function passTurn() {
    msg = `${names()[s.turn]}: нет ходов на ${roll.join('-')}`;
    s = R.endTurn(base || s, s.turn);
    roll = null; turns = []; max = 0; done = []; sel = null;
    render();
    afterTurn();
  }

  function onPoint(vk) {
    if (!humanTurn() || !roll || busy || done.length >= max) return;
    const v = viewer(); const mover = s.turn;
    const next = R.nextSteps(base, s.turn, roll, done, info);
    if (vk !== 'off') {
      const rel = R.relOf(mover, R.absOf(v, +vk));
      if (next.some((x) => x.from === rel) && sel !== rel) {
        // если выбранная шашка может пойти сюда — это ход, иначе смена выбора
        const asTarget = sel != null && next.find((x) => x.from === sel && x.to === rel);
        if (!asTarget) { sel = rel; render(); return; }
      }
      if (sel != null) {
        const cand = next.filter((x) => x.from === sel && x.to === rel).sort((a, b) => a.die - b.die)[0];
        if (cand) return doStep(cand);
      }
      if (sel === rel) { sel = null; render(); }
      return;
    }
    if (sel == null) return;
    const cand = next.filter((x) => x.from === sel && x.to === 'off').sort((a, b) => a.die - b.die)[0];
    if (cand) doStep(cand);
  }

  function doStep(step) {
    s = R.applyStep(s, s.turn, step);
    done.push(step);
    sel = null;
    sfx.move();
    // если у той же шашки есть следующий шаг — сразу выбираем её
    const next = R.nextSteps(base, s.turn, roll, done, info);
    if (step.to !== 'off' && next.some((x) => x.from === step.to)) sel = step.to;
    render();
  }

  function undo() {
    if (!base) return;
    s = base; done = []; sel = null; render();
  }

  function confirm() {
    if (done.length !== max) return;
    if (isOnline) {
      busy = true;
      net.send('nTurn', { gameId: og.id, steps: done });
      render();
      return;
    }
    const c = s.turn;
    s = R.endTurn(s, c);
    turnsPlayed++;
    roll = null; turns = []; max = 0; done = []; base = null; msg = '';
    const w = R.winner(s);
    if (w) return finishLocal(w);
    render();
    afterTurn();
  }

  function afterTurn() {
    if (mode === 'bot' && s.turn !== me && !over) botTurn();
  }

  async function botTurn() {
    busy = true;
    await sleep(400);
    if (!alive) return;
    await animateRoll(R.rollDice());
    if (!alive) return;
    const c = s.turn;
    base = s;
    const seq = R.chooseTurn(s, c, roll, bot.level);
    if (!seq.length) {
      msg = `${bot.name}: нет ходов на ${roll.join('-')}`;
      render(); await sleep(1200);
      if (!alive) return;
      s = R.endTurn(s, c); roll = null; base = null; busy = false; render(); return;
    }
    for (const step of seq) {
      await sleep(420);
      if (!alive) return;
      s = R.applyStep(s, c, step);
      done.push(step);
      sfx.move();
      render();
    }
    await sleep(450);
    if (!alive) return;
    s = R.endTurn(s, c); roll = null; done = []; base = null; busy = false; msg = '';
    const w = R.winner(s);
    if (w) return finishLocal(w);
    render();
  }

  function finishLocal(w, resigned = false) {
    const mars = !resigned && R.isMars(s, w);
    const n = names();
    let delta = 0; let after = null;
    if (mode === 'bot') {
      const win = w === me;
      if (turnsPlayed >= 2) {
        const before = net.rating('nardy');
        delta = net.reportBot(gid, bot.elo, win ? 1 : 0, 'nardy');
        after = Math.max(100, before + delta);
      }
      markPlayedToday();
      over = { title: win ? 'Победа!' : 'Поражение', reason: resigned ? 'Вы сдались' : mars ? 'Марс! Соперник не снял ни одной шашки' : 'Все шашки сняты', win };
      (win ? sfx.end : sfx.lose)();
    } else {
      over = { title: `Победили ${w === 'w' ? 'белые' : 'чёрные'}!`, reason: `${n[w]}${mars ? ' — марс!' : ''}`, win: true };
      sfx.end();
    }
    busy = false; roll = null;
    render();
    showModal({ ...over, delta, after, mars });
  }

  function showModal({ title, reason, win, delta, after, mars }) {
    if (!alive) return;
    const m = document.createElement('div');
    m.className = 'modal-back';
    m.innerHTML = `<div class="modal ${win ? 'win' : 'loss'}">
      <div class="modal-dice">${dieSvg(6)}${dieSvg(6)}</div>
      <h2>${esc(title)}</h2>
      <p class="modal-reason">${esc(reason)}</p>
      ${mars ? '<p class="modal-trophy"><b>Марс</b> — победа с двойным перевесом</p>' : ''}
      ${delta ? `<p class="modal-delta ${delta > 0 ? 'up' : 'down'}">Нарды: ${delta > 0 ? '+' : ''}${delta}${after != null ? ` → ★ ${after}` : ''}</p>` : ''}
      <div class="modal-btns">
        <button class="btn primary big" data-m="again">${isOnline ? 'Новая партия' : 'Сыграть ещё'}</button>
        <button class="btn link" data-m="close">Посмотреть доску</button>
      </div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-m]')?.dataset.m;
      if (!a && e.target !== m) return;
      m.remove();
      if (a === 'again') again();
    });
  }
  const again = () => (isOnline ? go('nardy') : go('nardyGame', { ...arg }));

  // ── онлайн ──
  async function applyServer(game, event) {
    const prev = s;
    og = game;
    if (event?.kind === 'turn' && event.color !== me) {
      // анимируем ходы соперника
      busy = true;
      roll = event.roll; s = prev; done = []; render();
      for (const step of event.steps) {
        await sleep(380);
        if (!alive) return;
        s = R.applyStep(s, event.color, step); done.push(step); sfx.move(); render();
      }
      await sleep(350);
    }
    if (event?.kind === 'roll' && event.color !== me) { await animateRoll(event.roll); }
    if (event?.kind === 'roll' && event.color === me) { await animateRoll(event.roll); }
    if (event?.kind === 'pass') {
      msg = `${event.color === me ? 'У вас' : 'У соперника'} нет ходов на ${event.roll.join('-')}`;
      roll = event.roll; render(); await sleep(1200);
    }
    if (!alive) return;
    busy = false;
    s = game.nst; roll = game.roll; done = []; sel = null; base = null;
    if (roll && s.turn === me) { startMoving(); } else { turns = []; max = 0; }
    if (event?.kind !== 'pass') msg = '';
    render();
  }

  if (isOnline) {
    if (roll && s.turn === me) startMoving();
    // события сервера обрабатываем строго по очереди: анимация хода не пересекается со следующим событием
    let queue = Promise.resolve();
    const enqueue = (fn) => { queue = queue.then(fn).catch((e) => console.error(e)); };
    subs.push(net.on('nState', (m) => { if (m.game.id === og.id) enqueue(() => applyServer(m.game, m.event)); }));
    subs.push(net.on('game', (m) => { if (m.game.id === og.id && m.game.status === 'active') enqueue(() => applyServer(m.game, null)); }));
    subs.push(net.on('over', (m) => { if (m.game.id === og.id) enqueue(() => onOver(m)); }));
    function onOver(m) {
      if (!alive) return;
      og = m.game; s = m.game.nst;
      const w = m.game.result === '1-0' ? 'w' : 'b';
      const win = w === me;
      over = { title: win ? 'Победа!' : 'Поражение', reason: m.game.reason, win };
      busy = false; roll = null;
      markPlayedToday();
      (win ? sfx.end : sfx.lose)();
      render();
      const aborted = m.game.moves.length < 2;
      showModal({ ...over, delta: aborted ? 0 : (m.game.delta?.[me] ?? 0), after: m.game.after?.[me] ?? null, mars: m.game.mars });
    }
    subs.push(net.on('oppStatus', (m) => { toast(m.connected ? 'Соперник вернулся' : 'Соперник отключился — ждём до минуты'); }));
  }

  // ── события ──
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (b) onPoint(b.dataset.v);
  });
  actionsEl.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'roll') {
      if (isOnline) { busy = true; render(); net.send('nRoll', { gameId: og.id }); } else localRoll();
    } else if (a === 'confirm') confirm();
    else if (a === 'undo') undo();
    else if (a === 'again') again();
  });
  view.querySelector('[data-act="resign"]').addEventListener('click', (e) => {
    if (over) { again(); return; }
    const btn = e.currentTarget;
    if (!btn.dataset.confirm) {
      btn.dataset.confirm = '1'; btn.textContent = mode === 'local' ? 'Точно закончить?' : 'Точно сдаться?';
      setTimeout(() => { if (!over) { delete btn.dataset.confirm; btn.textContent = mode === 'local' ? '✕ Закончить партию' : '⚑ Сдаться'; } }, 3000);
      return;
    }
    if (isOnline) { net.send('resign', { gameId: og.id }); return; }
    if (mode === 'local') { go('nardy'); return; }
    finishLocal(R.other(me), true);
  });

  const timer = setInterval(tickTimer, 500);
  setCleanup(() => { alive = false; clearInterval(timer); subs.forEach((u) => u()); });
  render();
  if (mode === 'bot' && s.turn !== me) afterTurn();
}
