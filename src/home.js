// Главная: профиль, серия дней, быстрая онлайн-игра и карточки разделов.
import { BOTS, COACHES } from './bots.js';
import { playerAvatarUrl } from './avatars.js';
import { store } from './storage.js';
import { net, OFFLINE } from './net.js';
import { view, go, esc, miniBoard, streak, CAT_LABEL, CAT_ICON, rulesBox } from './ui.js';
import { attemptsState, nextPuzzle, ATTEMPTS } from './practice.js';
import { opponentOf } from './review-ui.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const COACH_FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';

export function renderHome() {
  const s = streak();
  const trophies = store.trophies();
  const nextBot = BOTS.find((b) => !trophies[b.id]) || BOTS[BOTS.length - 1];
  const coach = COACHES.find((c) => c.id === store.get('lastCoach', 'coach-anna')) || COACHES[0];
  const pz = nextPuzzle();
  const att = attemptsState();
  let quick = store.get('quickTc', '10+0');
  const recent = store.games().slice(0, 4);

  view.innerHTML = `
  <main class="home">
    <div class="home-head">
      <div class="hh-user"><img src="${playerAvatarUrl(net.name())}" alt=""><b>${esc(net.name())}</b></div>
      <div class="hh-streak ${s ? 'on' : ''}"><span class="flame">🔥</span><b>${s}</b> ${s === 1 ? 'день' : s >= 2 && s <= 4 ? 'дня' : 'дней'} подряд</div>
    </div>
    <div class="home-grid">
      <section class="play-panel">
        <h2>${OFFLINE ? 'Быстрая игра' : 'Играть онлайн'}</h2>
        <div class="quick-tc">${[['10+0', '10 мин'], ['5+0', '5 мин'], ['3+2', '3 + 2']].map(([v, n]) => `<button class="tc-chip ${v === quick ? 'on' : ''}" data-q="${v}">${n}</button>`).join('')}</div>
        ${rulesBox('chess', false, 'home')}
        <button class="btn primary big" data-start>Начать игру</button>
        <div class="pp-menu">
          <button data-go="nardy"><span>🎲</span>Длинные нарды</button>
          <button data-go="localChess"><span>👥</span>Вдвоём на одном устройстве</button>
          ${OFFLINE ? `<button data-go="bots"><span>🤖</span>Все боты</button>
          <button data-go="coach"><span>🎓</span>Играть с тренером</button>
          <button data-go="practice"><span>🧩</span>Практика</button>
          <button data-go="history"><span>📊</span>Мои партии</button>` : `<button data-go="online"><span>🌐</span>Онлайн</button>
          <button data-go="tourneys"><span>🏆</span>Турниры</button>
          <button data-go="coach"><span>🎓</span>Играть с тренером</button>
          <button data-go="friends"><span>🤝</span>Играть с другом</button>`}
        </div>
      </section>
      <section class="feat-card">
        ${miniBoard(pz.fen, pz.fen.split(' ')[1] === 'b')}
        <div class="fc-body">
          <div class="fc-row"><span class="fc-ico">🧩</span><div class="fc-meta"><b>★ ${net.rating('puzzle')}</b><div class="att-bar"><i style="width:${(att.left / ATTEMPTS) * 100}%"></i></div><span class="muted">${att.left > 0 ? `Попыток: ${att.left} из ${ATTEMPTS}` : 'Новые попытки скоро'}</span></div></div>
          <button class="btn big" data-go="practice">Практика</button>
        </div>
      </section>
      <section class="feat-card">
        ${miniBoard(COACH_FEN)}
        <div class="fc-body">
          <div class="fc-row"><img class="fc-ava" src="${coach.avatarUrl}" alt=""><div class="fc-meta"><b>${esc(coach.name)}</b><span class="muted">Советы 💡 и оценка каждого хода</span></div></div>
          <button class="btn big" data-go="coach">Урок с тренером</button>
        </div>
      </section>
      <section class="feat-card">
        ${miniBoard(START_FEN)}
        <div class="fc-body">
          <div class="fc-row"><img class="fc-ava" src="${nextBot.avatarUrl}" alt=""><div class="fc-meta"><b>${esc(nextBot.name)} <span class="muted">(${nextBot.elo})</span></b><span class="muted">Следующий кубок: ${Object.keys(trophies).length}/10</span></div></div>
          <button class="btn big" data-go="bots">Играть с ботами</button>
        </div>
      </section>
    </div>
    <div class="home-lower">
      <section>
        <h2 class="sub-h">Мои рейтинги</h2>
        <div class="rating-row five">${['bullet', 'blitz', 'rapid', 'nardy', 'puzzle'].map((c) => `<button class="rating-tile ${c}" data-rating="${c}"><span>${CAT_ICON[c]} ${CAT_LABEL[c]}</span><b>${net.rating(c)}</b><em>место в мире →</em></button>`).join('')}</div>
      </section>
      <section>
        <h2 class="sub-h">Последние партии</h2>
        ${recent.length ? `<div class="recent">${recent.map((g) => {
          const o = opponentOf(g);
          return `<button class="recent-row ${g.outcome}" data-review="${g.id}"><img src="${o.avatarUrl}" alt=""><span><b>${esc(o.name)}</b><em>${g.outcome === 'local' ? `Вдвоём · ${g.result === '1-0' ? 'победа белых' : g.result === '0-1' ? 'победа чёрных' : 'ничья'}` : g.outcome === 'win' ? 'Победа' : g.outcome === 'draw' ? 'Ничья' : 'Поражение'} · ${Math.ceil(g.moves.length / 2)} ходов</em></span><i>Разбор →</i></button>`;
        }).join('')}</div>` : '<p class="muted">Сыграйте первую партию — здесь появится история и бесплатный разбор.</p>'}
      </section>
    </div>
  </main>`;
  view.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    quick = b.dataset.q; store.set('quickTc', quick);
    view.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  view.querySelector('[data-start]').addEventListener('click', () => {
    if (OFFLINE) { const c = store.get('lastColor', 'w'); go('game', { botId: nextBot.id, color: c === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : c, tc: quick, rated: true }); return; }
    store.set('onlineTc', quick); go('online', { seek: quick });
  });
  view.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  view.querySelectorAll('[data-rating]').forEach((b) => b.addEventListener('click', () => go('rating', { cat: b.dataset.rating })));
  view.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => go('review', b.dataset.review)));
}
