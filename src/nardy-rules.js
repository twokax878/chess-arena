// Правила длинных нард. Чистый модуль: используется клиентом, ботом и сервером.
//
// Позиция каждой шашки — в «своём» пути игрока: 0 = голова, 23 = последний пункт дома.
// Дом — пункты 18..23. Абсолютный пункт доски: белые abs = i, чёрные abs = (i + 12) % 24.
// Обе стороны двигаются в одном направлении (против часовой стрелки).
//
// state = { pts: [[w,b] x24 по абсолютным пунктам], off: {w,b}, turn: 'w'|'b', moved: {w:bool,b:bool} }
// Ход (шаг) = { from: rel | 'head'..., to: rel | 'off', die }

export const N = 15;
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const absOf = (c, rel) => (c === 'w' ? rel : (rel + 12) % 24);
export const relOf = (c, abs) => (c === 'w' ? abs : (abs + 12) % 24);

export function initialState() {
  const pts = Array.from({ length: 24 }, () => [0, 0]);
  pts[absOf('w', 0)][0] = N;
  pts[absOf('b', 0)][1] = N;
  return { pts, off: { w: 0, b: 0 }, turn: 'w', moved: { w: false, b: false } };
}

const idx = (c) => (c === 'w' ? 0 : 1);
export const countAt = (s, c, rel) => s.pts[absOf(c, rel)][idx(c)];
const oppAt = (s, c, rel) => s.pts[absOf(c, rel)][idx(other(c))];

export function clone(s) {
  return { pts: s.pts.map((p) => [p[0], p[1]]), off: { ...s.off }, turn: s.turn, moved: { ...s.moved } };
}
export const key = (s) => s.pts.map((p) => `${p[0]}.${p[1]}`).join(',') + `|${s.off.w}|${s.off.b}`;

export function allHome(s, c) {
  for (let r = 0; r < 18; r++) if (countAt(s, c, r)) return false;
  return true;
}
export function pips(s, c) {
  let t = 0;
  for (let r = 0; r < 24; r++) t += countAt(s, c, r) * (24 - r);
  return t;
}

// Правило блока: нельзя выстроить 6 своих пунктов подряд, если впереди блока нет ни одной шашки соперника.
function violatesBlock(s, c) {
  const o = other(c);
  // идём по пути соперника (его пункты 0..23) и ищем 6 подряд пунктов, занятых нами
  let run = 0;
  for (let r = 0; r < 24; r++) {
    if (oppAt(s, o, r) > 0) { // на пункте соперника r стоят наши шашки
      run++;
      if (run >= 6) {
        // есть ли у соперника шашки впереди блока (дальше по его пути, или уже снятые)
        let ahead = false;
        for (let q = r + 1; q < 24; q++) if (countAt(s, o, q)) { ahead = true; break; }
        if (!ahead) return true;
      }
    } else run = 0;
  }
  return false;
}

// Один шаг на кубик d. headUsed — сколько шашек уже снято с головы в этом ходу.
function stepsFor(s, c, d, headLeft) {
  const res = [];
  const home = allHome(s, c);
  let rearmost = -1; // самая дальняя от выхода шашка в доме
  if (home) for (let r = 18; r < 24; r++) if (countAt(s, c, r)) { rearmost = r; break; }
  for (let r = 0; r < 24; r++) {
    if (!countAt(s, c, r)) continue;
    if (r === 0 && headLeft <= 0) continue;
    const to = r + d;
    if (to < 24) {
      if (oppAt(s, c, to)) continue;
      res.push({ from: r, to, die: d });
    } else if (home) {
      if (to === 24 || r === rearmost) res.push({ from: r, to: 'off', die: d });
    }
  }
  return res;
}

export function applyStep(s, c, st) {
  const n = clone(s);
  n.pts[absOf(c, st.from)][idx(c)]--;
  if (st.to === 'off') n.off[c]++;
  else n.pts[absOf(c, st.to)][idx(c)]++;
  return n;
}

const headLimit = (s, c, dice) => {
  if (s.moved[c]) return 1;
  const d = dice[0];
  return dice.length === 4 && (d === 3 || d === 4 || d === 6) ? 2 : 1;
};

// Все максимальные ходы для броска. Возвращает { max, seqs: [[step...]], finals: Map(key -> {state, seq}) }
export function enumerate(s, c, roll) {
  const dice = roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [roll[0], roll[1]];
  const limit = headLimit(s, c, dice);
  let best = 0;
  const finals = new Map();
  const seen = new Set();
  const dfs = (st, remaining, headLeft, seq) => {
    const k = `${key(st)}|${remaining.join('')}|${headLeft}`;
    if (seen.has(k)) return;
    seen.add(k);
    let any = false;
    const tried = new Set();
    for (let i = 0; i < remaining.length; i++) {
      const d = remaining[i];
      if (tried.has(d)) continue;
      tried.add(d);
      for (const step of stepsFor(st, c, d, headLeft)) {
        const ns = applyStep(st, c, step);
        if (violatesBlock(ns, c)) continue;
        any = true;
        const rest = remaining.slice(0, i).concat(remaining.slice(i + 1));
        dfs(ns, rest, headLeft - (step.from === 0 ? 1 : 0), [...seq, step]);
      }
    }
    if (!any) {
      if (seq.length > best) { best = seq.length; finals.clear(); }
      if (seq.length === best) {
        const fk = key(st);
        if (!finals.has(fk)) finals.set(fk, { state: st, seq });
      }
    }
  };
  dfs(s, dice, limit, []);
  let list = [...finals.values()];
  // если можно сыграть только один кубик из двух разных — обязан сыграть больший (если возможно)
  if (best === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const hi = Math.max(...dice);
    if (list.some((f) => f.seq[0].die === hi)) list = list.filter((f) => f.seq[0].die === hi);
  }
  return { max: best, turns: list };
}

// Максимальное число шагов, которое ещё можно сыграть из позиции (с учётом правил головы и блока)
function maxDepth(st, c, remaining, headLeft, memo) {
  if (!remaining.length) return 0;
  const k = `${key(st)}|${[...remaining].sort().join('')}|${headLeft}`;
  if (memo.has(k)) return memo.get(k);
  let best = 0;
  const tried = new Set();
  for (let i = 0; i < remaining.length && best < remaining.length; i++) {
    const d = remaining[i];
    if (tried.has(d)) continue;
    tried.add(d);
    const rest = remaining.slice(0, i).concat(remaining.slice(i + 1));
    for (const step of stepsFor(st, c, d, headLeft)) {
      const ns = applyStep(st, c, step);
      if (violatesBlock(ns, c)) continue;
      best = Math.max(best, 1 + maxDepth(ns, c, rest, headLeft - (step.from === 0 ? 1 : 0), memo));
      if (best === remaining.length) break;
    }
  }
  memo.set(k, best);
  return best;
}

/**
 * Какие шаги допустимы сейчас. base — позиция в начале хода, done — уже сделанные шаги.
 * Не зависит от порядка ходов: шаг допустим, если после него всё ещё можно доиграть максимальный ход.
 */
export function nextSteps(base, c, roll, done, info = enumerate(base, c, roll)) {
  const dice = roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [roll[0], roll[1]];
  if (done.length >= info.max) return [];
  let st = base; let headLeft = headLimit(base, c, dice); const remaining = [...dice];
  for (const x of done) {
    remaining.splice(remaining.indexOf(x.die), 1);
    if (x.from === 0) headLeft--;
    st = applyStep(st, c, x);
  }
  const need = info.max - done.length - 1;
  const allowedFirst = info.max === 1 ? new Set(info.turns.map((t) => t.seq[0].die)) : null;
  const memo = new Map();
  const out = [];
  const tried = new Set();
  for (let i = 0; i < remaining.length; i++) {
    const d = remaining[i];
    if (tried.has(d)) continue;
    tried.add(d);
    if (allowedFirst && !allowedFirst.has(d)) continue;
    const rest = remaining.slice(0, i).concat(remaining.slice(i + 1));
    for (const step of stepsFor(st, c, d, headLeft)) {
      const ns = applyStep(st, c, step);
      if (violatesBlock(ns, c)) continue;
      if (maxDepth(ns, c, rest, headLeft - (step.from === 0 ? 1 : 0), memo) === need) out.push(step);
    }
  }
  return out;
}

// Шаги могли быть сыграны в другом порядке, чем в найденной последовательности (позиции дедуплицированы),
// поэтому проверяем ход целиком: допустим, если приводит к одной из максимальных итоговых позиций
// и каждый шаг по отдельности законен.
export function validateTurn(s, c, roll, steps) {
  const { max, turns } = enumerate(s, c, roll);
  if (steps.length !== max) return null;
  const dice = roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [roll[0], roll[1]];
  let st = s; let headLeft = headLimit(s, c, dice); const remaining = [...dice];
  for (const step of steps) {
    const i = remaining.indexOf(step.die);
    if (i < 0) return null;
    const ok = stepsFor(st, c, step.die, headLeft).some((x) => x.from === step.from && x.to === step.to);
    if (!ok) return null;
    st = applyStep(st, c, step);
    if (violatesBlock(st, c)) return null;
    remaining.splice(i, 1);
    if (step.from === 0) headLeft--;
  }
  const k = key(st);
  if (!turns.some((t) => key(t.state) === k)) return null;
  return st;
}

// Завершить ход: передать очередь
export function endTurn(s, c) {
  const n = clone(s);
  n.moved[c] = true;
  n.turn = other(c);
  return n;
}

export function winner(s) {
  if (s.off.w === N) return 'w';
  if (s.off.b === N) return 'b';
  return null;
}
// Марс — проигравший не снял ни одной шашки
export const isMars = (s, w) => s.off[other(w)] === 0;

export const rollDice = (rand = Math.random) => [1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6)];

// ── Бот ──
// Оценка позиции с точки зрения c: больше — лучше.
export function evaluate(s, c) {
  const o = other(c);
  let v = (pips(s, o) - pips(s, c)) * 1.0;
  v += s.off[c] * 6 - s.off[o] * 6;
  // занятые пункты и блоки перед соперником
  let run = 0; let blockScore = 0;
  for (let r = 0; r < 24; r++) {
    const mine = oppAt(s, o, r) > 0; // наши шашки на пути соперника
    if (mine) { run++; blockScore += run * run * 0.6; } else run = 0;
  }
  v += blockScore;
  // штраф за перегруженную голову после начала и за кучи
  const head = countAt(s, c, 0);
  v -= Math.max(0, head - 10) * 0.8;
  for (let r = 1; r < 24; r++) { const k = countAt(s, c, r); if (k > 4) v -= (k - 4) * 1.2; }
  // захват пунктов в доме соперника/своей половине
  let points = 0;
  for (let r = 1; r < 24; r++) if (countAt(s, c, r)) points++;
  v += points * 1.5;
  return v;
}

export const NARDY_BOTS = [
  { id: 'n-novice', name: 'Бахтияр', title: 'Новичок', level: 1, noise: 30, elo: 400 },
  { id: 'n-amateur', name: 'Дилноза', title: 'Любитель', level: 2, noise: 10, elo: 900 },
  { id: 'n-master', name: 'Ака Шухрат', title: 'Мастер чайханы', level: 3, noise: 0, elo: 1500 },
];

export function chooseTurn(s, c, roll, level = 3, rand = Math.random) {
  const { turns } = enumerate(s, c, roll);
  if (!turns.length) return [];
  const bot = NARDY_BOTS.find((b) => b.level === level) || NARDY_BOTS[2];
  let best = null; let bv = -Infinity;
  for (const t of turns) {
    const v = evaluate(t.state, c) + (bot.noise ? (rand() - 0.5) * bot.noise : 0);
    if (v > bv) { bv = v; best = t; }
  }
  return best.seq;
}
