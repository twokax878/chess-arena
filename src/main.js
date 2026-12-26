import './styles.css';
import { net, OFFLINE, SUPA } from './net.js';
import { offlinePage } from './offline.js';
import { store } from './storage.js';
import { registerRoutes, go, state, refreshUser } from './ui.js';
import { renderHome } from './home.js';
import { renderBots, renderCoach } from './play.js';
import { renderGame } from './game.js';
import { renderPractice } from './practice.js';
import { renderOnline, renderOnlineGame } from './online.js';
import { renderFriends, renderRating, renderTourneys, initNotifications } from './social.js';
import { renderReview } from './review-ui.js';
import { renderHistory, renderTrophies } from './pages.js';
import { renderNardyLobby, renderNardyGame } from './nardy.js';
import { renderLocalChess } from './local-chess.js';

registerRoutes({
  home: renderHome,
  practice: renderPractice,
  online: OFFLINE ? offlinePage('online') : renderOnline,
  onlineGame: OFFLINE ? offlinePage('onlineGame') : renderOnlineGame,
  bots: renderBots,
  coach: renderCoach,
  game: renderGame,
  tourneys: OFFLINE || SUPA ? offlinePage('tourneys') : renderTourneys,
  friends: OFFLINE ? offlinePage('friends') : renderFriends,
  rating: OFFLINE ? offlinePage('rating') : renderRating,
  history: renderHistory,
  trophies: renderTrophies,
  review: renderReview,
  nardy: renderNardyLobby,
  nardyGame: renderNardyGame,
  localChess: renderLocalChess,
});

initNotifications();
net.connect();
net.on('status', refreshUser);
net.on('me', refreshUser);
// Онлайн-партия началась (подбор, вызов друга, турнир) — сразу открываем доску
net.on('game', (m) => {
  if (m.game.status !== 'active') return;
  if (m.game.kind === 'nardy') { if (state.view !== 'nardyGame') go('nardyGame', { mode: 'online', game: m.game }); return; }
  if (state.view !== 'onlineGame') go('onlineGame', m.game);
});

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) { history.replaceState(null, '', location.pathname); store.set('pendingRoom', roomParam); go('online', { join: roomParam }); } else go('home');
