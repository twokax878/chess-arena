// Обёртка над Stockfish (Web Worker, UCI). Задачи выполняются строго по очереди.

const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish.js`;

export class Engine {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.listeners = new Set();
    this.worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : String(e.data ?? '');
      for (const fn of [...this.listeners]) fn(line);
    };
    this.queue = Promise.resolve();
    this.current = {};
    this.ready = this.#init();
  }

  send(cmd) { this.worker.postMessage(cmd); }

  waitFor(pred) {
    return new Promise((resolve) => {
      const fn = (line) => {
        if (pred(line)) { this.listeners.delete(fn); resolve(line); }
      };
      this.listeners.add(fn);
    });
  }

  async #init() {
    this.send('uci');
    await this.waitFor((l) => l === 'uciok');
    this.send('setoption name Hash value 32');
    await this.isReady();
  }

  async isReady() {
    this.send('isready');
    await this.waitFor((l) => l === 'readyok');
  }

  #setOptions(options = {}) {
    for (const [k, v] of Object.entries(options)) {
      if (this.current[k] === String(v)) continue;
      this.current[k] = String(v);
      this.send(`setoption name ${k} value ${v}`);
    }
  }

  newGame() {
    this.queue = this.queue.then(async () => {
      await this.ready;
      this.send('ucinewgame');
      await this.isReady();
    });
    return this.queue;
  }

  // Возвращает { bestmove, lines: [{ multipv, depth, score:{cp|mate}, pv:[uci...] }] }
  // Оценка — с точки зрения стороны, которая ходит.
  analyse(fen, { depth, movetime, multipv = 1, options = {} } = {}) {
    const job = this.queue.then(async () => {
      await this.ready;
      this.#setOptions({ ...options, MultiPV: multipv });
      await this.isReady();
      const lines = [];
      const onInfo = (line) => {
        if (!line.startsWith('info') || !line.includes(' pv ')) return;
        if (line.includes('lowerbound') || line.includes('upperbound')) return;
        const t = line.split(' ');
        const info = { multipv: 1 };
        for (let i = 1; i < t.length; i++) {
          const k = t[i];
          if (k === 'depth') info.depth = +t[++i];
          else if (k === 'multipv') info.multipv = +t[++i];
          else if (k === 'score') {
            const type = t[++i]; const val = +t[++i];
            info.score = type === 'mate' ? { mate: val } : { cp: val };
          } else if (k === 'pv') { info.pv = t.slice(i + 1); break; }
        }
        lines[info.multipv - 1] = info;
      };
      this.listeners.add(onInfo);
      this.send(`position fen ${fen}`);
      let go = 'go';
      if (depth) go += ` depth ${depth}`;
      if (movetime) go += ` movetime ${movetime}`;
      this.send(go);
      const bm = await this.waitFor((l) => l.startsWith('bestmove'));
      this.listeners.delete(onInfo);
      const bestmove = bm.split(' ')[1];
      return { bestmove: bestmove === '(none)' ? null : bestmove, lines: lines.filter(Boolean) };
    });
    this.queue = job.catch(() => {});
    return job;
  }

  stop() { this.send('stop'); }

  terminate() { this.worker.terminate(); }
}
