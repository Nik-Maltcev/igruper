import { AVAILABLE_CARS, LAST_RACE_TRACKS, LAST_RACE_YEAR, RACES_DATA, SHOPS, TOURNAMENTS_DATA } from '../constants';
import { Car, Part, RaceEntry, Room, RoomPlayer } from '../types';
import { getEffectiveStats } from './gameEngine';
import { getAllowedDealersCount, getScheduleDay, POWER_CATEGORIES } from './multiplayer';
import { getPartBaseName } from './prizeService';
import { checkRequirement } from '../components/RaceCenter';

const CLASS_PART_LIMITS: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };
const JAMSHUT_BRAND = 'Jam Shoot';
const JAMSHUT_LEGACY = 'Джамшут';
const DEALER_IDS = ['АЛЬФА', 'БЕТА', 'ГАММА', 'ДЕЛЬТА'];

function getCarClass(car: Car): string {
  if (car.carClass) return car.carClass;
  if (car.originalId) {
    const orig = AVAILABLE_CARS.find((c) => c.id === car.originalId);
    if (orig?.carClass) return orig.carClass;
  }
  const byName = AVAILABLE_CARS.find((c) => c.name === car.name);
  return byName?.carClass || 'A';
}

export interface DailyStatusSummary {
  allDone: boolean;
  /** Короткий бейдж для верхней строки экрана */
  shortBadge: string;
  /** Заголовок карточки в меню комнаты */
  headline: string;
  /** Подробные пункты для игрока */
  lines: string[];
  /** Целевой экран быстрого действия, если ещё есть что сделать */
  suggestedAction?: {
    label: string;
    view: 'SHOP' | 'WORKLIST' | 'DEALER' | 'GARAGE';
  };
}

export interface ComputeDailyStatusParams {
  room: Room;
  player: RoomPlayer;
  allPlayers?: RoomPlayer[];
  raceEntries?: RaceEntry[];
  purchaseCounts?: Record<string, number>;
}

function canInstallPartOnCar(car: Car, part: Part): boolean {
  const limit = CLASS_PART_LIMITS[getCarClass(car)] || 16;
  const installed = car.installedParts || [];
  if (installed.length >= limit) return false;
  if (part.requires && !installed.some((p) => p.slot === part.requires)) return false;
  if (part.slot && installed.some((p) => p.slot === part.slot)) return false;
  const baseName = getPartBaseName(part.name);
  if (installed.some((p) => p.id === part.id || getPartBaseName(p.name) === baseName)) return false;
  return true;
}

export function computeDailyActionStatus({
  room,
  player,
  allPlayers = [],
  raceEntries = [],
  purchaseCounts = {},
}: ComputeDailyStatusParams): DailyStatusSummary {
  const gameYear = room.current_year || 1960;
  const currentDay = room.current_day || 1;
  const money = player.money || 0;
  const cars = (player.garage || []).filter((c) => !c.lockedForTournament);
  const storage = player.storage || [];
  const shopVisits = player.shop_visits || {};

  // ─── 1. ДЕНЬ ТЮНИНГА (Пн / Ср / Пт / Вс финала) ───
  if (room.phase === 'TUNING') {
    const unlockedShops = SHOPS.filter((s) => s.unlockYear <= gameYear);

    let unvisitedCarsCount = 0;
    let minAffordablePartPrice: number | null = null;
    let minNextLockedByMoneyPrice: number | null = null;
    let affordableCarsCount = 0;

    for (const car of cars) {
      const rawVisit = shopVisits[car.id];
      const visitedBrand = rawVisit === JAMSHUT_LEGACY ? JAMSHUT_BRAND : rawVisit;
      if (!visitedBrand) unvisitedCarsCount++;

      let carHasAffordable = false;
      for (const shop of unlockedShops) {
        if (visitedBrand && visitedBrand !== shop.brand) continue;
        for (const part of shop.parts) {
          if (!canInstallPartOnCar(car, part)) continue;
          if (part.price <= money) {
            carHasAffordable = true;
            if (minAffordablePartPrice === null || part.price < minAffordablePartPrice) {
              minAffordablePartPrice = part.price;
            }
          } else {
            if (minNextLockedByMoneyPrice === null || part.price < minNextLockedByMoneyPrice) {
              minNextLockedByMoneyPrice = part.price;
            }
          }
        }
      }
      if (carHasAffordable) affordableCarsCount++;
    }

    // Призовые детали на складе, которые можно бесплатно поставить прямо сейчас
    const storageParts = storage.filter((item: any) => !(item && item.type === 'discount')) as Part[];
    const installableStorageParts = storageParts.filter((part) =>
      cars.some((car) => canInstallPartOnCar(car, part)),
    );

    const lines: string[] = [];

    if (affordableCarsCount > 0 && minAffordablePartPrice !== null) {
      lines.push(
        `Машины без визита в магазин сегодня: ${unvisitedCarsCount} из ${cars.length}.`,
      );
      lines.push(
        `Вы ещё можете сегодня потратить $${money.toLocaleString()} (доступны детали от $${minAffordablePartPrice.toLocaleString()}) или оставить их на будущее.`,
      );
      if (installableStorageParts.length > 0) {
        lines.push(
          `📦 На складе есть ${installableStorageParts.length} дет. — можно бесплатно установить в Гараже.`,
        );
      }
      return {
        allDone: false,
        shortBadge: `⏳ Тюнинг: есть ходы ($${money.toLocaleString()})`,
        headline: '🔧 СЕГОДНЯ ЕЩЁ ЕСТЬ ДОСТУПНЫЙ ТЮНИНГ (ПО ЖЕЛАНИЮ)',
        lines,
        suggestedAction: { label: '🔧 ОТКРЫТЬ МАГАЗИН', view: 'SHOP' },
      };
    }

    if (installableStorageParts.length > 0) {
      lines.push(
        `В магазинах на остаток $${money.toLocaleString()} доступных деталей больше нет, но на складе лежит ${installableStorageParts.length} дет. — можно бесплатно поставить в Гараже!`,
      );
      return {
        allDone: false,
        shortBadge: `📦 Склад: ${installableStorageParts.length} дет.`,
        headline: '📦 ЕСТЬ БЕСПЛАТНЫЕ ДЕТАЛИ НА СКЛАДЕ',
        lines,
        suggestedAction: { label: '🏎️ ОТКРЫТЬ ГАРАЖ', view: 'GARAGE' },
      };
    }

    if (cars.length === 0) {
      lines.push('Все ваши машины сейчас в гараже отсутствуют или уехали на турнир. Ждём 22:00 МСК.');
    } else if (minNextLockedByMoneyPrice !== null) {
      lines.push(
        `На доступные детали сегодня денег уже не хватает (ближайшая от $${minNextLockedByMoneyPrice.toLocaleString()}, остаток $${money.toLocaleString()} сохранится на будущее).`,
      );
      lines.push('Сегодня всё сделано — приходите завтра (смена дня в 22:00 МСК)!');
    } else {
      lines.push(
        `Все доступные сегодня слоты/магазины уже использованы. Остаток $${money.toLocaleString()} перейдёт на следующие дни.`,
      );
      lines.push('Сегодня всё сделано — приходите завтра (смена дня в 22:00 МСК)!');
    }

    return {
      allDone: true,
      shortBadge: '✔ На сегодня всё сделано',
      headline: '✔ СЕГОДНЯ ВСЁ СДЕЛАНО — ЖДЁМ 22:00 МСК',
      lines,
    };
  }

  // ─── 2. ДЕНЬ ГОНОК (Вт / Чт / Сб / Финал) ───
  if (room.phase === 'RACE_SETUP') {
    const isLastRace = gameYear >= LAST_RACE_YEAR;
    const cycleDay = currentDay <= 3 ? currentDay : ((currentDay - 4) % 7) + 4;
    const isCityRace = !isLastRace && cycleDay >= 4 && cycleDay <= 5;
    const isWorldSeries = !isLastRace && cycleDay >= 8 && cycleDay <= 9;

    const epochs = RACES_DATA.epochs || [];
    const specials = RACES_DATA.specials || [];
    const qualification = specials.find((s: any) => s.name === 'квалификация' || s.type === 'qualification');
    const epochData = epochs.find((e: any) => e.year === gameYear);

    let todayRaces: any[] = [];
    let roundReq = '';
    if (isLastRace) {
      todayRaces = LAST_RACE_TRACKS;
    } else if (cycleDay <= 2) {
      todayRaces = qualification?.races || [];
    } else if (cycleDay >= 4 && cycleDay <= 5) {
      const r = epochData?.rounds?.find((x: any) => x.round === 1);
      todayRaces = r?.races || [];
      roundReq = r?.requirement || '';
    } else if (cycleDay >= 6 && cycleDay <= 7) {
      const r = epochData?.rounds?.find((x: any) => x.round === 2);
      todayRaces = r?.races || [];
      roundReq = r?.requirement || '';
    } else if (isWorldSeries) {
      const r = epochData?.rounds?.find((x: any) => x.round === 3);
      todayRaces = r?.races || [];
      roundReq = r?.requirement || '';
    }

    const myEntries = raceEntries.filter((e) => e.player_id === player.id);
    const usedCarIds = new Set(
      isWorldSeries ? [] : myEntries.map((e) => e.car_id),
    );

    const totalRaces = todayRaces.length;
    let enteredRaces = 0;
    const actionableMissingNames: string[] = [];
    const unenterableMissingNames: string[] = [];

    todayRaces.forEach((race, idx) => {
      const raceId = race.name || race.id || `race-${idx}`;
      const isMainWorld = isWorldSeries && idx === 2;
      const isPaidWorld = isWorldSeries && idx === 0;

      if (isMainWorld) {
        const mainEntries = myEntries.filter((e) => e.race_id.startsWith('main-cat-'));
        if (mainEntries.length > 0) {
          enteredRaces++;
        } else {
          const hasEligible = cars.some((c) => {
            const eff = getEffectiveStats(c);
            return (
              checkRequirement(c, race.requirement || roundReq) &&
              POWER_CATEGORIES.some((cat) => eff.power >= cat.min && eff.power <= cat.max)
            );
          });
          if (hasEligible) actionableMissingNames.push(`${race.name} (Главная)`);
          else unenterableMissingNames.push(race.name);
        }
        return;
      }

      const existing = myEntries.find((e) => e.race_id === raceId);
      if (existing) {
        enteredRaces++;
      } else {
        const canPay = !isPaidWorld || money >= 1000;
        const hasEligible =
          canPay &&
          cars.some(
            (c) =>
              !usedCarIds.has(c.id) &&
              !(isCityRace && c.tags?.some((t) => t.toLowerCase() === 'автоспорт')) &&
              checkRequirement(c, race.requirement || roundReq),
          );
        if (hasEligible) actionableMissingNames.push(isPaidWorld ? `${race.name} ($1000)` : race.name);
        else unenterableMissingNames.push(isPaidWorld && !canPay ? `${race.name} (нужен взнос $1000)` : race.name);
      }
    });

    // Проверка записи на вторничный Турнир
    const sched = getScheduleDay(currentDay, gameYear);
    const tournDef = TOURNAMENTS_DATA.find((t) => t.years.includes(gameYear));
    const ts = room.tournament_state;
    const isTournamentSignupOpen =
      !!tournDef &&
      sched.raceType === 'CITY' &&
      (!ts || ts.completedSections === 0);
    const isRegisteredInTournament = !!ts?.entries?.some((e: any) => e.playerId === player.id);
    const hasAutosportCar = cars.some((c) =>
      c.tags?.some((t) => t.toLowerCase() === 'автоспорт'),
    );
    const canStillJoinTournament =
      isTournamentSignupOpen && !isRegisteredInTournament && hasAutosportCar;

    const lines: string[] = [
      `Сегодня вы назначили машин на заезды: ${enteredRaces} / ${totalRaces}.`,
    ];

    if (actionableMissingNames.length > 0) {
      lines.push(`Осталось назначить: ${actionableMissingNames.join(', ')}.`);
    }
    if (unenterableMissingNames.length > 0) {
      lines.push(`Нет подходящего авто / взноса для: ${unenterableMissingNames.join(', ')}.`);
    }
    if (canStillJoinTournament) {
      lines.push(`🏆 Открыта запись на турнир «${tournDef?.name}» — у вас есть авто с меткой АВТОСПОРТ!`);
    } else if (isRegisteredInTournament && ts && ts.completedSections < 3) {
      lines.push('🏆 Ваша машина участвует в турнире этой недели.');
    }

    const allDone = actionableMissingNames.length === 0 && !canStillJoinTournament;
    if (allDone) {
      lines.push('Сегодня всё сделано — гонки стартуют автоматически в 22:00 МСК!');
    }

    return {
      allDone,
      shortBadge: allDone
        ? `✔ Гонки: ${enteredRaces}/${totalRaces} готовы`
        : `⏳ Гонки: ${enteredRaces}/${totalRaces}`,
      headline: allDone
        ? `✔ СЕГОДНЯ ВСЁ СДЕЛАНО (${enteredRaces}/${totalRaces}) — ЖДЁМ СТАРТА В 22:00 МСК`
        : `🏁 ЗАПИСЬ НА ГОНКИ: НАЗНАЧЕНО ${enteredRaces} ИЗ ${totalRaces}`,
      lines,
      suggestedAction: allDone
        ? undefined
        : { label: '🏁 В ГОНОЧНЫЙ ЦЕНТР', view: 'WORKLIST' },
    };
  }

  // ─── 3. ДЕНЬ АВТОСАЛОНА (Воскресенье) ───
  if (room.phase === 'DEALER') {
    const playersForRank = allPlayers.length > 0 ? allPlayers : [player];
    const allowedDealersCount = getAllowedDealersCount(playersForRank, player.id);
    const visitedDealers = Object.keys(shopVisits)
      .filter((k) => k.startsWith('DEALER_') && shopVisits[k] === 'visited')
      .map((k) => k.replace('DEALER_', ''));
    const canVisitNewDealer = visitedDealers.length < allowedDealersCount;

    const epochCars = AVAILABLE_CARS.filter(
      (car: any) => car.year && car.year >= gameYear - 1 && car.year <= gameYear,
    );

    let minAffordableCarPrice: number | null = null;
    let minUnaffordableCarPrice: number | null = null;

    for (const dlrId of DEALER_IDS) {
      const dealerAccessible = visitedDealers.includes(dlrId) || canVisitNewDealer;
      if (!dealerAccessible) continue;

      const discountCount = storage.filter(
        (item: any) => item?.type === 'discount' && item.dealer === dlrId,
      ).length;
      const totalDiscountPct = Math.min(discountCount * 15, 100);

      for (const car of epochCars.filter((c: any) => c.dealer === dlrId)) {
        const remaining = (car.quantity || 1) - (purchaseCounts[car.id] || 0);
        if (remaining <= 0) continue;
        const effectivePrice =
          discountCount > 0 ? Math.round(car.price * (1 - totalDiscountPct / 100)) : car.price;
        if (effectivePrice <= money) {
          if (minAffordableCarPrice === null || effectivePrice < minAffordableCarPrice) {
            minAffordableCarPrice = effectivePrice;
          }
        } else {
          if (minUnaffordableCarPrice === null || effectivePrice < minUnaffordableCarPrice) {
            minUnaffordableCarPrice = effectivePrice;
          }
        }
      }
    }

    const lines: string[] = [
      `Посещено автосалонов сегодня: ${visitedDealers.length} из ${allowedDealersCount} доступных.`,
    ];

    if (minAffordableCarPrice !== null) {
      lines.push(
        `Вы ещё можете сегодня купить авто (от $${minAffordableCarPrice.toLocaleString()}, на балансе $${money.toLocaleString()}) или оставить деньги на тюнинг.`,
      );
      return {
        allDone: false,
        shortBadge: `⏳ Автосалон: от $${minAffordableCarPrice.toLocaleString()}`,
        headline: '🏪 АВТОСАЛОНЫ ОТКРЫТЫ (ПОКУПКИ ПО ЖЕЛАНИЮ)',
        lines,
        suggestedAction: { label: '🏪 ОТКРЫТЬ АВТОСАЛОН', view: 'DEALER' },
      };
    }

    if (minUnaffordableCarPrice !== null) {
      lines.push(
        `На оставшиеся машины сегодня не хватает бюджета (ближайшая от $${minUnaffordableCarPrice.toLocaleString()}, ваши $${money.toLocaleString()} сохранятся на тюнинг).`,
      );
    } else {
      lines.push(`В доступных салонах больше нет нераскупленных авто. Остаток $${money.toLocaleString()} сохранится на тюнинг.`);
    }
    lines.push('Сегодня всё сделано — приходите завтра (смена дня в 22:00 МСК)!');

    return {
      allDone: true,
      shortBadge: '✔ На сегодня всё сделано',
      headline: '✔ СЕГОДНЯ ВСЁ СДЕЛАНО — ЖДЁМ 22:00 МСК',
      lines,
    };
  }

  // ─── 4. ФАЗА РЕЗУЛЬТАТОВ / ОЖИДАНИЯ ───
  return {
    allDone: true,
    shortBadge: '🏁 Итоги дня',
    headline: '🏁 ДЕНЬ ЗАВЕРШЁН — ПОСМОТРИТЕ РЕЗУЛЬТАТЫ ГОНОК',
    lines: ['Все активные действия на сегодня завершены.'],
  };
}
