import { avatarSvg, svgUrl } from './avatars.js';

// Сила ботов:
//  1–5  — собственный «человеческий» выбор хода: Stockfish на малой глубине
//         с несколькими вариантами (MultiPV), случайный выбор с весами и шанс зевка.
//  6–9  — встроенное ограничение силы Stockfish (UCI_Elo).
//  10   — Stockfish на полной силе.
export const BOTS = [
  {
    id: 'timur', level: 1, name: 'Тимур', title: 'Школьник', elo: 250,
    tier: 'bronze', cup: 'Кубок «Первый шаг»',
    bio: 'Пятый класс, очки, рюкзак с динозавром. Знает, как ходит конь… почти всегда.',
    hello: 'Привет! Я только вчера научился делать рокировку!',
    win: 'Ура! Я выиграл! Расскажу маме!', lose: 'Ой… А можно ещё раз?',
    style: { depth: 1, multipv: 10, temp: 320, blunder: 0.38, think: [500, 1100] },
    avatar: { bg: '#4f8a6e', skin: '#f3cba7', hair: '#4a2f1d', hairStyle: 'spiky', glasses: true, shirt: '#e2683c', mouth: 'grin' },
  },
  {
    id: 'sonya', level: 2, name: 'Соня', title: 'Шахматный кружок', elo: 500,
    tier: 'bronze', cup: 'Кубок «Кружок»',
    bio: 'Ходит в кружок по вторникам. Обожает ставить вилки конём — и иногда забывает про ферзя.',
    hello: 'Наш тренер говорит: сначала развивай фигуры! Посмотрим, кто кого.',
    win: 'Вилочка сработала!', lose: 'Хорошая партия! Я запишу её в тетрадку.',
    style: { depth: 2, multipv: 8, temp: 220, blunder: 0.22, think: [600, 1300] },
    avatar: { bg: '#8a5fb0', skin: '#f6d3b4', hair: '#c8743a', hairStyle: 'bob', shirt: '#2e6ea6', mouth: 'smile' },
  },
  {
    id: 'grandpa', level: 3, name: 'Дед Матвей', title: 'Король парка', elo: 750,
    tier: 'bronze', cup: 'Кубок «Скамейка в парке»',
    bio: 'Сорок лет играет на одной и той же скамейке. Любит атаковать и не любит отдавать ходы назад.',
    hello: 'Садись, внучок. Только чур без «перехаживаний»!',
    win: 'Эх, молодёжь! Приходи ещё.', lose: 'Ну ты даёшь! Давно меня так не обыгрывали.',
    style: { depth: 4, multipv: 6, temp: 140, blunder: 0.12, think: [700, 1500] },
    avatar: { bg: '#7a6a4f', skin: '#eec39e', hair: '#d9d4cc', hairStyle: 'bald', beard: '#e7e2da', cap: '#4b5d43', shirt: '#6b4b34', mouth: 'smirk' },
  },
  {
    id: 'liza', level: 4, name: 'Лиза', title: 'Студентка', elo: 1000,
    tier: 'silver', cup: 'Серебряный кубок «Сессия»',
    bio: 'Играет в перерывах между парами. Хорошо считает короткие варианты.',
    hello: 'У меня перерыв 15 минут. Успеем?',
    win: 'Успела! Мат до конца перемены.', lose: 'Опаздываю на пару, но партия того стоила!',
    style: { depth: 6, multipv: 5, temp: 85, blunder: 0.06, think: [700, 1600] },
    avatar: { bg: '#3f7d9c', skin: '#f2c8a2', hair: '#2b1d14', hairStyle: 'long', shirt: '#c9a44a', mouth: 'smile' },
  },
  {
    id: 'rustam', level: 5, name: 'Рустам', title: 'Клубный игрок', elo: 1250,
    tier: 'silver', cup: 'Серебряный кубок «Клуб»',
    bio: 'Завсегдатай шахматного клуба. Знает пару дебютов и не прощает висящих фигур.',
    hello: 'В клубе меня зовут «Сицилианец». Начнём?',
    win: 'Не расстраивайся, в клубе всё бывает.', lose: 'Сильно сыграно. Пожмём руки!',
    style: { depth: 8, multipv: 4, temp: 50, blunder: 0.03, think: [800, 1800] },
    avatar: { bg: '#a0493f', skin: '#d9a77f', hair: '#1c1510', hairStyle: 'short', beard: '#1c1510', shirt: '#2c3e50', mouth: 'flat' },
  },
  {
    id: 'irina', level: 6, name: 'Ирина', title: 'Капитан команды', elo: 1500,
    tier: 'silver', cup: 'Серебряный кубок «Капитан»',
    bio: 'Капитан городской команды. Играет спокойно и наказывает за каждую неточность.',
    hello: 'Посмотрим, чего ты стоишь. Удачи!',
    win: 'Командная победа! Хорошая попытка.', lose: 'Беру тебя в команду!',
    style: { elo: 1500, movetime: 700, think: [900, 1800] },
    avatar: { bg: '#2f6f5f', skin: '#f4cfae', hair: '#7a3b1e', hairStyle: 'bun', shirt: '#9c2f3a', mouth: 'smirk', brows: true },
  },
  {
    id: 'karl', level: 7, name: 'Профессор Карл', title: 'Теоретик', elo: 1800,
    tier: 'gold', cup: 'Золотой кубок «Кафедра»',
    bio: 'Преподаёт математику и пишет книги о шахматных окончаниях. Каждый ход — по формуле.',
    hello: 'Шахматы — это геометрия с характером. Прошу.',
    win: 'Что и требовалось доказать.', lose: 'Элегантно! Добавлю эту партию в лекцию.',
    style: { elo: 1800, movetime: 900, think: [1000, 2000] },
    avatar: { bg: '#4d4a7a', skin: '#eec7a3', hair: '#b7b2aa', hairStyle: 'side', glasses: true, beard: '#b7b2aa', shirt: '#3b3b3b', mouth: 'flat' },
  },
  {
    id: 'aliya', level: 8, name: 'Алия', title: 'Международный мастер', elo: 2100,
    tier: 'gold', cup: 'Золотой кубок «Мастер»',
    bio: 'Чемпионка страны среди юниоров. Атакует короля так, что дрожит доска.',
    hello: 'Обещаю интересную партию. Не зевай!',
    win: 'Спасибо за игру. Атака решила всё.', lose: 'Браво! Это был уровень мастера.',
    style: { elo: 2100, movetime: 1100, think: [1100, 2200] },
    avatar: { bg: '#b0712f', skin: '#d8a882', hair: '#120c08', hairStyle: 'long', headband: '#e8e1d4', shirt: '#1f4e5f', mouth: 'smile', brows: true },
  },
  {
    id: 'viktor', level: 9, name: 'Виктор', title: 'Гроссмейстер', elo: 2500,
    tier: 'gold', cup: 'Золотой кубок «Гроссмейстер»',
    bio: 'Гроссмейстер со стальными нервами. Видит на десять ходов вперёд и почти не ошибается.',
    hello: 'Я готов. Ваш ход… или мой.',
    win: 'Хорошая борьба. Работайте над эндшпилем.', lose: 'Невероятно. Снимаю шляпу.',
    style: { elo: 2500, movetime: 1300, think: [1200, 2400] },
    avatar: { bg: '#2c3a4a', skin: '#e9bf9a', hair: '#2a2420', hairStyle: 'short', beard: '#3a322c', shirt: '#7a1f2b', mouth: 'flat', brows: true },
  },
  {
    id: 'maximus', level: 10, name: 'Максимус', title: 'Профессионал · Чемпион', elo: 3200,
    tier: 'diamond', cup: 'Бриллиантовый кубок «Чемпион»',
    bio: 'Абсолютный чемпион арены. Играет в полную силу движка. Победить его — легенда.',
    hello: 'Я не проигрывал 1000 партий подряд. Попробуешь?',
    win: 'Как и ожидалось.', lose: 'Ты… победил меня? Это войдёт в историю.',
    style: { full: true, movetime: 2200, think: [800, 1600] },
    avatar: { bg: '#141820', skin: '#e2b48d', hair: '#0e0e10', hairStyle: 'side', crown: true, shirt: '#c9a227', mouth: 'smirk', brows: true },
  },
];

BOTS.forEach((b) => { b.avatarUrl = svgUrl(avatarSvg(b.avatar)); });

export function getBot(id) {
  return BOTS.find((b) => b.id === id) || BOTS[0];
}

// Перевод оценки в «очки» для выбора хода (с точки зрения бота).
function scoreValue(score) {
  if (!score) return 0;
  if (score.mate != null) return score.mate > 0 ? 100000 - score.mate * 100 : -100000 - score.mate * 100;
  return score.cp;
}

// Выбор хода ботом. chess — экземпляр chess.js с текущей позицией.
export async function chooseBotMove(engine, bot, chess, { maxMs = Infinity } = {}) {
  const s = bot.style;
  const fen = chess.fen();
  const legal = chess.moves({ verbose: true });
  if (legal.length === 1) return legal[0].lan;

  if (s.full || s.elo) {
    const opts = s.full
      ? { 'UCI_LimitStrength': 'false', 'Skill Level': 20 }
      : { 'UCI_LimitStrength': 'true', 'UCI_Elo': s.elo };
    const res = await engine.analyse(fen, { movetime: Math.max(80, Math.min(s.movetime, maxMs)), multipv: 1, options: opts });
    return res.bestmove;
  }

  // «Человеческие» уровни
  if (Math.random() < s.blunder) {
    // Случайный ход, но новички чаще берут фигуры и дают шахи.
    const juicy = legal.filter((m) => m.captured || m.san.includes('+'));
    const pool = juicy.length && Math.random() < 0.5 ? juicy : legal;
    return pool[Math.floor(Math.random() * pool.length)].lan;
  }

  const res = await engine.analyse(fen, {
    depth: s.depth, multipv: Math.min(s.multipv, legal.length),
    options: { 'UCI_LimitStrength': 'false', 'Skill Level': 20 },
  });
  const lines = res.lines.filter((l) => l && l.pv && l.pv.length);
  if (!lines.length) return res.bestmove;
  const best = Math.max(...lines.map((l) => scoreValue(l.score)));
  const weights = lines.map((l) => Math.exp(Math.max(-30, (scoreValue(l.score) - best) / s.temp)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < lines.length; i++) {
    r -= weights[i];
    if (r <= 0) return lines[i].pv[0];
  }
  return lines[0].pv[0];
}

// Тренеры: играют на своём уровне, дают подсказки и оценивают каждый ваш ход.
export const COACHES = [
  {
    id: 'coach-anna', name: 'Тренер Анна', title: 'Для новичков', elo: 600, level: 'Начальный',
    bio: 'Терпеливо объясняет основы: как развивать фигуры, не зевать и ставить первые маты.',
    hello: 'Привет! Играем спокойно. Если сомневаешься — жми на лампочку, я подскажу.',
    style: { depth: 3, multipv: 6, temp: 160, blunder: 0.1, think: [700, 1300] },
    avatar: { bg: '#2f7d6d', skin: '#f4cfae', hair: '#6b3a1e', hairStyle: 'bun', glasses: true, shirt: '#f2c14e', mouth: 'smile' },
  },
  {
    id: 'coach-marat', name: 'Тренер Марат', title: 'Средний уровень', elo: 1200, level: 'Средний',
    bio: 'Учит тактике и планам: вилки, связки, атака на короля. Отмечает каждую неточность.',
    hello: 'Покажи, как ты считаешь варианты. Я буду оценивать каждый ход.',
    style: { depth: 7, multipv: 4, temp: 60, blunder: 0.03, think: [800, 1500] },
    avatar: { bg: '#3b5b8c', skin: '#d9a77f', hair: '#1c1510', hairStyle: 'short', beard: '#1c1510', shirt: '#e8e1d4', mouth: 'smirk' },
  },
  {
    id: 'coach-oleg', name: 'Гроссмейстер Олег', title: 'Продвинутый', elo: 2000, level: 'Продвинутый',
    bio: 'Готовит к турнирам: стратегия, эндшпиль, точный расчёт. Строгий, но честный.',
    hello: 'Посмотрим, насколько точно ты играешь. Подсказки — по запросу.',
    style: { elo: 2000, movetime: 900, think: [900, 1700] },
    avatar: { bg: '#4a3a5c', skin: '#eec7a3', hair: '#b7b2aa', hairStyle: 'side', glasses: true, beard: '#b7b2aa', shirt: '#2c2c34', mouth: 'flat', brows: true },
  },
];
COACHES.forEach((c) => { c.avatarUrl = svgUrl(avatarSvg(c.avatar)); c.coach = true; });
export const getCoach = (id) => COACHES.find((c) => c.id === id) || COACHES[0];
