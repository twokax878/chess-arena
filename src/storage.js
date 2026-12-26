// Локальное хранилище: партии, кубки, настройки.
const GAMES = 'chess.games.v1';
const TROPHIES = 'chess.trophies.v1';

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } };

export const store = {
  games: () => read(GAMES, []),
  getGame: (id) => read(GAMES, []).find((g) => g.id === id),
  saveGame(game) {
    const all = read(GAMES, []).filter((g) => g.id !== game.id);
    all.unshift(game);
    write(GAMES, all.slice(0, 200));
  },
  deleteGame(id) { write(GAMES, read(GAMES, []).filter((g) => g.id !== id)); },
  trophies: () => read(TROPHIES, {}),
  addTrophy(botId) {
    const t = read(TROPHIES, {});
    if (!t[botId]) t[botId] = Date.now();
    write(TROPHIES, t);
  },
  get: (k, d) => read(`chess.${k}`, d),
  set: (k, v) => write(`chess.${k}`, v),
};
