import { Chess } from 'chess.js';
import { PIECE_NAMES, PIECE_VALUES } from './pieces.js';

export const CLASSES = {
  brilliant: { label: 'Блестящий ход', short: 'Блестящий', symbol: '!!', color: '#1bada6' },
  great: { label: 'Сильнейший ход', short: 'Сильнейший', symbol: '!', color: '#5b8bd9' },
  best: { label: 'Лучший ход', short: 'Лучший', symbol: '★', color: '#7fb04a' },
  excellent: { label: 'Отличный ход', short: 'Отличный', symbol: '✓', color: '#97bf4c' },
  good: { label: 'Хороший ход', short: 'Хороший', symbol: '✓', color: '#8fa585' },
  book: { label: 'Теория дебюта', short: 'Теория', symbol: '📖', color: '#a88865' },
  inaccuracy: { label: 'Неточность', short: 'Неточность', symbol: '?!', color: '#e8b931' },
  mistake: { label: 'Ошибка', short: 'Ошибка', symbol: '?', color: '#e58f2a' },
  miss: { label: 'Упущенная победа', short: 'Упущено', symbol: '✗', color: '#e0567d' },
  blunder: { label: 'Зевок', short: 'Зевок', symbol: '??', color: '#ca3431' },
};
export const CLASS_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

const MATE_CP = 10000;

// Оценка в сантипешках с точки зрения белых.
function toWhiteCp(score, turn) {
  let cp;
  if (score.mate != null) cp = score.mate > 0 ? MATE_CP - score.mate : -MATE_CP - score.mate;
  else cp = score.cp;
  if (score.mate === 0) cp = -MATE_CP; // сторона, которой мат
  return turn === 'w' ? cp : -cp;
}

export function winPercent(cp) {
  if (cp >= MATE_CP - 500) return 100;
  if (cp <= -MATE_CP + 500) return 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatEval(cpWhite, mateWhite) {
  if (mateWhite != null) return mateWhite > 0 ? `M${mateWhite}` : `−M${Math.abs(mateWhite)}`;
  const v = cpWhite / 100;
  if (Math.abs(v) < 0.05) return '0.0';
  return (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1);
}

function material(chess) {
  let w = 0; let b = 0;
  for (const row of chess.board()) for (const p of row) if (p) {
    if (p.color === 'w') w += PIECE_VALUES[p.type]; else b += PIECE_VALUES[p.type];
  }
  return { w, b };
}

function uciToMove(chess, uci) {
  try {
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch { return null; }
}

// PV в нотации SAN
function pvToSan(fen, pv, max = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    const m = uciToMove(c, u);
    if (!m) break;
    out.push(m);
  }
  return out;
}

function formatLine(fen, moves) {
  const parts = fen.split(' ');
  let n = +parts[5]; let turn = parts[1];
  return moves.map((m, i) => {
    let s = '';
    if (turn === 'w') s = `${n}. `; else if (i === 0) s = `${n}… `;
    s += m.san;
    if (turn === 'b') n++;
    turn = turn === 'w' ? 'b' : 'w';
    return s;
  }).join(' ');
}

// Изменение материала для стороны side по ходу варианта
function materialSwing(fen, pv, side, plies = 6) {
  const c = new Chess(fen);
  const m0 = material(c);
  const start = side === 'w' ? m0.w - m0.b : m0.b - m0.w;
  for (const u of pv.slice(0, plies)) if (!uciToMove(c, u)) break;
  // не считаем вариант, оборвавшийся посреди размена
  const m1 = material(c);
  return (side === 'w' ? m1.w - m1.b : m1.b - m1.w) - start;
}

// Простая проверка жертвы: фигура после хода может быть выгодно взята.
function isSacrifice(fenBefore, move) {
  if (move.piece === 'p' || move.piece === 'k') return false;
  const c = new Chess(fenBefore);
  const played = uciToMove(c, move.lan);
  if (!played) return false;
  const opp = c.turn();
  const attackers = c.attackers(played.to, opp);
  if (!attackers.length) return false;
  const value = PIECE_VALUES[played.piece];
  const captured = played.captured ? PIECE_VALUES[played.captured] : 0;
  if (value <= captured) return false;
  const defenders = c.attackers(played.to, played.color);
  const minAtt = Math.min(...attackers.map((s) => PIECE_VALUES[c.get(s).type] || 99));
  return defenders.length === 0 || minAtt < value;
}

function pieceName(t) { return PIECE_NAMES[t] || 'фигуру'; }

function evalText(cp) {
  if (Math.abs(cp) >= MATE_CP - 500) return cp > 0 ? 'выигрыш (мат)' : 'проигрыш (мат)';
  const v = cp / 100;
  const s = (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
  if (v >= 3) return `${s} — решающее преимущество`;
  if (v >= 1.5) return `${s} — большое преимущество`;
  if (v >= 0.6) return `${s} — небольшой перевес`;
  if (v > -0.6) return `${s} — примерно равно`;
  if (v > -1.5) return `${s} — небольшой минус`;
  if (v > -3) return `${s} — заметно хуже`;
  return `${s} — очень тяжёлая позиция`;
}

// Описание того, что даёт ход (для лучшего хода).
function describeIdea(fen, line, side) {
  if (!line) return '';
  const moves = pvToSan(fen, line.pv, 1);
  const m = moves[0];
  if (!m) return '';
  const score = line.score;
  if (score.mate != null && score.mate > 0) {
    return score.mate === 1 ? 'и это сразу мат!' : `с форсированным матом в ${score.mate} ${plural(score.mate, 'ход', 'хода', 'ходов')}`;
  }
  const swing = materialSwing(fen, line.pv, side, 6);
  const bits = [];
  if (m.captured) bits.push(`забирая ${pieceName(m.captured)}`);
  if (m.promotion) bits.push('с превращением пешки');
  if (m.san.includes('+')) bits.push('с шахом');
  if (swing >= 2 && !m.captured) bits.push(`выигрывая материал (+${swing})`);
  else if (swing >= 2 && m.captured) bits.push(`в итоге с выигрышем материала (+${swing})`);
  return bits.join(', ');
}

function plural(n, one, few, many) {
  const n10 = n % 10; const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}

// Чем плох ход: ответ соперника.
function describeThreat(fenAfter, replyLine, mover) {
  if (!replyLine || !replyLine.pv?.length) return '';
  const moves = pvToSan(fenAfter, replyLine.pv, 1);
  const r = moves[0];
  if (!r) return '';
  const sc = replyLine.score;
  if (sc.mate != null && sc.mate > 0) {
    return sc.mate === 1
      ? `Соперник ставит мат ходом ${r.san}!`
      : `Это позволяет сопернику поставить мат в ${sc.mate} ${plural(sc.mate, 'ход', 'хода', 'ходов')}, начиная с ${r.san}.`;
  }
  // выигрыш материала соперником по главному варианту
  const oppGain = materialSwing(fenAfter, replyLine.pv, mover === 'w' ? 'b' : 'w', 6);
  if (r.captured && oppGain >= 2) return `Соперник отвечает ${r.san} и забирает ${pieceName(r.captured)}.`;
  // вилка: фигура после ответа атакует 2+ ценные фигуры
  const c = new Chess(fenAfter);
  const rm = uciToMove(c, replyLine.pv[0]);
  if (rm) {
    const targets = [];
    for (const row of c.board()) for (const p of row) {
      if (p && p.color === mover && (PIECE_VALUES[p.type] >= 3 || p.type === 'k')) {
        if (c.attackers(p.square, rm.color).includes(rm.to)) targets.push(p.type);
      }
    }
    if (targets.length >= 2 && oppGain >= 2) {
      return `После ${r.san} у соперника двойной удар (вилка) — вы теряете материал.`;
    }
  }
  if (oppGain >= 2) return `После ${r.san} соперник выигрывает материал (+${oppGain}).`;
  if (r.captured && r.san.includes('+')) return `Соперник отвечает ${r.san} — забирает ${pieceName(r.captured)} с шахом и перехватывает инициативу.`;
  if (r.captured) return `Соперник отвечает ${r.san}, забирая ${pieceName(r.captured)}.`;
  if (r.san.includes('+')) return `Соперник отвечает шахом ${r.san} и получает сильную атаку.`;
  return `Сильнейший ответ соперника — ${r.san}, и его позиция улучшается.`;
}

function buildComment(d) {
  const { cls, move, bestSan, bestIdea, threat, evBeforeMover, evAfterMover, bestLineText, isBest } = d;
  const name = `${move.san}`;
  switch (cls) {
    case 'book':
      return `${name} — известный ход из теории дебютов. Фигуры развиваются, всё по плану.`;
    case 'brilliant':
      return `${name}!! — блестящая жертва! Вы отдаёте материал, но получаете сильнейшую игру. ${bestIdea ? 'Ход ' + bestIdea + '.' : ''} Оценка: ${evalText(evAfterMover)}.`;
    case 'great':
      return `${name}! — единственный сильный ход в позиции. Любой другой заметно ухудшал положение. Оценка: ${evalText(evAfterMover)}.`;
    case 'best':
      return isBest
        ? `${name} — лучший ход по мнению движка${bestIdea ? ', ' + bestIdea : ''}. Оценка: ${evalText(evAfterMover)}.`
        : `${name} — сильный ход, ничем не хуже варианта движка (${bestSan}). Оценка: ${evalText(evAfterMover)}.`;
    case 'excellent':
      return `${name} — отличный ход, почти не уступает лучшему (${bestSan}). Оценка: ${evalText(evAfterMover)}.`;
    case 'good':
      return `${name} — неплохой ход. Чуть точнее было ${bestSan}${bestIdea ? ', ' + bestIdea : ''}. Оценка: ${evalText(evAfterMover)}.`;
    case 'inaccuracy':
      return `${name} — неточность. ${threat} Лучше было ${bestSan}${bestIdea ? ', ' + bestIdea : ''}. Оценка была ${evalText(evBeforeMover)}, стала ${evalText(evAfterMover)}.`;
    case 'mistake':
      return `${name} — ошибка. ${threat} Сильнее было ${bestSan}${bestIdea ? ', ' + bestIdea : ''}. Оценка была ${evalText(evBeforeMover)}, стала ${evalText(evAfterMover)}. Лучшее продолжение: ${bestLineText}.`;
    case 'miss':
      return `Упущенная победа! Здесь вы могли выиграть: ${bestSan}${bestIdea ? ', ' + bestIdea : ''}. После ${name} ${threat ? threat.charAt(0).toLowerCase() + threat.slice(1) : 'преимущество уходит.'} Оценка была ${evalText(evBeforeMover)}, стала ${evalText(evAfterMover)}. Как надо было: ${bestLineText}.`;
    case 'blunder':
      return `${name}?? — зевок. ${threat} ${isBest ? '' : `Нужно было играть ${bestSan}${bestIdea ? ', ' + bestIdea : ''}.`} Оценка была ${evalText(evBeforeMover)}, стала ${evalText(evAfterMover)}. Лучшее продолжение: ${bestLineText}.`;
    default:
      return name;
  }
}

function moveAccuracy(lossWin) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * lossWin) - 3.1669));
}

// moves: массив UCI-ходов партии. onProgress(done, total)
export async function analyseGame(engine, moves, { startFen, depth = 14, onProgress } = {}) {
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  const verbose = [];
  for (const u of moves) {
    const m = uciToMove(chess, u);
    if (!m) break;
    verbose.push(m);
    fens.push(chess.fen());
  }
  // анализ каждой позиции (MultiPV 2 — нужен второй вариант для «единственного хода»)
  const positions = [];
  await engine.newGame();
  for (let i = 0; i < fens.length; i++) {
    const c = new Chess(fens[i]);
    if (c.isGameOver()) {
      let cp = 0;
      if (c.isCheckmate()) cp = c.turn() === 'w' ? -MATE_CP : MATE_CP;
      positions.push({ cpWhite: cp, mateWhite: c.isCheckmate() ? 0 : null, lines: [], terminal: true });
    } else {
      const res = await engine.analyse(fens[i], {
        depth, movetime: 2000, multipv: 2,
        options: { 'UCI_LimitStrength': 'false', 'Skill Level': 20 },
      });
      const turn = c.turn();
      const top = res.lines[0] || { score: { cp: 0 }, pv: [res.bestmove] };
      const mate = top.score.mate != null ? (turn === 'w' ? top.score.mate : -top.score.mate) : null;
      positions.push({ cpWhite: toWhiteCp(top.score, turn), mateWhite: mate, lines: res.lines, bestmove: res.bestmove });
    }
    onProgress?.(i + 1, fens.length);
  }

  const result = [];
  for (let i = 0; i < verbose.length; i++) {
    const mv = verbose[i];
    const mover = mv.color;
    const sign = mover === 'w' ? 1 : -1;
    const before = positions[i]; const after = positions[i + 1];
    const evBeforeMover = before.cpWhite * sign;
    const evAfterMover = after.cpWhite * sign;
    const wBefore = winPercent(evBeforeMover);
    const wAfter = winPercent(evAfterMover);
    const loss = Math.max(0, wBefore - wAfter);
    const bestLine = before.lines[0];
    const secondLine = before.lines[1];
    const bestUci = bestLine?.pv?.[0] || before.bestmove;
    const isBest = bestUci === mv.lan;
    const bestMoveObj = bestUci ? pvToSan(fens[i], [bestUci], 1)[0] : null;
    const bestSan = bestMoveObj?.san || '—';
    const bestLineMoves = bestLine ? pvToSan(fens[i], bestLine.pv, 6) : [];
    const bestLineText = formatLine(fens[i], bestLineMoves) || bestSan;
    const replyLine = after.lines?.[0];

    let cls;
    const afterChess = new Chess(fens[i + 1]);
    if (afterChess.isCheckmate()) cls = 'best';
    else if (i < 10 && loss < 3.5 && isBookish(i, verbose)) cls = 'book';
    else if (isBest || loss < 1) {
      cls = 'best';
      const wSecond = secondLine ? winPercent(toWhiteCp(secondLine.score, mover) * sign) : null;
      if (isSacrifice(fens[i], mv) && wAfter >= 50 && wBefore < 97 && loss < 2) cls = 'brilliant';
      else if (wSecond != null && wAfter - wSecond >= 18 && wBefore < 95) cls = 'great';
    } else if (wBefore >= 75 && wAfter <= 55) cls = 'miss';
    else if (loss < 3) cls = 'excellent';
    else if (loss < 6) cls = 'good';
    else if (loss < 11) cls = 'inaccuracy';
    else if (loss < 21) cls = 'mistake';
    else cls = 'blunder';
    // пропущенный мат
    if (bestLine?.score?.mate > 0 && !(after.mateWhite != null && after.mateWhite * sign > 0) && !afterChess.isCheckmate()) {
      if (cls !== 'blunder') cls = 'miss';
    }

    const needsThreat = ['inaccuracy', 'mistake', 'blunder', 'miss'].includes(cls);
    const threat = needsThreat ? describeThreat(fens[i + 1], replyLine, mover) : '';
    const bestIdea = describeIdea(fens[i], bestLine, mover);
    const comment = buildComment({
      cls, move: mv, bestSan, bestIdea, threat, evBeforeMover, evAfterMover, bestLineText, isBest,
    });
    result.push({
      ply: i + 1, san: mv.san, lan: mv.lan, from: mv.from, to: mv.to, color: mover,
      cls, loss, accuracy: cls === 'book' ? 100 : moveAccuracy(loss),
      bestUci, bestSan, bestLineText, comment,
      cpWhite: after.cpWhite, mateWhite: after.mateWhite,
    });
  }

  const acc = (color) => {
    const arr = result.filter((r) => r.color === color).map((r) => r.accuracy);
    if (!arr.length) return 0;
    // смесь среднего и гармонического — устойчивее к одной ошибке, но её видно
    const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
    const harm = arr.length / arr.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
    return (mean + harm) / 2;
  };
  const counts = (color) => {
    const c = {};
    for (const k of CLASS_ORDER) c[k] = 0;
    for (const r of result) if (r.color === color) c[r.cls]++;
    return c;
  };
  return {
    version: 3,
    startEval: { cpWhite: positions[0].cpWhite, mateWhite: positions[0].mateWhite },
    moves: result,
    accuracy: { w: acc('w'), b: acc('b') },
    counts: { w: counts('w'), b: counts('b') },
  };
}

// Небольшая база популярных дебютных ходов (первые ходы партии).
const BOOK = new Set([
  'e2e4', 'd2d4', 'c2c4', 'g1f3', 'e7e5', 'c7c5', 'e7e6', 'c7c6', 'd7d5', 'g8f6', 'd7d6', 'g7g6',
  'b1c3', 'f1c4', 'f1b5', 'b8c6', 'f8c5', 'f8e7', 'f8b4', 'g2g3', 'b7b6', 'e2e3', 'c1f4', 'c1g5',
  'd2d3', 'e1g1', 'e8g8', 'f7f5', 'b2b3', 'f1e2', 'f1d3', 'b8d7', 'c8f5', 'c8g4', 'a7a6', 'h7h6',
  'd7d6', 'c2c3', 'f8g7', 'f1g2', 'c8e6', 'd5c4', 'e5d4', 'c5d4', 'f3d4', 'd2d3',
]);
function isBookish(i, verbose) {
  return BOOK.has(verbose[i].lan);
}

export function estimateRating(accuracy) {
  // грубая шкала «точность → примерный рейтинг» для мотивации
  const a = Math.max(20, Math.min(99, accuracy));
  return Math.round((Math.pow(a / 100, 3.2) * 2900 + 200) / 50) * 50;
}
