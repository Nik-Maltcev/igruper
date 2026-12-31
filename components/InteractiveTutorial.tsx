import React, { useState, useMemo, useCallback } from 'react';
import {
  AVAILABLE_CARS,
  RACES_DATA,
  SHOPS,
  TOURNAMENTS_DATA,
  getRewards,
} from '../constants';
import {
  Car,
  ClaimedAchievement,
  Part,
  PrizeDiscount,
  RaceDayResult,
  RaceEntry,
  RaceWeather,
  RoomPhase,
  RoomPlayer,
  TournamentEntry,
  TournamentState,
  TradeOffer,
} from '../types';
import { getEffectiveStats, simulateRace } from '../services/gameEngine';
import {
  POWER_CATEGORIES,
  consumeDiscounts,
  getPowerCategoryIndex,
  getScheduleDay,
} from '../services/multiplayer';
import { getPartBaseName } from '../services/prizeService';
import { playEffect } from '../services/sound';
import Garage from './Garage';
import Marketplace from './Marketplace';
import Dealer from './Dealer';
import RaceCenter from './RaceCenter';
import RaceSchedule from './RaceSchedule';
import RaceResults from './RaceResults';
import Players from './Players';
import Trade from './Trade';
import Rules from './Rules';
import CatchupSupportNotice from './CatchupSupportNotice';
import AchievementNotice from './AchievementNotice';
import AnimatedMoney from './AnimatedMoney';

interface InteractiveTutorialProps {
  onBack: () => void;
}

type SubScreen =
  | 'MENU'
  | 'GARAGE'
  | 'SHOP'
  | 'DEALER'
  | 'WORKLIST'
  | 'SCHEDULE'
  | 'PLAYERS'
  | 'TRADE'
  | 'RULES'
  | 'RACE_RESULTS';

const ROOM_ID = 'tutorial-room';
const ME_ID = 'tut-me';
const GAME_YEAR = 1960;

const DAY_PILLS: { day: number; short: string; title: string; phase: RoomPhase }[] = [
  { day: 4, short: 'ПН', title: 'Понедельник · Тюнинг', phase: 'TUNING' },
  { day: 5, short: 'ВТ', title: 'Вторник · Городские гонки + Турнир', phase: 'RACE_SETUP' },
  { day: 6, short: 'СР', title: 'Среда · Тюнинг перед дождём', phase: 'TUNING' },
  { day: 7, short: 'ЧТ', title: 'Четверг · Национальные (🌧 Дождь)', phase: 'RACE_SETUP' },
  { day: 8, short: 'ПТ', title: 'Пятница · Торговля и Склад', phase: 'TUNING' },
  { day: 9, short: 'СБ', title: 'Суббота · Мировая Серия (3 гонки)', phase: 'RACE_SETUP' },
  { day: 10, short: 'ВС', title: 'Воскресенье · Автосалон', phase: 'DEALER' },
];

function cloneCar(origId: string, instanceId: string, installedParts: Part[] = []): Car {
  const found =
    AVAILABLE_CARS.find((c) => c.id === origId) ||
    AVAILABLE_CARS.find((c) => c.year && c.year <= 1960) ||
    AVAILABLE_CARS[0];
  return {
    ...found,
    id: instanceId,
    originalId: found.id,
    installedParts: installedParts.map((p) => ({ ...p })),
  };
}

function findShopPart(predicate: (p: Part) => boolean): Part | null {
  for (const s of SHOPS) {
    for (const p of s.parts) {
      if (predicate(p)) return { ...p };
    }
  }
  return null;
}

function buildSlicksPart(): Part {
  return (
    findShopPart((p) => p.slot === 'tires' && p.name.toLowerCase().includes('слик')) || {
      id: 'tut-slicks-1',
      name: 'Шины Слики 1',
      brand: 'Trash Shopito',
      price: 1200,
      icon: '🛞',
      slot: 'tires',
      description: 'Максимальный зацеп по сухому асфальту, но в дождь на грунте не стартуют',
      boosts: { handling: 10, accelerationPct: 5 },
    }
  );
}

function buildFridayTradePart(): Part {
  return (
    findShopPart((p) => p.name.includes('2') && p.slot !== 'tires' && !p.requires) || {
      id: 'tut-prize-ecu-2',
      name: 'Спортивный распредвал 2',
      brand: 'Приз Бонусной гонки',
      price: 3800,
      icon: '⚙️',
      slot: 'camshaft',
      description: 'Редкая деталь на тир выше магазинов 1960 года',
      boosts: { power: 24, topSpeed: 12, accelerationPct: 6 },
    }
  );
}

function buildBonusPrizePart(): Part {
  return (
    findShopPart((p) => p.name.includes('2') && !p.slot && !p.requires) || {
      id: 'tut-bonus-exhaust-2',
      name: 'Выпускной коллектор 2',
      brand: 'Приз Мировой Серии',
      price: 4200,
      icon: '🔩',
      description: 'Уникальная призовая деталь Бонусной гонки',
      boosts: { power: 20, torque: 25, topSpeed: 10 },
    }
  );
}

function buildStarterSetup() {
  const slicks = buildSlicksPart();

  // Гараж игрока:
  // 1) Французский хэтчбек класса A (16 слотов) — подходит во Вторник (хэтчбек / Франция)
  const myHatch = cloneCar('citroen_2_cv_4x4_sahara', 'my-sahara');
  // 2) Немецкое купе класса B — подходит во Вторник (купе), Четверг и сразу во ВСЕ 3 гонки Субботы (вкл. Трек 1 «Германия»)!
  const myGerman = cloneCar('bmw_3200_cs', 'my-bimmer');
  // 3) Внедорожник класса C — специально обутый в Слики, чтобы в Среду переобуть перед дождём на Грунтовке 1!
  const myOffroad = cloneCar('chevrolet_k10_4x4', 'my-k10', [slicks]);
  // 4) Автоспорт (Detroit Corvette Le Mans) — во Вторник в город не пускают, зато едет на Турнир (Вт→Чт→Сб)!
  const mySport = cloneCar('chevrolet_corvette_le_mans', 'my-corvette-lm');

  // Боты-соперники
  const bot1Cars = [
    cloneCar('renault_4', 'b1-hatch'),
    cloneCar('bmw_700_sport', 'b1-german'),
    cloneCar('ford_thunderbird', 'b1-c'),
    cloneCar('porsche_718_rs_60_spyder', 'b1-sport'),
  ];
  const bot2Cars = [
    cloneCar('ford_capri', 'b2-hatch'),
    cloneCar('chevrolet_corvette', 'b2-coupe'),
    cloneCar('ferrari_250_gto', 'b2-c'),
    cloneCar('ferrari_sp_serie', 'b2-sport'),
  ];
  // Джамшут забывает снять Слики со своей машины C-класса перед дождевой Грунтовкой 1!
  const bot3Cars = [
    cloneCar('renault_alpine_a108_sport', 'b3-fr'),
    cloneCar('chevrolet_k10_4x4', 'b3-mud'),
    { ...cloneCar('ford_thunderbird', 'b3-slicks-c', [slicks]), name: 'Dorf Thunderbird (на Сликах)' },
  ];

  const rivals: RoomPlayer[] = [
    {
      id: 'bot-lekha',
      room_id: ROOM_ID,
      username: 'Лёха',
      is_host: false,
      money: 16500,
      points: 0,
      is_ready: true,
      garage: bot1Cars,
      storage: [],
      shop_visits: {},
      joined_at: new Date().toISOString(),
    },
    {
      id: 'bot-schumi',
      room_id: ROOM_ID,
      username: 'Шумахер',
      is_host: false,
      money: 18000,
      points: 0,
      is_ready: true,
      garage: bot2Cars,
      storage: [],
      shop_visits: {},
      joined_at: new Date().toISOString(),
    },
    {
      id: 'bot-jamshut',
      room_id: ROOM_ID,
      username: 'Джамшут',
      is_host: false,
      money: 12400,
      points: 0,
      is_ready: true,
      garage: bot3Cars,
      storage: [],
      shop_visits: {},
      joined_at: new Date().toISOString(),
    },
  ];

  return {
    myGarage: [myHatch, myGerman, myOffroad, mySport],
    rivals,
  };
}

function buildBotEntriesForDay(day: number, rivals: RoomPlayer[]): RaceEntry[] {
  const mk = (pid: string, raceId: string, carId: string): RaceEntry => ({
    id: `be-${day}-${pid}-${raceId}`,
    room_id: ROOM_ID,
    player_id: pid,
    race_id: raceId,
    car_id: carId,
    day,
  });

  if (day === 5) {
    // Вторник: Сельская дорога 1 (хэтчбек), Трасса 1 (купе), Дрэг 400 метров (Франция)
    return [
      mk('bot-lekha', 'Сельская дорога 1', 'b1-hatch'),
      mk('bot-schumi', 'Сельская дорога 1', 'b2-hatch'),
      mk('bot-lekha', 'Трасса 1', 'b1-german'),
      mk('bot-schumi', 'Трасса 1', 'b2-coupe'),
      mk('bot-jamshut', 'Дрэг 400 метров', 'b3-fr'),
    ];
  }

  if (day === 7) {
    // Четверг: Грунтовка 1 (1 авто С класса — ДОЖДЬ! Джамшут едет на Сликах и получает DNS), Дорога 1, Дрифт 1
    return [
      mk('bot-jamshut', 'Грунтовка 1', 'b3-slicks-c'),
      mk('bot-lekha', 'Грунтовка 1', 'b1-c'),
      mk('bot-schumi', 'Дорога 1', 'b2-coupe'),
      mk('bot-lekha', 'Дрифт 1', 'b1-german'),
    ];
  }

  if (day === 9) {
    // Суббота (Мировая Серия): ДРЭГ (Платная), Трек 1 (Германия — Бонусная), Кольцо 1 (Главная по категориям мощности)
    const b1German = rivals[0]?.garage.find((c) => c.id === 'b1-german');
    const b2Coupe = rivals[1]?.garage.find((c) => c.id === 'b2-coupe');
    const cat1 = b1German ? getPowerCategoryIndex(getEffectiveStats(b1German).power) : 0;
    const cat2 = b2Coupe ? getPowerCategoryIndex(getEffectiveStats(b2Coupe).power) : 1;
    return [
      mk('bot-lekha', 'ДРЭГ', 'b1-german'),
      mk('bot-jamshut', 'ДРЭГ', 'b3-fr'),
      mk('bot-lekha', 'Трек 1', 'b1-german'),
      mk('bot-lekha', `main-cat-${cat1}`, 'b1-german'),
      mk('bot-schumi', `main-cat-${cat2}`, 'b2-coupe'),
    ];
  }

  return [];
}

const InteractiveTutorial: React.FC<InteractiveTutorialProps> = ({ onBack }) => {
  const initial = useMemo(() => buildStarterSetup(), []);
  const tournDef = TOURNAMENTS_DATA[0];

  const [currentDay, setCurrentDay] = useState<number>(4); // 4=ПН .. 10=ВС
  const [screen, setScreen] = useState<SubScreen>('MENU');
  const [money, setMoney] = useState<number>(18000);
  const [points, setPoints] = useState<number>(0);
  const [cars, setCars] = useState<Car[]>(initial.myGarage);
  const [storage, setStorage] = useState<(Part | PrizeDiscount)[]>([]);
  const [shopVisits, setShopVisits] = useState<Record<string, string>>({});
  const [rivals, setRivals] = useState<RoomPlayer[]>(initial.rivals);
  const [myEntries, setMyEntries] = useState<RaceEntry[]>([]);
  const [purchaseCounts, setPurchaseCounts] = useState<Record<string, number>>({
    ferrari_sp_serie: 1, // Демонстрация тиража Р5 = 1 шт. (распродано!)
  });

  // Состояние турнира (боты Лёха и Шумахер уже записали свои автоспорт-машины)
  const [tournamentState, setTournamentState] = useState<TournamentState>({
    tournamentName: tournDef?.name || 'Гонка Чемпионов',
    completedSections: 0,
    entries: [
      { playerId: 'bot-lekha', carId: 'b1-sport', sectionTimes: [0, 0, 0], totalTime: 0 },
      { playerId: 'bot-schumi', carId: 'b2-sport', sectionTimes: [0, 0, 0], totalTime: 0 },
    ],
  });

  // Результаты текущего гоночного дня для живой визуализации RaceResults
  const [activeRaceResults, setActiveRaceResults] = useState<RaceDayResult[] | null>(null);
  const [raceResultsDay, setRaceResultsDay] = useState<number>(5);
  const [pendingNextDayAfterRace, setPendingNextDayAfterRace] = useState<number | null>(null);

  // Торговля (в пятницу Лёха присылает выгодное предложение)
  const [tradeOffers, setTradeOffers] = useState<TradeOffer[]>([]);

  // Достижения и попапы
  const [claimedAchievements, setClaimedAchievements] = useState<ClaimedAchievement[]>([
    {
      id: 'ach-rival-1',
      achievementId: 'oldtimer',
      title: 'Старожил',
      description: 'Занято другим игроком (в Правилах горит красным — бонус $10,000 даётся только первому!)',
      winnerId: 'bot-schumi',
      winnerName: 'Шумахер',
      reward: 10000,
      claimedAt: new Date().toISOString(),
    },
  ]);
  const [achievementPopup, setAchievementPopup] = useState<ClaimedAchievement | null>(null);
  const [catchupPopup, setCatchupPopup] = useState<any | null>(null);
  const [weekCompletedModal, setWeekCompletedModal] = useState<boolean>(false);

  // Прогресс микро-целей внутри дня (для живых галочек у наставника)
  const [checkedScheduleMon, setCheckedScheduleMon] = useState(false);
  const [boughtPartMon, setBoughtPartMon] = useState(false);
  const [fixedRainTiresWed, setFixedRainTiresWed] = useState(false);
  const [boughtTradeFri, setBoughtTradeFri] = useState(false);
  const [installedStorageFri, setInstalledStorageFri] = useState(false);
  const [boughtDealerCarSun, setBoughtDealerCarSun] = useState(false);

  const dayMeta = DAY_PILLS.find((d) => d.day === currentDay) || DAY_PILLS[0];
  const phase: RoomPhase = dayMeta.phase;
  const schedule = getScheduleDay(currentDay, GAME_YEAR);

  // В четверг (день 7) гарантированный дождь на 1-й трассе («Грунтовка 1») для наглядного урока про шины и осадки!
  const raceWeather: RaceWeather | null = useMemo(() => {
    if (currentDay === 7) return { isRaining: true, rainyTrackIdx: 0 };
    return { isRaining: false, rainyTrackIdx: null };
  }, [currentDay]);

  const mePlayer: RoomPlayer = useMemo(
    () => ({
      id: ME_ID,
      room_id: ROOM_ID,
      username: 'Вы',
      is_host: true,
      money,
      points,
      is_ready: true,
      garage: cars,
      storage,
      shop_visits: shopVisits,
      joined_at: new Date().toISOString(),
    }),
    [money, points, cars, storage, shopVisits],
  );

  const allPlayers: RoomPlayer[] = useMemo(() => [mePlayer, ...rivals], [mePlayer, rivals]);

  const dayEntries: RaceEntry[] = useMemo(() => {
    const bots = buildBotEntriesForDay(currentDay, rivals);
    const mine = myEntries.filter((e) => e.day === currentDay);
    return [...bots, ...mine];
  }, [currentDay, rivals, myEntries]);

  const incomingTradeCount = useMemo(
    () => tradeOffers.filter((o) => o.sellerId !== ME_ID && !o.declinedBy.includes(ME_ID)).length,
    [tradeOffers],
  );

  const openScreen = useCallback(
    (next: SubScreen) => {
      if (next !== 'RACE_RESULTS') playEffect('menu');
      if (next === 'SCHEDULE' || next === 'WORKLIST') {
        if (currentDay === 4) setCheckedScheduleMon(true);
      }
      setScreen(next);
      window.scrollTo(0, 0);
    },
    [currentDay],
  );

  // Переход на конкретный день учебной недели
  const enterDay = useCallback(
    (nextDay: number) => {
      playEffect('midnight');
      setCurrentDay(nextDay);
      setShopVisits({});
      setScreen('MENU');
      window.scrollTo(0, 0);

      // Пятница: Лёха выставляет на Торговлю редкую деталь Tier-2 за $900
      if (nextDay === 8) {
        setTradeOffers((prev) => {
          if (prev.some((o) => o.id === 'tut-friday-offer')) return prev;
          return [
            ...prev,
            {
              id: 'tut-friday-offer',
              roomId: ROOM_ID,
              sellerId: 'bot-lekha',
              sellerName: 'Лёха',
              itemType: 'part',
              part: buildFridayTradePart(),
              price: 900,
              declinedBy: [],
              createdAt: new Date().toISOString(),
            },
          ];
        });
      }

      // Воскресенье: показываем реальную табличку «Поддержка отстающих» и гарантируем наличие купона -15% АЛЬФА на складе
      if (nextDay === 10) {
        setStorage((prev) => {
          const hasAlphaCoupon = prev.some(
            (x: any) => x && x.type === 'discount' && x.dealer === 'АЛЬФА',
          );
          if (hasAlphaCoupon) return prev;
          const coupon: PrizeDiscount = {
            id: `tut-disc-alpha-${Date.now()}`,
            type: 'discount',
            dealer: 'АЛЬФА',
            discount: 15,
            name: 'Скидка 15% — АЛЬФА',
            icon: '🏷️',
          };
          return [...prev, coupon];
        });

        // Чтобы в Автосалоне наглядно работало правило доступа по рейтингу (и были открыты все 4 или 2–3 зала),
        // подтягиваем очки ботов и показываем реальный попап спонсорской поддержки
        setRivals((prev) =>
          prev.map((r) => {
            if (r.id === 'bot-schumi') return { ...r, points: Math.max(r.points, points + 4) };
            if (r.id === 'bot-jamshut') return { ...r, points: Math.min(r.points, Math.max(0, points - 5)), money: r.money + 14000 };
            return r;
          }),
        );

        setCatchupPopup({
          lastPlayer: 'Джамшут',
          sponsorBonus: 10000,
          leaderTax: true,
          leader: 'Шумахер',
          leaderStreak: 2,
          leaderToLast: 4000,
          leaderToSecondLast: 2500,
          secondLastPlayer: 'Лёха',
        });
      }
    },
    [points],
  );

  // Симуляция гоночного дня (Вторник / Четверг / Суббота) с запуском реального экрана RaceResults!
  const runRaceDaySimulation = useCallback(() => {
    const entries = dayEntries;
    const daySchedule = getScheduleDay(currentDay, GAME_YEAR);
    const epochData = RACES_DATA.epochs.find((e: any) => e.year === GAME_YEAR);
    const roundNum = daySchedule.raceType === 'CITY' ? 1 : daySchedule.raceType === 'NATIONAL' ? 2 : 3;
    const roundData = epochData?.rounds.find((r: any) => r.round === roundNum);
    const rewards = getRewards(allPlayers.length);

    const dayRows: RaceDayResult[] = [];
    let myEarnedMoney = 0;
    let myEarnedPoints = 0;
    const myWonPrizes: (Part | PrizeDiscount)[] = [];
    const botPointsDelta: Record<string, number> = {};

    if (roundData) {
      roundData.races.forEach((trackDef: any, idx: number) => {
        // Главная гонка субботы (idx === 2 в WORLD) идёт по категориям мощности main-cat-0..6
        if (daySchedule.raceType === 'WORLD' && idx === 2) return;

        const raceId = trackDef.name;
        const rEntries = entries.filter((e) => e.race_id === raceId);
        if (rEntries.length === 0) return;

        const raceCars: Car[] = [];
        const carOwner: Record<string, RoomPlayer> = {};
        for (const e of rEntries) {
          const pl = allPlayers.find((p) => p.id === e.player_id);
          const car = pl?.garage.find((c) => c.id === e.car_id);
          if (pl && car) {
            raceCars.push(car);
            carOwner[car.id] = pl;
          }
        }
        if (raceCars.length === 0) return;

        const weatherStr: 'SUNNY' | 'RAIN' =
          raceWeather?.isRaining && raceWeather.rainyTrackIdx === idx ? 'RAIN' : 'SUNNY';

        const rewardTable =
          daySchedule.raceType === 'CITY'
            ? rewards.city
            : daySchedule.raceType === 'NATIONAL'
              ? rewards.national
              : idx === 0
                ? rewards.worldSaturday
                : rewards.worldBonus;

        const sim = simulateRace(
          raceCars,
          {
            id: raceId,
            name: raceId,
            image: '',
            description: '',
            weights: trackDef.weights,
            weatherModifier: 0.3,
          },
          weatherStr,
          false,
          rewardTable,
        );

        const enriched = sim.map((r) => {
          const owner = carOwner[r.carId];
          const carObj = owner?.garage.find((c) => c.id === r.carId);
          if (owner) {
            if (owner.id === ME_ID) {
              myEarnedMoney += r.earnings;
              myEarnedPoints += r.points;
            } else {
              botPointsDelta[owner.id] = (botPointsDelta[owner.id] || 0) + r.points;
            }
          }

          // Бонусная гонка субботы: выдаём призовую деталь + купон -15% АЛЬФА!
          let rowPrizes: { name: string; icon: string; type?: string }[] | undefined;
          if (daySchedule.raceType === 'WORLD' && idx === 1 && !r.didNotStart && r.position <= 2) {
            if (owner?.id === ME_ID) {
              const pPart = buildBonusPrizePart();
              const pDisc: PrizeDiscount = {
                id: `tut-prize-disc-${Date.now()}`,
                type: 'discount',
                dealer: 'АЛЬФА',
                discount: 15,
                name: 'Скидка 15% — АЛЬФА',
                icon: '🏷️',
              };
              myWonPrizes.push(pPart, pDisc);
              rowPrizes = [
                { name: pPart.name, icon: '⚙️' },
                { name: pDisc.name, icon: '🏷️', type: 'discount' },
              ];
            }
          }

          return {
            ...r,
            playerName: owner?.username || 'Соперник',
            playerPoints: owner?.points || 0,
            carStats: carObj ? getEffectiveStats(carObj) : undefined,
            ...(rowPrizes ? { prizes: rowPrizes } : {}),
          };
        });

        dayRows.push({
          id: `res-${currentDay}-${raceId}`,
          room_id: ROOM_ID,
          day: currentDay,
          race_id: raceId,
          race_name: raceId,
          results: enriched as any,
          weather: weatherStr,
        });
      });

      // Главная гонка субботы — по категориям мощности I–VII
      if (daySchedule.raceType === 'WORLD' && roundData.races[2]) {
        const mainTrack = roundData.races[2];
        for (let ci = 0; ci < POWER_CATEGORIES.length; ci++) {
          const catRaceId = `main-cat-${ci}`;
          const catEntries = entries.filter((e) => e.race_id === catRaceId);
          if (catEntries.length === 0) continue;

          const catCars: Car[] = [];
          const carOwner: Record<string, RoomPlayer> = {};
          for (const e of catEntries) {
            const pl = allPlayers.find((p) => p.id === e.player_id);
            const car = pl?.garage.find((c) => c.id === e.car_id);
            if (pl && car) {
              catCars.push(car);
              carOwner[car.id] = pl;
            }
          }
          if (catCars.length === 0) continue;

          const sim = simulateRace(
            catCars,
            {
              id: catRaceId,
              name: mainTrack.name,
              image: '',
              description: '',
              weights: mainTrack.weights,
              weatherModifier: 0.3,
            },
            'SUNNY',
            false,
            rewards.worldMain,
          );

          const enriched = sim.map((r) => {
            const owner = carOwner[r.carId];
            const carObj = owner?.garage.find((c) => c.id === r.carId);
            if (owner) {
              if (owner.id === ME_ID) {
                myEarnedMoney += r.earnings;
                myEarnedPoints += r.points;
              } else {
                botPointsDelta[owner.id] = (botPointsDelta[owner.id] || 0) + r.points;
              }
            }
            return {
              ...r,
              playerName: owner?.username || 'Соперник',
              playerPoints: owner?.points || 0,
              carStats: carObj ? getEffectiveStats(carObj) : undefined,
            };
          });

          dayRows.push({
            id: `res-${currentDay}-${catRaceId}`,
            room_id: ROOM_ID,
            day: currentDay,
            race_id: catRaceId,
            race_name: `Главная гонка: ${POWER_CATEGORIES[ci].label}`,
            results: enriched as any,
            weather: 'SUNNY',
          });
        }
      }
    }

    // === УЧАСТКИ ТУРНИРА (Вт=0, Чт=1, Сб=2 + ФИНАЛ) ===
    const sectionIdx = currentDay === 5 ? 0 : currentDay === 7 ? 1 : currentDay === 9 ? 2 : -1;
    if (sectionIdx !== -1 && tournDef && tournamentState.entries.length > 0) {
      const section = tournDef.sections[sectionIdx];
      const tCars: Car[] = [];
      for (const te of tournamentState.entries) {
        const pl = allPlayers.find((p) => p.id === te.playerId);
        const car = pl?.garage.find((c) => c.id === te.carId);
        if (car) tCars.push(car);
      }

      if (tCars.length > 0 && section) {
        const tRes = simulateRace(
          tCars,
          {
            id: `tourn-${sectionIdx}`,
            name: section.name,
            image: '',
            description: '',
            weights: section.weights,
            weatherModifier: section.weatherModifier,
          },
          'SUNNY',
          false,
          [],
        );

        const updatedEntries: TournamentEntry[] = tournamentState.entries.map((te) => {
          const r = tRes.find((x) => x.carId === te.carId);
          if (!r) return te;
          const nextTimes = [...te.sectionTimes];
          nextTimes[sectionIdx] = r.time;
          return {
            ...te,
            sectionTimes: nextTimes,
            totalTime: nextTimes.reduce((s, v) => s + v, 0),
          };
        });

        setTournamentState({
          ...tournamentState,
          entries: updatedEntries,
          completedSections: sectionIdx + 1,
        });

        const sectTitle =
          sectionIdx === 0 ? 'ПЕРВЫЙ УЧАСТОК' : sectionIdx === 1 ? 'ВТОРОЙ УЧАСТОК' : 'ФИНАЛЬНЫЙ УЧАСТОК';

        const sectionResults = tRes.map((r) => {
          const te = updatedEntries.find((x) => x.carId === r.carId);
          const pl = te ? allPlayers.find((p) => p.id === te.playerId) : null;
          const car = pl?.garage.find((c) => c.id === r.carId);
          return {
            ...r,
            playerName: pl?.username || 'Соперник',
            carStats: car ? getEffectiveStats(car) : undefined,
            totalTime: te?.totalTime || r.time,
          };
        });

        dayRows.push({
          id: `res-${currentDay}-tourn-${sectionIdx}`,
          room_id: ROOM_ID,
          day: currentDay,
          race_id: `tournament-section-${sectionIdx}`,
          race_name: `🏆 ${tournamentState.tournamentName}: ${sectTitle}`,
          results: sectionResults as any,
          weather: 'SUNNY',
        });

        // Финал турнира в Субботу: награждение по сумме 3 участков и возврат машины в гараж!
        if (sectionIdx === 2) {
          const sorted = [...updatedEntries].sort((a, b) => a.totalTime - b.totalTime);
          const tRewards = rewards.tournament || [];
          const finalRows = sorted.map((te, idx) => {
            const place = idx + 1;
            const rw = tRewards.find((x) => x.place === place) || { money: 0, points: 0 };
            const pl = allPlayers.find((p) => p.id === te.playerId);
            const car = pl?.garage.find((c) => c.id === te.carId);
            if (te.playerId === ME_ID) {
              myEarnedMoney += rw.money;
              myEarnedPoints += rw.points;
            } else {
              botPointsDelta[te.playerId] = (botPointsDelta[te.playerId] || 0) + rw.points;
            }
            return {
              carId: te.carId,
              carName: car?.name || 'Автоспорт',
              playerName: pl?.username || 'Соперник',
              position: place,
              time: te.totalTime,
              earnings: rw.money,
              points: rw.points,
              carStats: car ? getEffectiveStats(car) : undefined,
            };
          });

          dayRows.push({
            id: `res-${currentDay}-tourn-final`,
            room_id: ROOM_ID,
            day: currentDay,
            race_id: 'tournament-final',
            race_name: `🏆 ИТОГИ: ${tournamentState.tournamentName}`,
            results: finalRows as any,
            weather: 'SUNNY',
          });

          // Возвращаем машину Автоспорт с Турнира в гараж!
          setCars((prev) => prev.map((c) => (c.lockedForTournament ? { ...c, lockedForTournament: false } : c)));
        }
      }
    }

    // После подсчёта субботних гонок первой игровой недели (день 9) — единоразовый бонус +10000 всем игрокам
    if (currentDay === 9) {
      myEarnedMoney += 10000;
      setRivals((prev) => prev.map((r) => ({ ...r, money: r.money + 10000 })));
      dayRows.push({
        id: 'res-9-first-week-bonus',
        room_id: ROOM_ID,
        day: 9,
        race_id: 'first-week-bonus',
        race_name: 'Вознаграждение за первую игровую неделю  +10000',
        results: [
          {
            bonus: 10000,
            title: 'Вознаграждение за первую игровую неделю  +10000',
            players: allPlayers.map((p) => ({ id: p.id, username: p.username })),
          } as any,
        ],
        weather: 'SUNNY',
      });
    }

    // Применяем заработанные деньги, очки и призы
    if (myEarnedMoney > 0) setMoney((m) => m + myEarnedMoney);
    if (myEarnedPoints > 0) setPoints((p) => p + myEarnedPoints);
    if (myWonPrizes.length > 0) setStorage((s) => [...s, ...myWonPrizes]);
    if (Object.keys(botPointsDelta).length > 0) {
      setRivals((prev) =>
        prev.map((r) => (botPointsDelta[r.id] ? { ...r, points: r.points + botPointsDelta[r.id] } : r)),
      );
    }

    setRaceResultsDay(currentDay);
    setActiveRaceResults(dayRows);
    setPendingNextDayAfterRace(Math.min(10, currentDay + 1));
    setScreen('RACE_RESULTS');
  }, [dayEntries, currentDay, allPlayers, raceWeather, tournDef, tournamentState]);

  // === Обработчики Магазина, Гаража, Автосалона, Гоночного центра и Торговли ===
  const handleBuyPart = useCallback(
    async (carId: string, part: Part): Promise<boolean> => {
      if (money < part.price) {
        playEffect('buy-fail');
        alert('Недостаточно денег');
        return false;
      }
      const target = cars.find((c) => c.id === carId);
      if (!target) return false;
      const partBase = getPartBaseName(part.name);
      if (target.installedParts.some((p) => getPartBaseName(p.name) === partBase)) {
        playEffect('buy-fail');
        alert('Такая деталь уже установлена на эту машину');
        return false;
      }

      playEffect('buy-part');
      setCars((prev) =>
        prev.map((c) => {
          if (c.id !== carId) return c;
          // Если ставим деталь в занятый одиночный слот (например, шины поверх сликов), заменяем старую деталь этого слота
          const filtered = part.slot ? c.installedParts.filter((p) => p.slot !== part.slot) : c.installedParts;
          return { ...c, installedParts: [...filtered, { ...part }] };
        }),
      );
      setMoney((m) => m - part.price);
      if (part.brand) {
        setShopVisits((sv) => ({ ...sv, [carId]: part.brand! }));
      }
      if (currentDay === 4) setBoughtPartMon(true);
      if (currentDay === 6 && part.slot === 'tires' && !part.name.toLowerCase().includes('слик')) {
        setFixedRainTiresWed(true);
      }
      return true;
    },
    [money, cars, currentDay],
  );

  const handleJamshutRemove = useCallback(
    (carId: string, partIndex: number) => {
      const target = cars.find((c) => c.id === carId);
      const part = target?.installedParts?.[partIndex];
      if (!target || !part) return;
      if (
        part.slot === 'intercooler' &&
        target.installedParts.some((p) => p.slot === 'turbo' || p.slot === 'compressor')
      ) {
        alert('Турбина и Компрессор должны охлаждаться интеркулером!');
        return;
      }
      setCars((prev) =>
        prev.map((c) =>
          c.id === carId ? { ...c, installedParts: c.installedParts.filter((_, i) => i !== partIndex) } : c,
        ),
      );
      setShopVisits((sv) => ({ ...sv, [carId]: 'Jam Shoot' }));
      if (currentDay === 6 && part.name.toLowerCase().includes('слик')) {
        setFixedRainTiresWed(true);
      }
    },
    [cars, currentDay],
  );

  const handleRemovePartToStorage = useCallback(
    (carId: string, partIndex: number) => {
      const target = cars.find((c) => c.id === carId);
      const part = target?.installedParts?.[partIndex];
      if (!target || !part) return;
      setCars((prev) =>
        prev.map((c) =>
          c.id === carId ? { ...c, installedParts: c.installedParts.filter((_, i) => i !== partIndex) } : c,
        ),
      );
      setStorage((s) => [...s, part]);
    },
    [cars],
  );

  const handleInstallFromStorage = useCallback(
    (carId: string, storageIndex: number) => {
      const item = storage[storageIndex];
      if (!item || 'type' in item) return;
      const target = cars.find((c) => c.id === carId);
      if (!target) return;
      const partBase = getPartBaseName(item.name);
      if (target.installedParts.some((p) => getPartBaseName(p.name) === partBase)) {
        alert('Такая деталь уже стоит на машине');
        return;
      }
      if (item.slot && target.installedParts.some((p) => p.slot === item.slot)) {
        alert('Этот слот уже занят на машине — сначала снимите текущую деталь');
        return;
      }
      if (item.requires && !target.installedParts.some((p) => p.slot === item.requires)) {
        alert('Для установки этой детали сначала нужен Интеркулер!');
        return;
      }

      playEffect('buy-part');
      setStorage((prev) => prev.filter((_, idx) => idx !== storageIndex));
      setCars((prev) =>
        prev.map((c) => (c.id === carId ? { ...c, installedParts: [...c.installedParts, item] } : c)),
      );

      if (!installedStorageFri) {
        setInstalledStorageFri(true);
        // Демонстрируем настоящее всплывающее Достижение (+$10,000 только первому игроку!)
        if (!claimedAchievements.some((a) => a.achievementId === 'french_tickler')) {
          const ach: ClaimedAchievement = {
            id: `tut-ach-${Date.now()}`,
            achievementId: 'french_tickler',
            title: 'Механик со Склада',
            description: 'Вы первыми выполнили условие достижения! Остальным игрокам комнаты эта карточка в Правилах теперь станет красной (недоступной).',
            winnerId: ME_ID,
            winnerName: 'Вы',
            reward: 10000,
            claimedAt: new Date().toISOString(),
          };
          setClaimedAchievements((prev) => [...prev, ach]);
          setMoney((m) => m + 10000);
          setAchievementPopup(ach);
        }
      }
    },
    [storage, cars, installedStorageFri, claimedAchievements],
  );

  const handleSellCar = useCallback((carId: string, price: number) => {
    setCars((prev) => prev.filter((c) => c.id !== carId));
    setMoney((m) => m + price);
  }, []);

  const handleBuyCar = useCallback(
    async (car: Car): Promise<boolean> => {
      if (money < car.price) {
        playEffect('buy-fail');
        alert('Недостаточно денег');
        return false;
      }
      const origId = car.originalId || car.id;
      const bought = purchaseCounts[origId] || 0;
      if (bought >= (car.quantity || 1)) {
        playEffect('buy-fail');
        alert('Этих машинок больше нет в салоне');
        return false;
      }

      playEffect('buy-car');
      const newCar: Car = {
        ...car,
        id: `tut-bought-${Date.now()}`,
        originalId: origId,
        installedParts: [],
        purchaseDay: currentDay,
      };
      setCars((prev) => [...prev, newCar]);
      setMoney((m) => m - car.price);
      setPurchaseCounts((pc) => ({ ...pc, [origId]: (pc[origId] || 0) + 1 }));
      if (car.dealer) {
        setShopVisits((sv) => ({ ...sv, [`DEALER_${car.dealer}`]: 'visited' }));
      }
      setBoughtDealerCarSun(true);
      setTimeout(() => setWeekCompletedModal(true), 600);
      return true;
    },
    [money, purchaseCounts, currentDay],
  );

  const handleUseDiscount = useCallback(
    (dealerId: string, count: number = 1) => {
      setStorage((prev) => consumeDiscounts({ ...mePlayer, storage: prev }, dealerId, count));
    },
    [mePlayer],
  );

  const resetTutorial = useCallback(() => {
    const fresh = buildStarterSetup();
    setCurrentDay(4);
    setScreen('MENU');
    setMoney(18000);
    setPoints(0);
    setCars(fresh.myGarage);
    setStorage([]);
    setShopVisits({});
    setRivals(fresh.rivals);
    setMyEntries([]);
    setPurchaseCounts({ ferrari_sp_serie: 1 });
    setTournamentState({
      tournamentName: tournDef?.name || 'Гонка Чемпионов',
      completedSections: 0,
      entries: [
        { playerId: 'bot-lekha', carId: 'b1-sport', sectionTimes: [0, 0, 0], totalTime: 0 },
        { playerId: 'bot-schumi', carId: 'b2-sport', sectionTimes: [0, 0, 0], totalTime: 0 },
      ],
    });
    setActiveRaceResults(null);
    setTradeOffers([]);
    setCheckedScheduleMon(false);
    setBoughtPartMon(false);
    setFixedRainTiresWed(false);
    setBoughtTradeFri(false);
    setInstalledStorageFri(false);
    setBoughtDealerCarSun(false);
    setWeekCompletedModal(false);
  }, [tournDef]);

  // === Интерактивный Наставник: короткая живая цель текущего дня + подсвеченная кнопка ===
  const myTodayEntries = myEntries.filter((e) => e.day === currentDay);
  const myTournamentJoined = tournamentState.entries.some((e) => e.playerId === ME_ID);

  const coach = useMemo(() => {
    if (currentDay === 4) {
      if (!checkedScheduleMon) {
        return {
          badge: 'ПОНЕДЕЛЬНИК · ШАГ 1/2',
          text: 'Сначала глянь предстоящие трассы и их коэффициенты (0..8) в Расписании — чтобы знать, какие статы качать!',
          targetScreen: 'SCHEDULE' as SubScreen,
          ctaLabel: '📋 ОТКРЫТЬ РАСПИСАНИЕ',
          ctaAction: () => openScreen('SCHEDULE'),
          canAdvance: false,
        };
      }
      if (!boughtPartMon) {
        return {
          badge: 'ПОНЕДЕЛЬНИК · ШАГ 2/2',
          text: 'Во вторник на Дрэге Разгон = 8! Зайди в Магазин и купи любую деталь (помни: 1 машина = 1 магазин в день).',
          targetScreen: 'SHOP' as SubScreen,
          ctaLabel: '🔧 ИДТИ В МАГАЗИН',
          ctaAction: () => openScreen('SHOP'),
          canAdvance: true,
        };
      }
      return {
        badge: 'ПОНЕДЕЛЬНИК · ГОТОВО ✔',
        text: 'Отлично, тачка прокачана! В реальной игре смена дня происходит в 22:00 МСК — жми кнопку перехода ко Вторнику.',
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '⏩ НАСТУПИЛО 22:00 → ВТОРНИК',
        ctaAction: () => enterDay(5),
        canAdvance: true,
      };
    }

    if (currentDay === 5) {
      if (myTodayEntries.length === 0 || !myTournamentJoined) {
        return {
          badge: 'ВТОРНИК · ГОРОДСКИЕ ГОНКИ И ТУРНИР',
          text: `Открой Гоночный центр: 1) запиши обычную машину на гонку (${myTodayEntries.length > 0 ? '✔ записана' : 'Автоспорт во вторник не пускают!'}), 2) внизу отправь Corvette Le Mans (Автоспорт) на Турнир (${myTournamentJoined ? '✔ в турнире' : 'уедет на Вт→Чт→Сб'}).`,
          targetScreen: 'WORKLIST' as SubScreen,
          ctaLabel: screen === 'WORKLIST' ? '🏁 ЗАПУСТИТЬ ГОНКИ (22:00)' : '🏁 В ГОНОЧНЫЙ ЦЕНТР',
          ctaAction: () => (screen === 'WORKLIST' && myTodayEntries.length > 0 ? runRaceDaySimulation() : openScreen('WORKLIST')),
          canAdvance: myTodayEntries.length > 0,
        };
      }
      return {
        badge: 'ВТОРНИК · ВСЕ ЗАЯВКИ ГОТОВЫ ✔',
        text: 'Машина на старте, а Corvette уехал на 3 участка Турнира до субботы! Запускаем гонки 22:00!',
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '🏁 ЗАПУСТИТЬ ГОНКИ (22:00)',
        ctaAction: runRaceDaySimulation,
        canAdvance: true,
      };
    }

    if (currentDay === 6) {
      if (!fixedRainTiresWed) {
        return {
          badge: 'СРЕДА · ВНИМАНИЕ: ЗАВТРА 🌧 ДОЖДЬ (25%)',
          text: 'Завтра на «Грунтовке 1» (C-класс) пойдёт дождь, а на твоём Detroit K10 4x4 стоят Слики — в грязь он даже не стартует! Сними слики бесплатно в Jam Shoot, на машине окажутся стоковые внедорожные.',
          targetScreen: 'SHOP' as SubScreen,
          ctaLabel: '🔧 СНЯТЬ СЛИКИ В JAM SHOOT',
          ctaAction: () => openScreen('SHOP'),
          canAdvance: true,
        };
      }
      return {
        badge: 'СРЕДА · ГОТОВЫ К ДОЖДЮ ✔',
        text: 'Слики сняты, на K10 4x4 теперь стоковые внедорожные шины (а вот бот Джамшут забыл снять Слики — сейчас увидишь, что с ним будет!). Переходим к Четвергу.',
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '⏩ НАСТУПИЛО 22:00 → ЧЕТВЕРГ',
        ctaAction: () => enterDay(7),
        canAdvance: true,
      };
    }

    if (currentDay === 7) {
      if (myTodayEntries.length === 0) {
        return {
          badge: 'ЧЕТВЕРГ · НАЦИОНАЛЬНЫЕ ГОНКИ (🌧 ДОЖДЬ)',
          text: 'В четверг призы выше и уже допускается «Автоспорт»! Открой Гоночный центр и запиши Detroit K10 4x4 на дождевую «Грунтовку 1» (и при желании авто на Дрифт — там очки в баллах).',
          targetScreen: 'WORKLIST' as SubScreen,
          ctaLabel: '🏁 В ГОНОЧНЫЙ ЦЕНТР',
          ctaAction: () => openScreen('WORKLIST'),
          canAdvance: false,
        };
      }
      return {
        badge: 'ЧЕТВЕРГ · НА СТАРТ В ДОЖДЬ ✔',
        text: `Заявлено машин: ${myTodayEntries.length}. Жми запуск гонок 22:00 — посмотри, как Слики соперника не смогут стартовать в дождь!`,
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '🏁 ЗАПУСТИТЬ ГОНКИ (22:00)',
        ctaAction: runRaceDaySimulation,
        canAdvance: true,
      };
    }

    if (currentDay === 8) {
      if (!boughtTradeFri && incomingTradeCount > 0) {
        return {
          badge: 'ПЯТНИЦА · ЖИВАЯ ТОРГОВЛЯ ИГРОКОВ 🔥',
          text: 'Видишь мигающую кнопку «🤝 ТОРГОВЛЯ (1)»? Лёха продаёт крутую деталь Tier-2 всего за $900 — открой Торговлю и выкупи её на Склад!',
          targetScreen: 'TRADE' as SubScreen,
          ctaLabel: '🤝 ОТКРЫТЬ ТОРГОВЛЮ (1)',
          ctaAction: () => openScreen('TRADE'),
          canAdvance: true,
        };
      }
      if (!installedStorageFri) {
        return {
          badge: 'ПЯТНИЦА · УСТАНОВКА СО СКЛАДА',
          text: 'Деталь упала на Склад! Открой Гараж → вкладку «СКЛАД» и БЕСПЛАТНО поставь её на Bimmer 3200 CS перед субботой (Склад не тратит лимит 1 магазина в день!).',
          targetScreen: 'GARAGE' as SubScreen,
          ctaLabel: '🚗 ОТКРЫТЬ ГАРАЖ / СКЛАД',
          ctaAction: () => openScreen('GARAGE'),
          canAdvance: true,
        };
      }
      return {
        badge: 'ПЯТНИЦА · ГОТОВЫ К МИРОВОЙ СЕРИИ ✔',
        text: 'Деталь установлена + получено Достижение (+$10,000 даётся только первому игроку в комнате!). Переходим к главному дню — Субботе!',
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '⏩ НАСТУПИЛО 22:00 → СУББОТА',
        ctaAction: () => enterDay(9),
        canAdvance: true,
      };
    }

    if (currentDay === 9) {
      if (myTodayEntries.length < 3) {
        return {
          badge: `СУББОТА · МИРОВАЯ СЕРИЯ (${myTodayEntries.length}/3 ГОНОК)`,
          text: 'В субботу 3 гонки идут ПОСЛЕДОВАТЕЛЬНО — запиши один и тот же Bimmer 3200 CS (Германия) сразу во ВСЕ 3 гонки: 1) Платную ($1000, 0 очк., последнему $0), 2) Бонусную (за призом и купоном −15%), 3) Главную (по категории мощности с монетки)!',
          targetScreen: 'WORKLIST' as SubScreen,
          ctaLabel: screen === 'WORKLIST' && myTodayEntries.length > 0 ? '🏁 ЗАПУСТИТЬ МИРОВУЮ СЕРИЮ' : '🏁 В ГОНОЧНЫЙ ЦЕНТР',
          ctaAction: () => (screen === 'WORKLIST' && myTodayEntries.length > 0 ? runRaceDaySimulation() : openScreen('WORKLIST')),
          canAdvance: myTodayEntries.length > 0,
        };
      }
      return {
        badge: 'СУББОТА · ВСЕ 3 ГОНКИ ЗАЯВЛЕНЫ ✔',
        text: 'Одна машина записана сразу во все 3 субботние гонки + сегодня финал Турнира! Запускаем Мировую Серию!',
        targetScreen: 'MENU' as SubScreen,
        ctaLabel: '🏁 ЗАПУСТИТЬ МИРОВУЮ СЕРИЮ (22:00)',
        ctaAction: runRaceDaySimulation,
        canAdvance: true,
      };
    }

    // Воскресенье (currentDay === 10)
    if (!boughtDealerCarSun) {
      return {
        badge: 'ВОСКРЕСЕНЬЕ · АВТОСАЛОН И СКИДКА −15%',
        text: 'По воскресеньям открыт Автосалон! Доступ к залам (1..4) зависит от места в таблице (после Квалификации — все 4), а редкие авто Р5 имеют наличие 1 шт. Открой Автосалон → зал «АЛЬФА» и купи машину со своим купоном −15%!',
        targetScreen: 'DEALER' as SubScreen,
        ctaLabel: '🏬 ОТКРЫТЬ АВТОСАЛОН',
        ctaAction: () => openScreen('DEALER'),
        canAdvance: false,
      };
    }
    return {
      badge: 'УЧЕБНАЯ НЕДЕЛЯ ПРОЙДЕНА 🏆',
      text: 'Поздравляем! Ты прошёл полную игровую неделю своими руками (можешь заглянуть в Гараж: в день покупки продать авто обратно в банк нельзя, а цены Р1..Р5 меняются с годами).',
      targetScreen: 'MENU' as SubScreen,
      ctaLabel: '🏆 ИТОГИ ОБУЧЕНИЯ',
      ctaAction: () => setWeekCompletedModal(true),
      canAdvance: false,
    };
  }, [
    currentDay,
    checkedScheduleMon,
    boughtPartMon,
    myTodayEntries.length,
    myTournamentJoined,
    fixedRainTiresWed,
    boughtTradeFri,
    incomingTradeCount,
    installedStorageFri,
    boughtDealerCarSun,
    screen,
    openScreen,
    enterDay,
    runRaceDaySimulation,
  ]);

  const highlightBtnStyle = {
    borderColor: '#00ff88',
    borderWidth: '2px',
    boxShadow: '0 0 14px rgba(0, 255, 136, 0.75)',
  };

  return (
    <div className="min-h-screen bg-[#0a0a1a] text-[#e0e0e0]">
      {/* Попап Поддержки отстающих при входе в Воскресенье */}
      {catchupPopup && screen !== 'RACE_RESULTS' && (
        <CatchupSupportNotice data={catchupPopup} onClose={() => setCatchupPopup(null)} />
      )}

      {/* Попап реального Достижения (+$10,000 первому игроку) */}
      {achievementPopup && screen !== 'RACE_RESULTS' && !catchupPopup && (
        <AchievementNotice
          achievement={achievementPopup}
          isCurrentPlayer={true}
          onClose={() => setAchievementPopup(null)}
        />
      )}

      {/* 1. Верхняя игровая панель учебной комнаты */}
      <div
        className="sticky top-0 bg-[#0d0d20] px-2.5 py-2 pr-14 sm:pr-40 text-[8px] border-b-2 border-[#252850]"
        style={{ zIndex: 45, boxShadow: '0 2px 10px rgba(0,0,0,0.85)' }}
      >
        <div className="flex flex-wrap justify-between items-center gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="px-1.5 py-0.5 bg-[#122638] border border-[#00ddff] text-[#00eeff] font-bold">
              🎓 УЧЕБНАЯ ИГРА
            </span>
            <span className="text-[#00aaff]">ЭПОХА: {GAME_YEAR}</span>
            <AnimatedMoney value={money} className="text-[#00ff00]" />
            <span className="text-[#ffaa00]">🏆 {points} очков</span>
            <span className="text-[#aaa]">🚗 {cars.filter((c) => !c.lockedForTournament).length} авто</span>
            <span className="text-[#aaa]">📦 {storage.length} на складе</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {screen !== 'MENU' && screen !== 'RACE_RESULTS' && (
              <button
                type="button"
                onClick={() => openScreen('MENU')}
                className="retro-btn text-[8px] py-1 px-2.5"
                style={{ backgroundColor: '#1a1a2e', border: '2px solid #ffaa00', color: '#ffaa00' }}
              >
                ← В МЕНЮ КОМНАТЫ
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="retro-btn text-[8px] py-1 px-2.5"
              style={{ backgroundColor: '#261224', border: '2px solid #ff6688', color: '#ffaacc' }}
            >
              ✕ ВЫЙТИ ИЗ ОБУЧЕНИЯ
            </button>
          </div>
        </div>

        {/* Быстрая шкала дней недели (ПН..ВС) */}
        <div className="flex flex-wrap items-center gap-1 mt-1.5">
          {DAY_PILLS.map((d) => {
            const active = d.day === currentDay;
            const done = d.day < currentDay;
            return (
              <button
                key={d.day}
                type="button"
                onClick={() => enterDay(d.day)}
                title={`${d.title} (нажмите, чтобы перейти)`}
                className="px-2 py-0.5 text-[7px] border cursor-pointer transition-all"
                style={{
                  backgroundColor: active ? '#1b2855' : done ? '#0b2618' : '#111325',
                  borderColor: active ? '#00eeff' : done ? '#00aa55' : '#2c3050',
                  color: active ? '#ffffff' : done ? '#66ffaa' : '#8890b5',
                }}
              >
                {done ? '✔ ' : ''}
                {d.short}
              </button>
            );
          })}
          <button
            type="button"
            onClick={resetTutorial}
            className="ml-auto px-2 py-0.5 text-[7px] border border-[#444] text-[#aaa] hover:text-white"
            title="Начать учебную неделю сначала"
          >
            ↺ СНАЧАЛА
          </button>
        </div>
      </div>

      {/* 2. Компактная живая плашка интерактивного наставника (скрыта только во время анимации гонки) */}
      {screen !== 'RACE_RESULTS' && (
        <div className="max-w-4xl mx-auto px-2.5 pt-2.5">
          <div
            className="pixel-card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            style={{
              backgroundColor: '#10182c',
              borderColor: '#00ddff',
              borderWidth: '2px',
              boxShadow: '0 0 16px rgba(0, 221, 255, 0.2)',
            }}
          >
            <div className="space-y-1">
              <div className="text-[8px] text-[#00eeff] font-bold">🎯 {coach.badge}</div>
              <div className="text-[8px] sm:text-[9px] text-[#eef6ff] leading-relaxed">{coach.text}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={coach.ctaAction}
                className="retro-btn text-[8px] py-2 px-3 animate-pulse"
                style={{
                  backgroundColor: '#003622',
                  border: '2px solid #00ff88',
                  color: '#00ffaa',
                  boxShadow: '0 0 12px rgba(0, 255, 136, 0.5)',
                }}
              >
                {coach.ctaLabel}
              </button>
              {coach.canAdvance && currentDay < 10 && phase !== 'RACE_SETUP' && coach.targetScreen !== 'MENU' && (
                <button
                  type="button"
                  onClick={() => enterDay(currentDay + 1)}
                  className="retro-btn text-[7px] py-2 px-2.5"
                  style={{ backgroundColor: '#2b1d00', border: '2px solid #ffaa00', color: '#ffcc44' }}
                >
                  ⏩ СЛЕД. ДЕНЬ
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. БОЕВЫЕ ЭКРАНЫ ИГРЫ */}
      {screen === 'MENU' && (
        <div className="p-3 max-w-2xl mx-auto space-y-3 text-[9px]">
          <div className="pixel-card p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[#aaa]">
                  Учебная комната: <b className="text-white">TUTOR</b>
                </div>
                <div className="text-[#666]">Игроков: 4/8 (1 неделя = 2 игровых года · карьера 60 лет)</div>
              </div>
              <span className="text-[8px] px-2 py-1 bg-[#141833] border border-[#334477] text-[#99ccff]">
                {dayMeta.title}
              </span>
            </div>

            {/* Таблица игроков комнаты */}
            <div className="pixel-card p-2 bg-[#0f0f1f]">
              <div className="text-[#aaa] mb-1">Игроки комнаты:</div>
              {[...allPlayers]
                .sort((a, b) => b.points - a.points)
                .map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 py-0.5 ${
                      p.id === ME_ID ? 'text-[#00ffaa] font-bold' : 'text-[#ddd]'
                    }`}
                  >
                    <span>
                      {p.username} {p.is_host ? '👑' : ''}
                    </span>
                    <span className="text-[#888]">
                      💰 {p.money.toLocaleString()} | 🏆 {p.points}
                    </span>
                  </div>
                ))}
            </div>

            {/* Инфо-карточка текущего дня */}
            <div className="pixel-card p-2.5 bg-[#101026] space-y-1">
              <div>
                Сегодня: <b className="text-[#ffdd00]">{schedule.label}</b> ({schedule.activity})
              </div>
              {currentDay === 7 && (
                <div className="text-[#66ccff]">
                  🌧 Прогноз осадков (шанс 25%): <b>ДОЖДЬ на трассе «Грунтовка 1»</b>!
                </div>
              )}
              <div className="text-[8px] text-[#aaa]">
                В реальной игре смена дня и автостарт гонок — ровно в <b>22:00 МСК</b> (если был оффлайн, повтор покажется сразу при входе).
              </div>
            </div>

            {/* Боевая сетка кнопок меню (как в реальной комнате!) */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              <button
                className="retro-btn"
                style={coach.targetScreen === 'GARAGE' ? highlightBtnStyle : undefined}
                onClick={() => openScreen('GARAGE')}
              >
                ГАРАЖ {storage.length > 0 ? `(📦${storage.length})` : ''}
              </button>

              {phase === 'TUNING' && (
                <button
                  className="retro-btn"
                  style={coach.targetScreen === 'SHOP' ? highlightBtnStyle : undefined}
                  onClick={() => openScreen('SHOP')}
                >
                  МАГАЗИН
                </button>
              )}

              {phase === 'DEALER' && (
                <button
                  className="retro-btn"
                  style={coach.targetScreen === 'DEALER' ? highlightBtnStyle : undefined}
                  onClick={() => openScreen('DEALER')}
                >
                  АВТОСАЛОН
                </button>
              )}

              <button
                className="retro-btn"
                style={{ borderColor: '#44ffaa', color: '#44ffaa' }}
                onClick={() => openScreen('PLAYERS')}
              >
                СОПЕРНИКИ
              </button>

              <button
                className={`retro-btn ${incomingTradeCount > 0 ? 'animate-pulse' : ''}`}
                style={
                  incomingTradeCount > 0
                    ? {
                        backgroundColor: '#2c2200',
                        border: '2px solid #ffdd00',
                        color: '#ffdd00',
                        boxShadow: '0 0 12px rgba(255, 221, 0, 0.75)',
                      }
                    : { borderColor: '#ffaa44', color: '#ffcc77' }
                }
                onClick={() => openScreen('TRADE')}
              >
                {incomingTradeCount > 0 ? `🤝 ТОРГОВЛЯ (${incomingTradeCount}) 🔥` : '🤝 ТОРГОВЛЯ'}
              </button>

              <button
                className="retro-btn"
                disabled={phase === 'DEALER'}
                title={phase === 'DEALER' ? 'В Воскресенье трассы новой недели ещё скрыты до 22:00' : undefined}
                style={coach.targetScreen === 'WORKLIST' ? highlightBtnStyle : undefined}
                onClick={() => {
                  if (phase !== 'DEALER') openScreen('WORKLIST');
                }}
              >
                ГОНОЧНЫЙ ЦЕНТР
              </button>

              {phase !== 'DEALER' && (
                <button
                  className="retro-btn"
                  style={coach.targetScreen === 'SCHEDULE' ? highlightBtnStyle : undefined}
                  onClick={() => openScreen('SCHEDULE')}
                >
                  РАСПИСАНИЕ
                </button>
              )}

              <button className="retro-btn" onClick={() => openScreen('RULES')}>
                ПРАВИЛА
              </button>

              {currentDay < 10 && (
                <button
                  className="retro-btn text-[#ffaa00]"
                  style={{
                    backgroundColor: '#261800',
                    border: '2px solid #ffaa00',
                    ...(coach.targetScreen === 'MENU' ? highlightBtnStyle : {}),
                  }}
                  onClick={() => {
                    if (phase === 'RACE_SETUP') runRaceDaySimulation();
                    else enterDay(currentDay + 1);
                  }}
                >
                  {phase === 'RACE_SETUP' ? '▶ ЗАПУСТИТЬ ГОНКИ (22:00)' : '⏩ СЛЕДУЮЩИЙ ДЕНЬ (22:00)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {screen === 'GARAGE' && (
        <Garage
          cars={cars}
          storage={storage as Part[]}
          gameStage={1}
          currentDay={currentDay}
          onBack={() => openScreen('MENU')}
          onRemovePart={(carId, idx) => handleJamshutRemove(carId, idx)}
          onRemovePartToStorage={handleRemovePartToStorage}
          onInstallFromStorage={handleInstallFromStorage}
          onSellCar={handleSellCar}
          santaConfig={{
            roomId: ROOM_ID,
            playerId: ME_ID,
            username: 'Вы',
            isAdmin: true,
            onBonusClaimed: (amt) => setMoney((m) => m + amt),
          }}
        />
      )}

      {screen === 'SHOP' && (
        <Marketplace
          money={money}
          gameYear={GAME_YEAR}
          cars={cars}
          shopVisits={shopVisits}
          onBuyPart={handleBuyPart}
          onRemovePart={handleJamshutRemove}
          onBack={() => openScreen('MENU')}
        />
      )}

      {screen === 'DEALER' && (
        <Dealer
          money={money}
          gameYear={GAME_YEAR}
          purchaseCounts={purchaseCounts}
          ownedCars={cars}
          onBuyCar={handleBuyCar}
          onBack={() => openScreen('MENU')}
          roomId={ROOM_ID}
          playerId={ME_ID}
          shopVisits={shopVisits}
          playerStorage={storage}
          onUseDiscount={handleUseDiscount}
          mockPlayers={allPlayers}
        />
      )}

      {screen === 'SCHEDULE' && <RaceSchedule gameYear={GAME_YEAR} onBack={() => openScreen('MENU')} />}

      {screen === 'PLAYERS' && (
        <Players roomId={ROOM_ID} mockPlayers={allPlayers} onBack={() => openScreen('MENU')} />
      )}

      {screen === 'RULES' && (
        <Rules onBack={() => openScreen('MENU')} claimedAchievements={claimedAchievements} />
      )}

      {screen === 'TRADE' && (
        <Trade
          roomId={ROOM_ID}
          playerId={ME_ID}
          username="Вы"
          money={money}
          cars={cars}
          storage={storage}
          offers={tradeOffers}
          onRefreshOffers={async () => {}}
          onRefreshPlayer={async () => {}}
          onBack={() => openScreen('MENU')}
          sandbox={{
            onCreateOffer: ({ itemType, car, part, price }) => {
              const created: TradeOffer = {
                id: `tut-my-offer-${Date.now()}`,
                roomId: ROOM_ID,
                sellerId: ME_ID,
                sellerName: 'Вы',
                itemType,
                car,
                part,
                price,
                declinedBy: [],
                createdAt: new Date().toISOString(),
              };
              setTradeOffers((prev) => [...prev, created]);
              return {};
            },
            onCancelOffer: (offer) => {
              setTradeOffers((prev) => prev.filter((o) => o.id !== offer.id));
              return {};
            },
            onDeclineOffer: (offer) => {
              setTradeOffers((prev) =>
                prev.map((o) => (o.id === offer.id ? { ...o, declinedBy: [...o.declinedBy, ME_ID] } : o)),
              );
              return {};
            },
            onBuyOffer: (offer) => {
              if (money < offer.price) return { error: 'Недостаточно средств' };
              setMoney((m) => m - offer.price);
              if (offer.itemType === 'car' && offer.car) {
                setCars((prev) => [...prev, { ...offer.car!, id: `tut-tr-car-${Date.now()}` }]);
              } else if (offer.itemType === 'part' && offer.part) {
                setStorage((prev) => [...prev, { ...offer.part!, id: `tut-tr-part-${Date.now()}` }]);
              }
              setTradeOffers((prev) => prev.filter((o) => o.id !== offer.id));
              setBoughtTradeFri(true);
              return {};
            },
          }}
        />
      )}

      {screen === 'WORKLIST' && (
        <div>
          {phase === 'RACE_SETUP' && (
            <div className="max-w-6xl mx-auto px-3 pt-2 flex justify-end">
              <button
                type="button"
                onClick={runRaceDaySimulation}
                className="retro-btn text-[8px] sm:text-[9px] py-2 px-4"
                style={{
                  backgroundColor: '#002c1e',
                  border: '2px solid #00ffaa',
                  color: '#00ffaa',
                  boxShadow: '0 0 12px rgba(0, 255, 170, 0.5)',
                }}
              >
                ▶ ЗАПУСТИТЬ ГОНКИ 22:00 ({myTodayEntries.length} заявок)
              </button>
            </div>
          )}
          <RaceCenter
            phase={phase === 'RACE_SETUP' ? 'RACE_DAY' : 'PREPARATION'}
            epochRevealed={true}
            cars={cars}
            gameYear={GAME_YEAR}
            roomId={ROOM_ID}
            playerId={ME_ID}
            currentDay={currentDay}
            raceWeather={raceWeather}
            tournamentState={tournamentState}
            playerMoney={money}
            onMoneyChange={(delta) => setMoney((m) => m + delta)}
            onRaceComplete={() => {}}
            onBack={() => openScreen('MENU')}
            sandbox={{
              entries: dayEntries,
              players: allPlayers,
              onSubmitEntry: (raceId, carId) => {
                setMyEntries((prev) => {
                  const withoutSameRace = prev.filter(
                    (e) => !(e.day === currentDay && e.player_id === ME_ID && e.race_id === raceId),
                  );
                  return [
                    ...withoutSameRace,
                    {
                      id: `me-e-${currentDay}-${raceId}`,
                      room_id: ROOM_ID,
                      player_id: ME_ID,
                      race_id: raceId,
                      car_id: carId,
                      day: currentDay,
                    },
                  ];
                });
              },
              onCancelEntry: (raceId) => {
                setMyEntries((prev) =>
                  prev.filter((e) => !(e.day === currentDay && e.player_id === ME_ID && e.race_id === raceId)),
                );
              },
              onJoinTournament: (carId) => {
                const chosen = cars.find((c) => c.id === carId);
                if (!chosen) return { error: 'Машина не найдена' };
                if (!chosen.tags?.some((t) => t.toLowerCase() === 'автоспорт')) {
                  return { error: 'Для турнира нужна машина с меткой АВТОСПОРТ' };
                }
                setCars((prev) => prev.map((c) => (c.id === carId ? { ...c, lockedForTournament: true } : c)));
                setTournamentState((prev) => ({
                  ...prev,
                  entries: [
                    ...prev.entries.filter((e) => e.playerId !== ME_ID),
                    { playerId: ME_ID, carId, sectionTimes: [0, 0, 0], totalTime: 0 },
                  ],
                }));
                return {};
              },
            }}
          />
        </div>
      )}

      {screen === 'RACE_RESULTS' && activeRaceResults && (
        <RaceResults
          roomId={ROOM_ID}
          currentDay={raceResultsDay}
          gameYear={GAME_YEAR}
          playerId={ME_ID}
          mockResults={activeRaceResults}
          onBack={() => {
            const targetNext = pendingNextDayAfterRace;
            setActiveRaceResults(null);
            setPendingNextDayAfterRace(null);
            if (targetNext) enterDay(targetNext);
            else openScreen('MENU');
          }}
        />
      )}

      {/* Финальное окно завершения учебной недели */}
      {weekCompletedModal && screen !== 'RACE_RESULTS' && (
        <div
          className="fixed inset-0 bg-black/85 flex items-center justify-center p-4"
          style={{ zIndex: 165 }}
          onClick={() => setWeekCompletedModal(false)}
        >
          <div
            className="pixel-card p-5 max-w-lg w-full space-y-3 text-[8px] sm:text-[9px]"
            style={{
              backgroundColor: '#0e1226',
              borderColor: '#00ff88',
              borderWidth: '3px',
              boxShadow: '0 0 28px rgba(0, 255, 136, 0.35)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center space-y-1">
              <div className="text-2xl">🏆</div>
              <h3 className="text-xs sm:text-sm retro-title" style={{ color: '#00ff88' }}>
                УЧЕБНАЯ НЕДЕЛЯ ПРОЙДЕНА!
              </h3>
            </div>

            <div className="bg-[#141834] border border-[#2d3666] p-3 space-y-1.5 text-[#ddd] leading-relaxed">
              <div>✔ Ты вживую прошёл тюнинг, веса трасс 0..8, вторник без Автоспорта и отправку на Турнир.</div>
              <div>✔ Переобул машину под 🌧 дождь (и увидел сход Сликов на старте), поторговал с игроком и поставил деталь со Склада.</div>
              <div>✔ Откатал все 3 гонки Мировой Серии одной машиной и купил авто в Автосалоне со скидкой −15%!</div>
            </div>

            <div className="bg-[#1b1605] border border-[#aa8822] p-2.5 space-y-1 text-[8px] text-[#ffe599] leading-relaxed">
              <div>• <b>Старт новой партии (Квалификация):</b> даёт только деньги (0 очков), а в первом Автосалоне 1960 всем открыты все 4 зала.</div>
              <div>• <b>Цены машин в Гараже:</b> в день покупки продать авто в банк нельзя; каждое воскресенье (каждые 2 игровых года) Р1/Р2 дешевеют на $600/$300 (до 50%), а редкие Р4/Р5 дорожают на +$500/+$1,000 вне зависимости от деталей.</div>
              <div>• <b>Финал карьеры (после 2020 г.):</b> «Последний заезд» из 14 трасс по всем меткам и эпохам (все веса = 1, до 1 авто на трассу).</div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setWeekCompletedModal(false)}
                className="retro-btn text-[8px] py-2 px-3"
                style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}
              >
                ОСТАТЬСЯ В ПЕСОЧНИЦЕ
              </button>
              <button
                type="button"
                onClick={resetTutorial}
                className="retro-btn text-[8px] py-2 px-3"
                style={{ backgroundColor: '#261c00', border: '2px solid #ffaa00', color: '#ffcc44' }}
              >
                ↺ ПРОЙТИ ЗАНОВО
              </button>
              <button
                type="button"
                onClick={onBack}
                className="retro-btn text-[8px] py-2 px-4"
                style={{ backgroundColor: '#003622', border: '2px solid #00ff88', color: '#00ffaa' }}
              >
                ✔ ВЕРНУТЬСЯ В ИГРУ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InteractiveTutorial;
