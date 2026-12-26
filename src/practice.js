// Практика: тактические моменты из партий. 3 попытки каждые 3 часа, свой рейтинг задач.
import { Chess } from 'chess.js';
import { Board } from './board.js';
import PUZZLES from './puzzles.json';
import { store } from './storage.js';
import { net } from './net.js';
import { sfx } from './sound.js';
import { view, esc, sleep, engines, setCleanup, checkSquare, miniBoard, markPlayedToday } from './ui.js';

export const ATTEMPTS = 3;
export const WINDOW_MS = 3 * 60 * 60 * 1000;

export function attemptsState() {
  let s = store.get('practiceWindow', null);
  if (!s || Date.now() - s.start >= WINDOW_MS) s = { start: Date.now(), used: 0 };
  return { ...s, left: ATTEMPTS - s.used, refillAt: s.start + WINDOW_MS };
}
function useAttempt() {
  const s = attemptsState();
  store.set('practiceWindow', { start: s.used === 0 ? Date.now() : s.start, used: s.used + 1 });
}
export function nextPuzzle() {
  const done = store.get('practiceDone', {});
  const r = net.rating('puzzle');
  const pool = PUZZLES.filter((p) => !done[p.id]);
  const list = pool.length ? pool : PUZZLES;
  return [...list].sort((a, b) => Math.abs(a.rating - r) - Math.abs(b.rating - r))[Math.floor(Math.random() * Math.min(5, list.length))];
}
const fmtLeft = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const uciMove = (c, u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function renderPractice() {
  let puzzle = store.get('practiceCurrent', null);
  if (puzzle && !PUZZLES.find((p) => p.id === puzzle.id)) puzzle = null;
  let active = false; let step = 0; let chess = null; let alive = true; let board = null;
  const side = () => (puzzle ? puzzle.fen.split(' ')[1] : 'w');

  view.innerHTML = `
  <main class="game practice">
    <section class="play-area">
      <div class="practice-top"><span class="pill accent">🧩 Практика</span><span class="pz-theme"></span></div>
      <div class="board-wrap"><div id="board"></div></div>
    </section>
    <aside class="side">
      <div class="side-card practice-card">
        <div class="pr-head">
          <div><span class="muted">Рейтинг задач</span><b class="pr-rating">★ ${net.rating('puzzle')}</b></div>
          <div class="attempts"></div>
        </div>
        <div class="pr-body"></div>
        <div class="pr-stats"></div>
      </div>
    </aside>
  </main>`;
  board = new Board(view.querySelector('#board'), {
    orientation: side(),
    getMoves: (sq) => (chess ? chess.moves({ square: sq, verbose: true }) : []),
    onMove: (from, to, promotion) => onMove(from, to, promotion),
  });
  const body = view.querySelector('.pr-body');

  function drawAttempts() {
    const a = attemptsState();
    view.querySelector('.attempts').innerHTML = `<div class="att-dots">${Array.from({ length: ATTEMPTS }, (_, i) => `<i class="${i < a.left ? 'on' : ''}"></i>`).join('')}</div>
      <span>${a.left > 0 ? `Попыток: ${a.left} из ${ATTEMPTS}` : `Новые попытки через ${fmtLeft(a.refillAt - Date.now())}`}</span>`;
    const done = Object.values(store.get('practiceDone', {}));
    view.querySelector('.pr-stats').innerHTML = `<span>Решено: <b>${done.filter((x) => x === 'solved').length}</b></span><span>Ошибок: <b>${done.filter((x) => x === 'failed').length}</b></span><span>Всего моментов: <b>${PUZZLES.length}</b></span>`;
  }

  function showPosition(p) {
    chess = new Chess(p.fen);
    board.setOrientation(p.fen.split(' ')[1]);
    board.setPosition(chess.board(), { animate: false, check: checkSquare(chess) });
    board.setArrows([]);
  }

  function idle(msg = '') {
    active = false;
    board.setInteractive(null);
    if (!puzzle) puzzle = nextPuzzle();
    store.set('practiceCurrent', puzzle);
    showPosition(puzzle);
    view.querySelector('.pz-theme').textContent = '';
    const a = attemptsState();
    body.innerHTML = `${msg}
      <div class="pr-next">
        <h2>Найдите лучший ход</h2>
        <p>Момент из настоящей партии: у ${side() === 'w' ? 'белых' : 'чёрных'} есть сильнейшее продолжение. Сложность ≈ ${puzzle.rating}.</p>
        ${a.left > 0
          ? `<button class="btn primary big" data-start>Начать попытку (${a.left} из ${ATTEMPTS})</button>`
          : `<button class="btn big" disabled>Попытки закончились</button><p class="muted">Каждые 3 часа даётся ${ATTEMPTS} новые попытки. Пока можно сыграть с ботами или тренером.</p>`}
      </div>`;
    body.querySelector('[data-start]')?.addEventListener('click', start);
    drawAttempts();
  }

  function start() {
    if (attemptsState().left <= 0) return idle();
    useAttempt();
    active = true; step = 0;
    showPosition(puzzle);
    view.querySelector('.pz-theme').textContent = `Тема: ${puzzle.theme}`;
    body.innerHTML = `<div class="pr-task"><span class="turn-badge ${side()}"></span><div><b>Ход ${side() === 'w' ? 'белых' : 'чёрных'}</b><span>Найдите лучший ход</span></div></div><div class="pr-feedback"></div>`;
    board.setInteractive(side());
    drawAttempts();
  }

  const feedback = (html, cls = '') => { const f = body.querySelector('.pr-feedback'); if (f) { f.className = `pr-feedback ${cls}`; f.innerHTML = html; } };

  async function onMove(from, to, promotion) {
    if (!active) return;
    const fenBefore = chess.fen();
    let m;
    try { m = chess.move({ from, to, promotion }); } catch { return; }
    board.setPosition(chess.board(), { lastMove: { from, to }, check: checkSquare(chess) });
    board.setInteractive(null);
    const expected = puzzle.sol[step];
    let ok = m.lan === expected || chess.isCheckmate();
    if (!ok && step === 0 && puzzle.gain) {
      // альтернативный ход тоже засчитываем, если он выигрывает не хуже
      feedback('Проверяю ход…');
      const res = await engines.review().analyse(chess.fen(), { depth: 13, multipv: 1, options: { 'UCI_LimitStrength': 'false', 'Skill Level': 20 } });
      const sc = res.lines[0]?.score;
      const mine = sc ? (sc.mate != null ? (sc.mate < 0 ? 10000 : -10000) : -sc.cp) : -9999;
      ok = mine >= Math.max(200, puzzle.gain - 120);
    }
    if (!alive) return;
    if (!ok) return fail(fenBefore, m);
    sfx.move();
    step++;
    if (step >= puzzle.sol.length || chess.isCheckmate()) return solve();
    feedback('✓ Верно! Продолжайте…', 'good');
    await sleep(550);
    if (!alive) return;
    const reply = uciMove(chess, puzzle.sol[step]);
    board.setPosition(chess.board(), { lastMove: { from: reply.from, to: reply.to }, check: checkSquare(chess) });
    sfx.move();
    step++;
    if (step >= puzzle.sol.length) return solve();
    board.setInteractive(side());
  }

  function finishPuzzle(solved) {
    active = false;
    const done = store.get('practiceDone', {});
    done[puzzle.id] = solved ? 'solved' : 'failed';
    store.set('practiceDone', done);
    markPlayedToday();
    const delta = net.reportPuzzle(`pz-${puzzle.id}-${Date.now()}`, puzzle.rating, solved);
    view.querySelector('.pr-rating').textContent = `★ ${net.rating('puzzle')}`;
    puzzle = nextPuzzle();
    store.set('practiceCurrent', puzzle);
    return delta;
  }

  function solve() {
    sfx.end();
    const delta = finishPuzzle(true);
    afterResult(`<div class="pr-result good"><b>✓ Решено!</b><span>Рейтинг задач: ${delta >= 0 ? '+' : ''}${delta}</span></div>`);
  }

  async function fail(fenBefore, wrong) {
    sfx.lose();
    const c = new Chess(fenBefore);
    const best = uciMove(c, puzzle.sol[step]);
    const delta = finishPuzzle(false);
    await sleep(700);
    if (!alive) return;
    const back = new Chess(fenBefore);
    board.setPosition(back.board(), { check: checkSquare(back) });
    board.setArrows([{ from: best.from, to: best.to, color: 'green' }]);
    afterResult(`<div class="pr-result bad"><b>✗ Неверно: ${esc(wrong.san)}</b><span>Лучший ход — <b>${esc(best.san)}</b> (стрелка на доске). Рейтинг: ${delta}</span></div>`);
  }

  function afterResult(html) {
    const a = attemptsState();
    body.innerHTML = `${html}
      ${a.left > 0 ? `<button class="btn primary big" data-next>Следующий момент (${a.left} из ${ATTEMPTS})</button>`
        : `<p class="muted">Попытки на ближайшие 3 часа закончились. Новые через ${fmtLeft(a.refillAt - Date.now())}.</p>`}
      <div class="pr-preview"><span class="muted">Следующая задача</span>${miniBoard(puzzle.fen, puzzle.fen.split(' ')[1] === 'b')}</div>`;
    body.querySelector('[data-next]')?.addEventListener('click', () => { board.setArrows([]); start(); });
    drawAttempts();
  }

  const timer = setInterval(() => { if (!active) drawAttempts(); }, 1000);
  const offMe = net.on('me', () => { const el = view.querySelector('.pr-rating'); if (el) el.textContent = `★ ${net.rating('puzzle')}`; });
  setCleanup(() => { alive = false; clearInterval(timer); offMe(); });
  idle();
}
