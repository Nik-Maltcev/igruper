export type StatType = 'power' | 'torque' | 'topSpeed' | 'acceleration' | 'handling' | 'offroad';

export interface CarStats {
  power: number;        // Мощность, лс
  torque: number;       // Крутящий момент, Нм
  topSpeed: number;     // Скорость, км/ч
  acceleration: number; // Разгон 0-100, сек (меньше = лучше)
  handling: number;     // Управляемость
  offroad: number;      // Проходимость
}

export interface Car {
  id: string;
  name: string;
  image: string;
  price: number;
  stats: CarStats;
  coefficients?: CarStats;  // Коэффициенты для процентных бустов от запчастей
  installedParts: Part[];
  color: string;
  tags?: string[];      // Метки: "Классика", "Спорт", "Внедорожник" и т.д.
  originalId?: string;  // Оригинальный ID из каталога (для проверки дубликатов)
  epoch?: number;       // Эпоха (60, 70, 80...)
  page?: number;        // Страница в каталоге (1-5)
  year?: number;        // Год появления в салоне (1960, 1962, ...)
  dealer?: string;      // Салон: АЛЬФА, БЕТА, ГАММА, ДЕЛЬТА
  quantity?: number;    // Количество в наличии
  roadType?: string;    // Тип дороги: У, Г, В, С
  carClass?: string;    // Класс: A, B, C, D, E, S
  rarity?: number;      // Редкость: 1-5
  lockedForTournament?: boolean; // Заблокирована ли машина на турнире
  purchaseDay?: number;          // День покупки (нельзя продать в тот же день)
}

export interface PartBoosts {
  power?: number;           // +лс (абсолют)
  torque?: number;          // +Нм (абсолют)
  topSpeed?: number;        // +км/ч (абсолют)
  handling?: number;        // +управляемость (абсолют)
  offroad?: number;         // +проходимость (абсолют)
  // Процентные модификаторы
  powerPct?: number;        // % к мощности
  torquePct?: number;       // % к крутящему моменту
  topSpeedPct?: number;     // % к скорости
  accelerationPct?: number; // % к разгону (положительное = улучшение, т.е. уменьшение времени)
}

export type PartSlot = 'tires' | 'camshaft' | 'differential' | 'turbo' | 'compressor' | 'intercooler';

export interface Part {
  id: string;
  name: string;
  boosts: PartBoosts;   // Влияние на все характеристики сразу
  price: number;
  icon: string;
  brand?: string;
  tier?: number;
  description?: string;
  slot?: PartSlot;       // Слот: только одна деталь этого типа на машину
  requires?: PartSlot;   // Пререквизит: нужна деталь этого слота для установки
}

export interface Track {
  id: string;
  name: string;
  image: string;
  description: string;
  weights: {
    power: number;
    torque: number;
    topSpeed: number;
    acceleration: number;
    handling: number;
    offroad: number;
  };
  weatherModifier: number; // 0 none, 1 high impact
}

export interface RaceResult {
  carId: string;
  carName: string;
  position: number;
  time: number;
  earnings: number;
  points: number;
  playerName?: string;
  tireType?: string;        // эффективный тип шин в заезде (У/Г/В/С)
  rainAffected?: boolean;   // дождь влияет из-за шин — тучка над машинкой
  didNotStart?: boolean;    // слики на тяжёлом покрытии или упр./прох. ниже нуля в дождь: не едет, без наград
  dnsReason?: 'slicks' | 'handling' | 'offroad' | 'both'; // причина схода в дождь
  pointsBased?: boolean;    // слалом/дрифт: в time лежат баллы (больше = лучше), а не секунды
}

export interface PlayerState {
  money: number;
  garage: Car[];
  history: RaceResult[];
}

// --- Multiplayer Types ---

export type RoomStatus = 'WAITING' | 'PLAYING' | 'FINISHED';
export type RoomPhase = 'LOBBY' | 'TUNING' | 'RACE_SETUP' | 'RACING' | 'RESULTS' | 'DEALER';

export interface RaceWeather {
  isRaining: boolean;
  rainyTrackIdx: number | null; // индекс трассы в дне (0, 1 или 2), где идет дождь
}

export type WeekDay = 'FRIDAY' | 'SATURDAY' | 'SUNDAY' | 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY';

export interface Room {
  id: string;
  code: string;
  status: RoomStatus;
  host_id: string;
  current_day: number;       // Игровой день (0=лобби, 1=пятница старт...)
  current_year: number;      // Текущий игровой год (1960, 1962...)
  phase: RoomPhase;
  day_started_at: string | null;
  week_started_at: string | null;
  created_at: string;
  max_players: number;
  race_weather?: RaceWeather | null;
  leader_id?: string | null;
  leader_streak?: number;
  tournament_state?: TournamentState | null; // Состояние текущего турнира
}

// Запись о прохождении турнира одним участником
export interface TournamentEntry {
  playerId: string;
  carId: string;
  sectionTimes: number[]; // время по участкам (0 - Вт, 1 - Чт, 2 - Сб)
  totalTime: number; // сумма времен
}

export interface TournamentState {
  tournamentName: string; // название турнира (напр. "Гонка Чемпионов")
  entries: TournamentEntry[];
  completedSections: number; // 0..3 (сколько участков проехали)
}

export interface PrizeDiscount {
  id: string;
  type: 'discount';
  dealer: string;       // АЛЬФА | БЕТА | ГАММА | ДЕЛЬТА
  discount: number;     // 15
  name: string;         // "Скидка 15% — АЛЬФА"
  icon: string;
}

// Денежный приз бонусной гонки: начисляется на баланс, на склад не попадает
export interface MoneyPrize {
  id: string;
  type: 'money';
  amount: number;       // 12000 | 17000
  name: string;         // "Денежный приз $12 000"
  icon: string;         // 💰
}

export type Prize = Part | PrizeDiscount | MoneyPrize;

// Отложенные награды гоночного дня: копятся при запуске гонок,
// выдаются после просмотра результатов или автоматически при смене дня
export interface PendingRewards {
  day: number;
  money: number;
  points: number;
  prizes: (Part | PrizeDiscount)[];
  notes?: string[];      // пояснения для чата (итоги турнира и т.п.)
}

export interface RoomPlayer {
  id: string;
  room_id: string;
  username: string;
  is_host: boolean;
  money: number;
  garage: Car[];
  storage: (Part | PrizeDiscount)[];
  points: number;
  is_ready: boolean;
  shop_visits: Record<string, string>;
  joined_at: string;
  auth_uid?: string;
  pending_rewards?: PendingRewards | null;
}

export interface RaceEntry {
  id: string;
  room_id: string;
  player_id: string;
  race_id: string;
  car_id: string;
  day: number;
}

export interface ChatMessage {
  id: string;
  room_id: string;
  player_id: string | null;
  username: string;
  message: string;
  type: 'user' | 'system';
  created_at: string;
}

export type GamePhase = 'PREPARATION' | 'RACE_DAY' | 'RACING' | 'RESULTS';
export type View = 'DASHBOARD' | 'GARAGE' | 'DEALER' | 'SHOP' | 'AUCTION' | 'WORKLIST' | 'PLAYERS' | 'RULES' | 'HISTORY' | 'MULTIPLAYER' | 'SCHEDULE' | 'RACE_RESULTS' | 'TRADE' | 'TUTORIAL';

export interface TradeOffer {
  id: string;            // UUID строки в БД (race_day_results.id)
  roomId: string;
  sellerId: string;
  sellerName: string;
  itemType: 'car' | 'part';
  car?: Car;
  part?: Part;
  price: number;
  declinedBy: string[];  // ID игроков, нажавших «Отказаться»
  createdAt: string;
}

export interface ClaimedAchievement {
  id: string;            // UUID строки в БД (race_day_results.id)
  achievementId: string; // ID достижения (french_tickler, oldtimer, ...)
  title: string;
  description: string;
  winnerId: string;
  winnerName: string;
  reward: number;
  claimedAt: string;
}

export interface RaceDayResult {
  id?: string;
  room_id: string;
  day: number;
  race_id: string;
  race_name: string;
  results: RaceResult[];
  weather: 'SUNNY' | 'RAIN' | 'STORM';
}

export interface FinalStanding {
  playerId: string;
  authUid?: string;
  username: string;
  points: number;
  money: number;
  place: number;
}
