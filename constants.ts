import { Car, Part, Track } from './types';
import carsDataRaw from './cars_data.json';
import racesDataRaw from './races_data.json';
import shopsDataRaw from './shops_data.json';
import rewardsDataRaw from './rewards_data.json';

export const INITIAL_MONEY = 15000;

// Наличие машинок в салонах зависит только от метки редкости:
// редкость 1 → 5 шт., 2 → 4, 3 → 3, 4 → 2, 5 → 1
export const QUANTITY_BY_RARITY: Record<number, number> = { 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 };

// Загружаем машины из спарсенного JSON, добавляем runtime-поля.
// quantity перекрывается правилом редкости — значения в cars_data.json не используются
export const AVAILABLE_CARS: Car[] = carsDataRaw.map((c: any) => ({
  ...c,
  quantity: QUANTITY_BY_RARITY[c.rarity] ?? c.quantity ?? 1,
  color: '#333',
  installedParts: [],
}));

// Загружаем магазины и детали из shops_data.json
export interface ShopInfo {
  brand: string;
  unlockYear: number;
  parts: Part[];
}

export const SHOPS: ShopInfo[] = (shopsDataRaw as any).shops
  .filter((s: any) => s.unlockYear < 9999)
  .map((s: any) => ({
    brand: s.brand,
    unlockYear: s.unlockYear,
    parts: s.parts.map((p: any) => ({ ...p, boosts: p.boosts || {} })),
  }));

// Все детали из всех магазинов (плоский список)
export const SHOP_PARTS: Part[] = SHOPS.flatMap(s => s.parts);

// Бонусные детали 4 уровня (выдаются за достижения)
export const BONUS_PARTS: Part[] = ((shopsDataRaw as any).shops
  .find((s: any) => s.unlockYear === 9999)?.parts || [])
  .map((p: any) => ({ ...p, boosts: p.boosts || {} }));

export const TRACKS: Track[] = [
  { id: 't1', name: 'Ночной Драг', image: 'https://picsum.photos/800/400?grayscale', description: 'Прямая трасса, где решает чистая скорость.',
    weights: { power: 0.3, torque: 0.15, topSpeed: 0.35, acceleration: 0.15, handling: 0.05, offroad: 0 }, weatherModifier: 0.2 },
  { id: 't2', name: 'Тоге Дрифт', image: 'https://picsum.photos/800/400?blur=2', description: 'Узкие повороты на горном перевале.',
    weights: { power: 0.1, torque: 0.1, topSpeed: 0.1, acceleration: 0.15, handling: 0.5, offroad: 0.05 }, weatherModifier: 0.8 },
  { id: 't3', name: 'Грунтовое Ралли', image: 'https://picsum.photos/800/400?sepia', description: 'Грязь, трамплины и гравий.',
    weights: { power: 0.15, torque: 0.15, topSpeed: 0.1, acceleration: 0.1, handling: 0.15, offroad: 0.35 }, weatherModifier: 1.0 },
];

export const MOCK_OPPONENTS: Car[] = [
  { id: 'bot1', name: 'Гонщик Джо', image: '', price: 0, color: '#fca5a5',
    stats: { power: 80, torque: 120, topSpeed: 120, acceleration: 18, handling: 30, offroad: 50 }, installedParts: [], tags: ['Бот'] },
  { id: 'bot2', name: 'Королева Скорости', image: '', price: 0, color: '#93c5fd',
    stats: { power: 300, torque: 400, topSpeed: 200, acceleration: 8, handling: 60, offroad: 20 }, installedParts: [], tags: ['Бот'] },
  { id: 'bot3', name: 'Король Дрифта', image: '', price: 0, color: '#d8b4fe',
    stats: { power: 250, torque: 350, topSpeed: 180, acceleration: 9, handling: 100, offroad: 20 }, installedParts: [], tags: ['Бот'] },
  { id: 'bot4', name: 'Чемпион Мира', image: '', price: 0, color: '#ffd700',
    stats: { power: 600, torque: 700, topSpeed: 320, acceleration: 3.5, handling: 140, offroad: 30 }, installedParts: [], tags: ['Бот'] },
];

// Генерируем эпохи из данных машин
const yearsSet = new Set(carsDataRaw.map((c: any) => c.year).filter(Boolean));
export const EPOCHS = Array.from(yearsSet).sort((a: any, b: any) => a - b).map((y: any) => ({ year: y, label: String(y) }));

export const getUnlockedBrands = (currentYear: number): Set<string> => {
  return new Set(SHOPS.filter(s => s.unlockYear <= currentYear).map(s => s.brand));
};

// Данные гонок
export const RACES_DATA = racesDataRaw as any;

// Последняя эпоха чемпионата (2022) — после неё начинается «Последний заезд»
export const FINAL_YEAR: number = Math.max(
  ...(RACES_DATA.epochs || []).map((e: any) => Number(e.year) || 0),
  2022,
);

// Условный год этапа «Последний заезд» (после окончания сезона 2022):
// Воскресенье — день закупок и открыто расписание, Понедельник — 14 финальных гонок
export const LAST_RACE_YEAR: number = FINAL_YEAR + 2;

const LAST_RACE_WEIGHTS = {
  power: 1,
  torque: 1,
  topSpeed: 1,
  acceleration: 1,
  handling: 1,
  offroad: 1,
};

export interface LastRaceTrackDef {
  name: string;
  weights: typeof LAST_RACE_WEIGHTS;
  requirement: string;
}

export const LAST_RACE_TRACKS: LastRaceTrackDef[] = [
  { name: 'Последний заезд #1', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'купе + 60ые' },
  { name: 'Последний заезд #2', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'внедорожник + 70-ые' },
  { name: 'Последний заезд #3', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'хэтчбек + 80-ые' },
  { name: 'Последний заезд #4', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'седан + 90-ые' },
  { name: 'Последний заезд #5', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'комфорт + 00-ые' },
  { name: 'Последний заезд #6', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'hot hatch + 10-ые' },
  { name: 'Последний заезд #7', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'widow maker' },
  { name: 'Последний заезд #8', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'muscle car + 60-ые' },
  { name: 'Последний заезд #9', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'автоспорт + 70-ые' },
  { name: 'Последний заезд #10', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'коллекция + 80-ые' },
  { name: 'Последний заезд #11', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'Италия + 90-ые' },
  { name: 'Последний заезд #12', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'Германия + 00-ые' },
  { name: 'Последний заезд #13', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'Франция + 10-ые' },
  { name: 'Последний заезд #14', weights: { ...LAST_RACE_WEIGHTS }, requirement: 'США + 20-ые' },
];

function ptsTable(points: number[]): RewardEntry[] {
  return points.map((p, idx) => ({ place: idx + 1, money: 0, points: p, prizes: 0 }));
}

export const LAST_RACE_REWARDS: Record<string, RewardEntry[]> = {
  '3': ptsTable([10, 5, 2]),
  '4': ptsTable([10, 6, 4, 2]),
  '5': ptsTable([10, 7, 5, 3, 1]),
  '6': ptsTable([10, 8, 6, 4, 2, 1]),
  '7': ptsTable([10, 8, 6, 5, 3, 2, 1]),
  '8': ptsTable([10, 8, 7, 5, 4, 3, 2, 1]),
};

export const MIN_RULES_PLAYERS = 3;
export const MAX_RULES_PLAYERS = 8;

// Эффективное число игроков для расчёта таблиц наград, призов и автосалонов:
// при выходе игроков правила пересчитываются под актуальное число (напр. 7 → 6),
// но не ниже минимального порога 3 (если осталось 2 игрока — действуют правила для 3).
export function getEffectivePlayerCount(actualPlayerCount: number): number {
  return Math.max(MIN_RULES_PLAYERS, Math.min(MAX_RULES_PLAYERS, actualPlayerCount));
}

export function getLastRaceRewards(playerCount: number): RewardEntry[] {
  const clamped = getEffectivePlayerCount(playerCount);
  return LAST_RACE_REWARDS[String(clamped)] || LAST_RACE_REWARDS['3'];
}

// Данные наград по количеству игроков
export interface RewardEntry {
  place: number;
  money: number;
  points: number;
  prizes: number;
}

export interface RewardsForPlayerCount {
  city: RewardEntry[];
  national: RewardEntry[];
  worldSaturday: RewardEntry[];
  worldBonus: RewardEntry[];
  worldMain: RewardEntry[];
  tournament: RewardEntry[];
  qualification?: RewardEntry[];
  worldSaturdayEntryFee?: number;
}

export const REWARDS_DATA: Record<string, RewardsForPlayerCount> = rewardsDataRaw as any;

// Получить награды для конкретного количества игроков
export function getRewards(playerCount: number): RewardsForPlayerCount {
  const clamped = getEffectivePlayerCount(playerCount);
  return REWARDS_DATA[String(clamped)] || REWARDS_DATA['3'];
}

export interface TournamentTrack {
  name: string;
  weights: {
    power: number;
    torque: number;
    topSpeed: number;
    acceleration: number;
    handling: number;
    offroad: number;
  };
  weatherModifier: number;
}

export interface TournamentDef {
  name: string;
  years: number[];
  sections: TournamentTrack[];
}

function tTrack(name: string, p: number, t: number, s: number, a: number, h: number, o: number): TournamentTrack {
  const sum = p + t + s + a + h + o;
  return {
    name,
    weights: { power: p/sum, torque: t/sum, topSpeed: s/sum, acceleration: a/sum, handling: h/sum, offroad: o/sum },
    weatherModifier: 0.5 // среднее влияние погоды
  };
}

export const TOURNAMENTS_DATA: TournamentDef[] = [
  {
    name: "Ралли Мексики",
    years: [1964, 1996],
    sections: [
      tTrack("Песок", 1, 4, 0, 1, 3, 6),
      tTrack("Сельская дорога", 2, 2, 2, 4, 3, 2),
      tTrack("Асфальт", 3, 2, 4, 4, 2, 0)
    ]
  },
  {
    name: "Ралли Сибири",
    years: [1972, 2004],
    sections: [
      tTrack("Асфальт", 2, 2, 3, 4, 4, 0),
      tTrack("Грунтовка", 2, 2, 1, 3, 3, 4),
      tTrack("Снег", 0, 4, 0, 0, 3, 8)
    ]
  },
  {
    name: "Ралли Финляндии",
    years: [1980, 2012],
    sections: [
      tTrack("Снег", 0, 4, 0, 0, 3, 8),
      tTrack("Асфальт", 3, 2, 4, 4, 2, 0),
      tTrack("Снег", 1, 3, 0, 2, 3, 6)
    ]
  },
  {
    name: "Ралли Франции",
    years: [1988, 2020],
    sections: [
      tTrack("Асфальт", 2, 2, 2, 4, 4, 1),
      tTrack("Грунтовка", 2, 3, 1, 3, 3, 3),
      tTrack("Сельская дорога", 3, 2, 2, 3, 3, 2)
    ]
  },
  {
    name: "Гонка Чемпионов",
    years: [1968, 1976, 1984, 1992, 2000, 2008, 2016],
    sections: [
      tTrack("Взлётная полоса", 3, 2, 6, 4, 0, 0),
      tTrack("Pikes Peak", 2, 3, 1, 3, 5, 1),
      tTrack("Нюрбургринг", 3, 2, 4, 3, 3, 0)
    ]
  }
];
