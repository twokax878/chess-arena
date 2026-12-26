// Заглушка онлайн-разделов для демо-версии без сервера (GitHub Pages).
import { net, SUPA } from './net.js';
import { view, go, CAT_LABEL, CAT_ICON } from './ui.js';

const TITLES = {
  online: 'Онлайн-игра', onlineGame: 'Онлайн-игра', tourneys: 'Турниры', friends: 'Друзья', rating: 'Мировой рейтинг',
};

export function offlinePage(name) {
  return () => {
    view.innerHTML = `
    <main class="page">
      <div class="section-head"><h1>${TITLES[name] || 'Онлайн'}</h1></div>
      <div class="side-card offline-card">
        <div class="off-ico">🌐</div>
        <div>
          <h2>${SUPA ? 'Турниры скоро появятся' : 'Доступно в полной версии с сервером'}</h2>
          <p class="muted">${SUPA ? 'На этом сайте уже работают онлайн-партии, друзья и мировой рейтинг. Турниры-арены пока есть только в версии с собственным сервером.' : `Это демо-версия на GitHub Pages: здесь нет онлайн-сервера, поэтому игра с людьми, друзья, турниры и мировой рейтинг отключены. Боты, тренер, практика и разбор партий работают полностью.`}</p>
          <div class="off-actions">
            <button class="btn primary" data-go="bots">Играть с ботами</button>
            <button class="btn ghost" data-go="coach">Урок с тренером</button>
            <button class="btn ghost" data-go="practice">Практика</button>
          </div>
        </div>
      </div>
      <h2 class="sub-h">Мои рейтинги</h2>
      <div class="rating-row five">${['bullet', 'blitz', 'rapid', 'nardy', 'puzzle'].map((c) => `<div class="rating-tile ${c}"><span>${CAT_ICON[c]} ${CAT_LABEL[c]}</span><b>${net.rating(c)}</b><em>${c === 'puzzle' ? 'по задачам' : 'по партиям с ботами'}</em></div>`).join('')}</div>
    </main>`;
    view.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
  };
}
