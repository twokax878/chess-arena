// История партий и зал кубков.
import { BOTS } from './bots.js';
import { trophySvg, svgUrl } from './avatars.js';
import { store } from './storage.js';
import { view, header, bindHeader, go, esc } from './ui.js';
import { opponentOf } from './review-ui.js';

export function renderHistory() {
  const games = store.games();
  view.innerHTML = `${header('history')}
  <main class="page">
    <div class="section-head"><h1>Мои партии</h1><p>Каждую партию можно разобрать бесплатно — сколько угодно раз.</p></div>
    ${games.length ? `<div class="games">${games.map((g) => {
      const b = opponentOf(g);
      const d = new Date(g.date);
      const acc = g.analysis?.accuracy?.[g.color];
      return `<div class="game-row ${g.outcome}">
        <img src="${b.avatarUrl}" alt="">
        <div class="gr-main"><b>${esc(b.name)}${b.online ? ' <i class="online-tag">онлайн</i>' : ''}</b><span>${d.toLocaleDateString('ru-RU')} ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · ${g.color === 'w' ? 'белыми' : 'чёрными'} · ${Math.ceil(g.moves.length / 2)} ходов</span></div>
        <span class="result-pill ${g.outcome}">${g.outcome === 'local' ? `Вдвоём · ${g.result === '1-0' ? 'победа белых' : g.result === '0-1' ? 'победа чёрных' : 'ничья'}` : g.outcome === 'win' ? 'Победа' : g.outcome === 'draw' ? 'Ничья' : 'Поражение'}</span>
        <span class="gr-acc">${acc != null ? `${acc.toFixed(1)}%` : '—'}</span>
        <button class="btn primary small" data-review="${g.id}">Разбор</button>
        <button class="icon-btn" data-del="${g.id}" aria-label="Удалить">✕</button>
      </div>`;
    }).join('')}</div>` : `<div class="empty-state"><p>Пока нет сыгранных партий.</p><button class="btn primary" data-go="bots">Сыграть первую</button></div>`}
  </main>`;
  bindHeader();
  view.querySelector('[data-go]')?.addEventListener('click', () => go('bots'));
  view.querySelectorAll('[data-review]').forEach((b) => b.addEventListener('click', () => go('review', b.dataset.review)));
  view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.sure) { store.deleteGame(b.dataset.del); renderHistory(); return; }
    b.dataset.sure = '1'; b.textContent = 'Удалить?'; b.classList.add('warn');
  }));
}

// ───────────────────────────── Кубки ─────────────────────────────
export function renderTrophies() {
  const t = store.trophies();
  const n = Object.keys(t).length;
  view.innerHTML = `${header('trophies')}
  <main class="page">
    <div class="section-head"><h1>Зал кубков</h1><p>Собрано ${n} из 10. ${n === 10 ? 'Вы — абсолютный чемпион арены!' : 'Следующий соперник ждёт.'}</p></div>
    <div class="shelf">
      ${BOTS.map((b) => `<div class="trophy ${t[b.id] ? 'won' : ''}">
        <img class="t-cup" src="${svgUrl(trophySvg(b.tier, !!t[b.id]))}" alt="">
        <b>${esc(b.cup)}</b>
        <span>${t[b.id] ? `Получен ${new Date(t[b.id]).toLocaleDateString('ru-RU')}` : `Победите: ${esc(b.name)}`}</span>
        <button class="btn ${t[b.id] ? 'ghost' : 'primary'} small" data-play="${b.id}">${t[b.id] ? 'Сыграть снова' : 'Бросить вызов'}</button>
      </div>`).join('')}
    </div>
  </main>`;
  bindHeader();
  view.querySelectorAll('[data-play]').forEach((b) => b.addEventListener('click', () => {
    store.set('lastBot', b.dataset.play); go('bots');
  }));
}

