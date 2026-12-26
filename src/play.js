// Выбор бота / тренера и панель настройки партии (цвет, время, рейтинг).
import { BOTS, COACHES, getBot, getCoach } from './bots.js';
import { trophySvg, svgUrl } from './avatars.js';
import { pieceUrl } from './pieces.js';
import { store } from './storage.js';
import { net } from './net.js';
import { view, go, esc, tcPanelHtml, bindTcPanel, catOf, CAT_LABEL, rulesBox } from './ui.js';

function colorPick(selected) {
  return `<div class="color-pick" role="radiogroup" aria-label="Цвет фигур">
    ${[['w', 'Белые'], ['r', 'Случайно'], ['b', 'Чёрные']].map(([v, n]) => `
      <button type="button" role="radio" aria-checked="${selected === v}" data-color="${v}" class="${selected === v ? 'on' : ''}">
        <span class="cp-icon cp-${v}" ${v !== 'r' ? `style="background-image:${pieceUrl(v, 'k')}"` : ''}>${v === 'r' ? '?' : ''}</span>${n}
      </button>`).join('')}
  </div>`;
}
function bindColor(root, st) {
  root.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
    st.color = b.dataset.color; store.set('lastColor', st.color);
    root.querySelectorAll('[data-color]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
  }));
}
const pickColor = (c) => (c === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : c);

// ───────────── Боты ─────────────
export function renderBots() {
  const trophies = store.trophies();
  const st = { bot: store.get('lastBot', 'timur'), color: store.get('lastColor', 'w'), tc: store.get('botTc', '10+0'), rated: store.get('botRated', true) };
  view.innerHTML = `
  <main class="lobby">
    <section class="bot-list">
      <div class="section-head">
        <h1>Игра с ботами</h1>
        <p>Десять соперников — от школьника до чемпиона. Победи каждого и собери все кубки. Рейтинговые партии меняют ваш рейтинг в выбранном режиме.</p>
        <button class="btn ghost local-btn" data-local>👥 Играть вдвоём на одном устройстве</button>
      </div>
      <div class="bot-grid">
        ${BOTS.map((b) => `
          <button class="bot-card ${b.id === st.bot ? 'active' : ''} tier-${b.tier}" data-bot="${b.id}">
            <img class="bot-ava" src="${b.avatarUrl}" alt="">
            <span class="bot-meta">
              <span class="bot-lvl">Уровень ${b.level}</span>
              <span class="bot-name">${esc(b.name)}</span>
              <span class="bot-title">${esc(b.title)} · ${b.elo}</span>
            </span>
            <img class="bot-cup ${trophies[b.id] ? 'won' : ''}" src="${svgUrl(trophySvg(b.tier, !!trophies[b.id]))}" alt="${trophies[b.id] ? 'Кубок получен' : 'Кубок не получен'}">
          </button>`).join('')}
      </div>
    </section>
    <aside class="bot-detail"></aside>
  </main>`;
  const detail = view.querySelector('.bot-detail');
  view.querySelector('[data-local]').addEventListener('click', () => go('localChess', { tc: st.tc }));
  function drawDetail() {
    const bot = getBot(st.bot);
    const won = !!trophies[bot.id];
    detail.innerHTML = `<div class="detail-card setup-card tier-${bot.tier}">
      <div class="detail-top">
        <img class="detail-ava" src="${bot.avatarUrl}" alt="">
        <div>
          <div class="detail-lvl">Уровень ${bot.level} из 10</div>
          <h2>${esc(bot.name)}</h2>
          <div class="detail-title">${esc(bot.title)} · рейтинг ≈ ${bot.elo}</div>
        </div>
      </div>
      <div class="bubble">«${esc(bot.hello)}»</div>
      <div class="cup-row ${won ? 'won' : ''}">
        <img src="${svgUrl(trophySvg(bot.tier, won))}" alt="">
        <div><b>${esc(bot.cup)}</b><span>${won ? 'Получен! Можно защитить титул.' : 'Победи, чтобы получить кубок'}</span></div>
      </div>
      ${colorPick(st.color)}
      ${tcPanelHtml({ tc: st.tc, rated: st.rated, allowNone: true })}
      ${rulesBox('chess')}
      <button class="btn primary big start-btn">Начать игру</button>
      <p class="setup-note"></p>
    </div>`;
    bindColor(detail, st);
    const note = () => {
      detail.querySelector('.setup-note').textContent = st.rated
        ? `Рейтинговая: ${CAT_LABEL[st.tc === 'none' ? 'rapid' : catOf(st.tc)]} · сейчас ★ ${net.rating(st.tc === 'none' ? 'rapid' : catOf(st.tc))}. Отмена ходов недоступна.`
        : 'Товарищеская партия: рейтинг не меняется, можно отменять ходы.';
    };
    bindTcPanel(detail, st, () => { store.set('botTc', st.tc); store.set('botRated', st.rated); note(); });
    note();
    detail.querySelector('.start-btn').addEventListener('click', () => go('game', { botId: bot.id, color: pickColor(st.color), tc: st.tc, rated: st.rated }));
  }
  view.querySelectorAll('.bot-card').forEach((c) => c.addEventListener('click', () => {
    st.bot = c.dataset.bot; store.set('lastBot', st.bot);
    view.querySelectorAll('.bot-card').forEach((x) => x.classList.toggle('active', x === c));
    drawDetail();
    if (window.innerWidth < 1020) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  drawDetail();
}

// ───────────── Тренер ─────────────
export function renderCoach() {
  const st = { coach: store.get('lastCoach', 'coach-anna'), color: store.get('lastColor', 'w') };
  view.innerHTML = `
  <main class="lobby">
    <section class="bot-list">
      <div class="section-head">
        <h1>Игра с тренером</h1>
        <p>Тренер играет на вашем уровне, оценивает каждый ход и подсказывает. Нажмите 💡 — он скажет, какой фигурой стоит ходить, а со второго нажатия покажет лучший ход.</p>
      </div>
      <div class="coach-grid">
        ${COACHES.map((c) => `
          <button class="coach-card ${c.id === st.coach ? 'active' : ''}" data-coach="${c.id}">
            <img src="${c.avatarUrl}" alt="">
            <span class="cc-level">${esc(c.level)} · ≈ ${c.elo}</span>
            <b>${esc(c.name)}</b>
            <span class="cc-bio">${esc(c.bio)}</span>
          </button>`).join('')}
      </div>
      <div class="coach-feats">
        <div><b>💡 Лампочка-совет</b><span>Подсказка фигуры, затем точный ход со стрелкой</span></div>
        <div><b>📊 Оценка каждого хода</b><span>«Отличный», «Неточность», «Зевок» — с объяснением</span></div>
        <div><b>↶ Ход назад</b><span>Ошиблись — верните ход и найдите лучший</span></div>
      </div>
    </section>
    <aside class="bot-detail"></aside>
  </main>`;
  const detail = view.querySelector('.bot-detail');
  function drawDetail() {
    const c = getCoach(st.coach);
    detail.innerHTML = `<div class="detail-card setup-card">
      <div class="detail-top">
        <img class="detail-ava" src="${c.avatarUrl}" alt="">
        <div><div class="detail-lvl">${esc(c.level)} уровень</div><h2>${esc(c.name)}</h2><div class="detail-title">${esc(c.title)} · ≈ ${c.elo}</div></div>
      </div>
      <div class="bubble">«${esc(c.hello)}»</div>
      ${colorPick(st.color)}
      <button class="btn primary big start-btn">Начать урок</button>
      <p class="setup-note">Урок без часов и без изменения рейтинга — учитесь спокойно.</p>
    </div>`;
    bindColor(detail, st);
    detail.querySelector('.start-btn').addEventListener('click', () => go('game', { coachId: c.id, color: pickColor(st.color), tc: 'none', rated: false }));
  }
  view.querySelectorAll('.coach-card').forEach((b) => b.addEventListener('click', () => {
    st.coach = b.dataset.coach; store.set('lastCoach', st.coach);
    view.querySelectorAll('.coach-card').forEach((x) => x.classList.toggle('active', x === b));
    drawDetail();
    if (window.innerWidth < 1020) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  drawDetail();
}
