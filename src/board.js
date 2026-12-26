import { pieceUrl } from './pieces.js';

const FILES = 'abcdefgh';

export function sqToXY(sq, orientation) {
  const f = FILES.indexOf(sq[0]);
  const r = +sq[1] - 1;
  return orientation === 'w' ? { x: f, y: 7 - r } : { x: 7 - f, y: r };
}
function xyToSq(x, y, orientation) {
  return orientation === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
}

// Интерактивная доска.
// opts: { orientation, getMoves(square) -> [{to, promotion}], onMove(from, to, promotion) }
export class Board {
  constructor(el, opts = {}) {
    this.el = el;
    this.opts = opts;
    this.orientation = opts.orientation || 'w';
    this.interactiveColor = null; // какой цвет может ходить мышью
    this.pieces = new Map(); // element -> {sq, color, type}
    this.selected = null;
    this.highlights = { last: null, check: null };
    this.badge = null;
    this.arrows = [];

    el.classList.add('board');
    el.innerHTML = `<div class="squares"></div><div class="marks"></div><div class="pieces"></div>
      <svg class="arrows" viewBox="0 0 8 8"></svg><div class="promo hidden"></div>`;
    this.squaresEl = el.querySelector('.squares');
    this.marksEl = el.querySelector('.marks');
    this.piecesEl = el.querySelector('.pieces');
    this.arrowsEl = el.querySelector('.arrows');
    this.promoEl = el.querySelector('.promo');
    this.#drawSquares();
    this.#bindPointer();
  }

  #drawSquares() {
    let html = '';
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const sq = xyToSq(x, y, this.orientation);
        const light = (x + y) % 2 === 0;
        let coords = '';
        if (x === 0) coords += `<span class="rank">${sq[1]}</span>`;
        if (y === 7) coords += `<span class="file">${sq[0]}</span>`;
        html += `<div class="sq ${light ? 'l' : 'd'}" data-sq="${sq}">${coords}</div>`;
      }
    }
    this.squaresEl.innerHTML = html;
  }

  setOrientation(o) {
    if (o === this.orientation) return;
    this.orientation = o;
    this.#drawSquares();
    for (const [elp, p] of this.pieces) this.#place(elp, p.sq);
    this.#renderMarks();
    this.#renderArrows();
  }

  flip() { this.setOrientation(this.orientation === 'w' ? 'b' : 'w'); }

  #place(elp, sq) {
    const { x, y } = sqToXY(sq, this.orientation);
    elp.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  // position: массив chess.board() (8x8, rank 8 first)
  setPosition(boardArr, { lastMove = null, check = null, animate = true } = {}) {
    const target = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = boardArr[r][f];
        if (p) target.push({ sq: FILES[f] + (8 - r), color: p.color, type: p.type });
      }
    }
    const remaining = new Map(this.pieces);
    const unmatched = [];
    // 1) фигуры, оставшиеся на месте
    for (const t of target) {
      let found = null;
      for (const [elp, p] of remaining) {
        if (p.sq === t.sq && p.color === t.color && p.type === t.type) { found = elp; break; }
      }
      if (found) {
        remaining.delete(found);
        // страховка: картинка фигуры всегда стоит там, где фигура реально находится
        if (!found.classList.contains('dragging')) this.#place(found, t.sq);
      } else unmatched.push(t);
    }
    // 2) переместившиеся фигуры (ищем ближайшую того же типа)
    const dist = (a, b) => Math.abs(a.charCodeAt(0) - b.charCodeAt(0)) + Math.abs(+a[1] - +b[1]);
    for (const t of unmatched) {
      let best = null; let bd = 99;
      for (const [elp, p] of remaining) {
        if (p.color === t.color && p.type === t.type) {
          let d = dist(p.sq, t.sq);
          if (lastMove && p.sq === lastMove.from) d = -1;
          if (d < bd) { bd = d; best = elp; }
        }
      }
      if (best) {
        remaining.delete(best);
        best.classList.toggle('noanim', !animate);
        this.pieces.set(best, { ...t });
        if (animate) best.classList.add('moving');
        this.#place(best, t.sq);
        if (animate) setTimeout(() => best.classList.remove('moving'), 220);
      } else {
        const elp = document.createElement('div');
        elp.className = 'piece noanim';
        elp.style.backgroundImage = pieceUrl(t.color, t.type);
        this.#place(elp, t.sq);
        this.piecesEl.appendChild(elp);
        this.pieces.set(elp, { ...t });
        requestAnimationFrame(() => elp.classList.remove('noanim'));
      }
    }
    // 3) взятые фигуры
    for (const [elp] of remaining) {
      this.pieces.delete(elp);
      elp.classList.add('captured');
      setTimeout(() => elp.remove(), 180);
    }
    this.highlights.last = lastMove;
    this.highlights.check = check;
    this.selected = null;
    this.hint = null;
    this.#renderMarks();
  }

  setInteractive(color) { this.interactiveColor = color; this.el.classList.toggle('locked', !color); }

  setArrows(arrows) { this.arrows = arrows || []; this.#renderArrows(); }

  setBadge(badge) { this.badge = badge; this.#renderMarks(); }

  setHint(sq) { this.hint = sq; this.#renderMarks(); }

  #mark(sq, cls, inner = '') {
    const { x, y } = sqToXY(sq, this.orientation);
    return `<div class="mark ${cls}" style="transform:translate(${x * 100}%,${y * 100}%)">${inner}</div>`;
  }

  #renderMarks() {
    let html = '';
    const { last, check } = this.highlights;
    if (last) { html += this.#mark(last.from, 'last') + this.#mark(last.to, 'last'); }
    if (check) html += this.#mark(check, 'check');
    if (this.hint) html += this.#mark(this.hint, 'hint');
    if (this.selected) {
      html += this.#mark(this.selected, 'sel');
      for (const m of this.legalTargets || []) {
        const occupied = this.#pieceAt(m.to);
        html += this.#mark(m.to, occupied ? 'cap' : 'dot');
      }
    }
    if (this.badge) {
      html += this.#mark(this.badge.sq, 'badge-wrap',
        `<span class="badge" style="background:${this.badge.color}">${this.badge.symbol}</span>`);
    }
    this.marksEl.innerHTML = html;
  }

  #renderArrows() {
    const hex = { green: '#7fb04a', orange: '#e58f2a', blue: '#5b8bd9', red: '#ca3431' };
    let svg = '';
    for (const a of this.arrows) {
      const color = hex[a.color] || hex.green;
      const p1 = sqToXY(a.from, this.orientation);
      const p2 = sqToXY(a.to, this.orientation);
      const s = { x: p1.x + 0.5, y: p1.y + 0.5 };
      const e = { x: p2.x + 0.5, y: p2.y + 0.5 };
      const dx = p2.x - p1.x; const dy = p2.y - p1.y;
      // ход конём — Г-образная стрелка (сначала по длинной стороне)
      const pts = [s];
      if ((Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1)) {
        pts.push(Math.abs(dy) > Math.abs(dx) ? { x: s.x, y: e.y } : { x: e.x, y: s.y });
      }
      pts.push(e);
      // острие — почти в центре клетки, основание наконечника — по последнему отрезку
      const prev = pts[pts.length - 2];
      const L = Math.hypot(e.x - prev.x, e.y - prev.y);
      const ux = (e.x - prev.x) / L; const uy = (e.y - prev.y) / L;
      const tip = { x: e.x - ux * 0.12, y: e.y - uy * 0.12 };
      const headLen = 0.42; const headW = 0.25;
      const base = { x: tip.x - ux * headLen, y: tip.y - uy * headLen };
      // начало — чуть вне центра исходной клетки
      const first = pts[1];
      const L0 = Math.hypot(first.x - s.x, first.y - s.y);
      const start = { x: s.x + ((first.x - s.x) / L0) * 0.22, y: s.y + ((first.y - s.y) / L0) * 0.22 };
      const shaft = [start, ...pts.slice(1, -1), base].map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
      const nx = -uy; const ny = ux;
      const head = [tip, { x: base.x + nx * headW, y: base.y + ny * headW }, { x: base.x - nx * headW, y: base.y - ny * headW }]
        .map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
      svg += `<g opacity="0.85"><polyline points="${shaft}" fill="none" stroke="${color}" stroke-width="0.18" stroke-linejoin="round"/>
        <polygon points="${head}" fill="${color}"/></g>`;
    }
    this.arrowsEl.innerHTML = svg;
  }

  #pieceAt(sq) {
    for (const [elp, p] of this.pieces) if (p.sq === sq) return { el: elp, ...p };
    return null;
  }

  #squareFromPoint(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    const x = Math.floor(((clientX - r.left) / r.width) * 8);
    const y = Math.floor(((clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return xyToSq(x, y, this.orientation);
  }

  #select(sq) {
    this.selected = sq;
    this.legalTargets = sq ? this.opts.getMoves(sq) : [];
    this.#renderMarks();
  }

  // вернуть фигуру на клетку, где она числится (после отмены хода)
  #returnPiece(elp) { const p = this.pieces.get(elp); if (p) this.#place(elp, p.sq); }

  async #tryMove(from, to) {
    const targets = this.legalTargets || [];
    const cands = targets.filter((m) => m.to === to);
    if (!cands.length) return false;
    let promotion;
    if (cands.some((m) => m.promotion)) {
      promotion = await this.#askPromotion(to);
      if (!promotion) { this.#select(null); return false; }
    }
    this.#select(null);
    this.opts.onMove(from, to, promotion);
    return true;
  }

  #askPromotion(sq) {
    const color = this.interactiveColor;
    const { x } = sqToXY(sq, this.orientation);
    return new Promise((resolve) => {
      this.promoEl.classList.remove('hidden');
      this.promoEl.innerHTML = `<div class="promo-col" style="left:${x * 12.5}%">${['q', 'n', 'r', 'b']
        .map((t) => `<button data-t="${t}" style="background-image:${pieceUrl(color, t)}"></button>`).join('')}</div>`;
      const done = (v) => {
        this.promoEl.classList.add('hidden');
        this.promoEl.innerHTML = '';
        this.promoEl.onclick = null;
        resolve(v);
      };
      this.promoEl.onclick = (e) => {
        const b = e.target.closest('button');
        done(b ? b.dataset.t : null);
      };
    });
  }

  #bindPointer() {
    let drag = null;
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.interactiveColor) return;
      if (!this.promoEl.classList.contains('hidden')) return;
      const sq = this.#squareFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      const p = this.#pieceAt(sq);
      if (this.selected && this.selected !== sq && (!p || p.color !== this.interactiveColor)) {
        this.#tryMove(this.selected, sq).then((ok) => { if (!ok) this.#select(null); });
        return;
      }
      if (p && p.color === this.interactiveColor) {
        const wasSelected = this.selected === sq;
        this.#select(sq);
        const rect = this.el.getBoundingClientRect();
        drag = { from: sq, el: p.el, startX: e.clientX, startY: e.clientY, rect, moved: false, wasSelected };
        this.el.setPointerCapture(e.pointerId);
        e.preventDefault();
      } else {
        this.#select(null);
      }
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.startX; const dy = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      const size = drag.rect.width / 8;
      const px = e.clientX - drag.rect.left - size / 2;
      const py = e.clientY - drag.rect.top - size / 2;
      drag.el.classList.add('dragging');
      drag.el.style.transform = `translate(${px}px, ${py}px)`;
    });
    const end = (e) => {
      if (!drag) return;
      const d = drag; drag = null;
      d.el.classList.remove('dragging');
      const sq = this.#squareFromPoint(e.clientX, e.clientY);
      if (d.moved) {
        if (sq && sq !== d.from) {
          // Проверяем легальность ДО хода: #tryMove очищает legalTargets и сразу вызывает onMove → setPosition
          const legal = (this.legalTargets || []).some((m) => m.to === sq);
          if (!legal) { this.#place(d.el, d.from); return; }
          d.el.classList.add('noanim');
          this.#place(d.el, sq);
          this.#tryMove(d.from, sq).then((ok) => {
            if (!ok) this.#returnPiece(d.el);
            requestAnimationFrame(() => d.el.classList.remove('noanim'));
          });
        } else {
          this.#place(d.el, d.from);
        }
      } else if (d.wasSelected) {
        this.#select(null);
      }
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
