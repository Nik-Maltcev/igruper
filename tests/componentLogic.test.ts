// @vitest-environment node
/**
 * Tests for pure business logic functions defined inside React components.
 * These functions are re-implemented here since they're not exported,
 * but the logic is tested against the same rules.
 */
import { describe, it, expect } from 'vitest';
import { Car, Part } from '../types';

// ─── Re-implementations of component logic ───

// From Garage.tsx / Marketplace.tsx
const CLASS_PART_LIMITS: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };

// From Garage.tsx — dayToStage & getCurrentPrice
function dayToStage(day: number): number {
  if (!day || day < 10) return 0;
  return 1 + Math.floor((day - 10) / 7);
}

function getCurrentPrice(car: { price: number; rarity?: number; purchaseDay?: number }, currentStage: number): number {
  const base = car.price;
  const rarity = car.rarity ?? 3;
  const purchaseStage = car.purchaseDay !== undefined ? dayToStage(car.purchaseDay) : currentStage;
  const stagesOwned = Math.max(0, currentStage - purchaseStage);
  let price = base;
  if (rarity === 1) {
    price = Math.max(base * 0.5, base - 600 * stagesOwned);
  } else if (rarity === 2) {
    price = Math.max(base * 0.5, base - 300 * stagesOwned);
  } else if (rarity === 4) {
    price = base + 500 * stagesOwned;
  } else if (rarity === 5) {
    price = base + 1000 * stagesOwned;
  }
  return Math.round(price);
}

// From RaceResults.tsx — formatTime
function formatTime(seconds: number, raceName: string): string {
  const isDrag = raceName.toLowerCase().includes('дрэг');
  if (isDrag) {
    return `${seconds.toFixed(2)} сек`;
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 100);
  if (mins > 0) {
    return `${mins} мин ${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')} сек`;
  }
  return `${secs}.${ms.toString().padStart(2, '0')} сек`;
}

// From RaceCenter.tsx / RaceSchedule.tsx — weightColor
function weightColor(v: number) {
  if (v >= 6) return '#ff4444';
  if (v >= 4) return '#ffaa00';
  if (v >= 2) return '#ffdd00';
  if (v >= 1) return '#aaa';
  return '#333';
}

// From Garage.tsx / Dealer.tsx — coeffColor
function coeffColor(v: number) {
  if (v > 1) return '#44ff44';
  if (v < 1) return '#ff4444';
  return '#888';
}

// From Garage.tsx / Marketplace.tsx — boostBadges
function boostBadges(part: Part) {
  const b = part.boosts;
  const items: { text: string; positive: boolean }[] = [];
  if (b.power) items.push({ text: `${b.power > 0 ? '+' : ''}${b.power} лс`, positive: b.power > 0 });
  if (b.powerPct) items.push({ text: `${b.powerPct}% лс`, positive: b.powerPct > 0 });
  if (b.torque) items.push({ text: `${b.torque > 0 ? '+' : ''}${b.torque} Нм`, positive: b.torque > 0 });
  if (b.torquePct) items.push({ text: `${b.torquePct}% Нм`, positive: b.torquePct > 0 });
  if (b.topSpeed) items.push({ text: `${b.topSpeed > 0 ? '+' : ''}${b.topSpeed} км/ч`, positive: b.topSpeed > 0 });
  if (b.topSpeedPct) items.push({ text: `${b.topSpeedPct}% скор`, positive: b.topSpeedPct > 0 });
  if (b.accelerationPct) items.push({ text: `+${b.accelerationPct}% разг`, positive: true });
  if (b.handling) items.push({ text: `${b.handling > 0 ? '+' : ''}${b.handling} У`, positive: b.handling > 0 });
  if (b.offroad) items.push({ text: `${b.offroad > 0 ? '+' : ''}${b.offroad} П`, positive: b.offroad > 0 });
  return items;
}

// From RaceCenter.tsx — checkRequirement / checkSingleRequirement
// "+" — И; отдельные "или"/"и" — ИЛИ (перечисление вариантов), слабее И
function checkRequirement(car: any, req: string | null | undefined): boolean {
  if (!req || req.trim() === '') return true;
  const andTerms = req.toLowerCase().split(/\s*\+\s*/).map((s: string) => s.trim()).filter(Boolean);
  return andTerms.every((term: string) =>
    term.split(/\s+(?:или|и)\s+/).some((alt: string) => checkSingleRequirement(car, alt))
  );
}

function checkSingleRequirement(car: any, r0: string): boolean {
  let r = r0.trim().toLowerCase();
  r = r.replace(/^с(?=h)/i, 'c');
  let effectiveTire = car.roadType || null;
  const tiresPart = car.installedParts?.find((p: any) => p.slot === 'tires');
  if (tiresPart) {
    const n = tiresPart.name.toLowerCase();
    if (n.includes('слик')) effectiveTire = 'С';
    else if (n.includes('гоночн')) effectiveTire = 'Г';
    else if (n.includes('внедор')) effectiveTire = 'В';
    else if (n.includes('универс')) effectiveTire = 'У';
  }
  const hasTag = (t: string) => !!car.tags?.some((x: string) => x.toLowerCase() === t);

  // Все узнанные условия строки должны выполняться одновременно (И).
  let matched = false;
  let ok = true;
  const req = (applies: boolean, passes: boolean) => {
    if (!applies) return;
    matched = true;
    ok = ok && passes;
  };

  req(r.includes('автоспорт'), hasTag('автоспорт'));

  const epochMatch = r.match(/эпоха[\s-]*(?:(\d{2}))/);
  req(!!epochMatch, epochMatch ? car.epoch === parseInt(epochMatch[1]) : false);

  const rarityMatch = r.match(/[рp]едкость\s*(\d)/);
  req(!!rarityMatch, rarityMatch ? car.rarity === parseInt(rarityMatch[1]) : false);

  const classMatch = r.match(/([a-zа-я])[-\s]*класс/) || r.match(/класс[\s:]*([a-zа-я])/);
  if (classMatch) {
    let letter = classMatch[1].toUpperCase();
    if (letter === 'А') letter = 'A';
    if (letter === 'В') letter = 'B';
    if (letter === 'С') letter = 'C';
    if (letter === 'Д') letter = 'D';
    if (letter === 'Е') letter = 'E';
    req(true, car.carClass === letter);
  }
  if (r.includes('авто') && r.includes('класс')) {
    const m = r.match(/авто\s+([a-zа-я])[-\s]*класс/);
    if (m) {
      let letter = m[1].toUpperCase();
      if (letter === 'А') letter = 'A';
      if (letter === 'В') letter = 'B';
      if (letter === 'С') letter = 'C';
      req(true, car.carClass === letter);
    }
  }

  // "hot hatch" — особая метка: обычный хэтчбек под неё не подпадает
  // (проверяем ДО общего хэтчбека, т.к. "hot hatch" содержит подстроку "hatch")
  req(r.includes('hot hatch'), hasTag('hot hatch'));
  req((r.includes('хэтчбэк') || r.includes('хэтчбек') || r.includes('hatch')) && !r.includes('hot hatch'), hasTag('хэтчбэк') || hasTag('хэтчбек'));
  req(r.includes('купе'), hasTag('купе'));
  req(r.includes('седан'), hasTag('седан'));
  req(r.includes('внедорожник'), hasTag('внедорожник'));
  req(r.includes('muscle'), hasTag('muscle car'));
  req(r.includes('комфорт'), hasTag('комфорт'));
  req(r.includes('коллекция'), hasTag('коллекция'));
  req(r.includes('widow maker'), hasTag('widow maker'));

  req(r.includes('франция'), hasTag('франция'));
  req(r.includes('сша'), hasTag('сша'));
  req(r.includes('италия'), hasTag('италия'));
  req(r.includes('германия'), hasTag('германия'));
  req(r.includes('япония'), hasTag('япония'));
  req(r.includes('ссср'), hasTag('ссср'));

  const brands = ['porsche', 'ferrari', 'lamborghini', 'bmw', 'ford', 'chevrolet', 'renault', 'citroen'];
  for (const brand of brands) {
    req(r.includes(brand), car.name.toLowerCase().includes(brand));
  }

  req(r.includes('слик'), effectiveTire === 'С');
  req(r.includes('шин') && (r.includes('внедорож') || r.includes('шипов')), effectiveTire === 'В');
  req(r.includes('шин') && r.includes('универсал'), effectiveTire === 'У');
  req(r.includes('шин') && r.includes('гоночн'), effectiveTire === 'Г');

  const powerRange = r.match(/(\d+)[-–](\d+)\s*л[сc]/);
  req(!!powerRange, powerRange ? car.stats.power >= parseInt(powerRange[1]) && car.stats.power <= parseInt(powerRange[2]) : false);
  const powerTo = r.match(/мощность\s*до\s*(\d+)/);
  req(!!powerTo, powerTo ? car.stats.power <= parseInt(powerTo[1]) : false);
  const powerAbove = r.match(/мощность\s*выше\s*(\d+)/);
  req(!!powerAbove, powerAbove ? car.stats.power > parseInt(powerAbove[1]) : false);
  const powerBelow = r.match(/мощность\s*менее\s*(\d+)/);
  req(!!powerBelow, powerBelow ? car.stats.power < parseInt(powerBelow[1]) : false);

  const handlingAbove = r.match(/управляемость\s*выше\s*(\d+)/);
  req(!!handlingAbove, handlingAbove ? car.stats.handling > parseInt(handlingAbove[1]) : false);
  const offroadAbove = r.match(/проходимость\s*выше\s*(\d+)/);
  req(!!offroadAbove, offroadAbove ? car.stats.offroad > parseInt(offroadAbove[1]) : false);
  const speedAbove = r.match(/скорость\s*выше\s*(\d+)/);
  req(!!speedAbove, speedAbove ? car.stats.topSpeed > parseInt(speedAbove[1]) : false);

  req(r.includes('оплатить'), true);

  req(r.includes('полностью установленны') || r.includes('полным установленным лимитом'), (() => {
    const limits: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };
    const limit = limits[car.carClass] || 16;
    return car.installedParts.length >= limit;
  })());

  req(r.includes('нем ') || r.includes('немецк'), hasTag('германия'));

  // Голая эпоха после ИЛИ: "эпоха 80ых или 90-ых" → альтернатива "90-ых"
  const bareEpoch = r.match(/^(\d{2})\s*[-–]?\s*(?:ые|ых|е|х)(?!\d)/);
  req(!!bareEpoch, bareEpoch ? car.epoch === parseInt(bareEpoch[1]) : false);

  if (!matched) return true;
  return ok;
}

// From Dealer.tsx — расчёт цены машины со скидками салона
// (каждая скидка −15%, суммируются до 100%)
function dealerDiscountPct(discountCount: number): number {
  return Math.min(discountCount * 15, 100);
}

function dealerEffectivePrice(carPrice: number, discountCount: number): number {
  return Math.round(carPrice * (1 - dealerDiscountPct(discountCount) / 100));
}

// Dealer access control logic
function getAllowedDealersCount(playerCount: number, myRank: number): number {
  if (playerCount < 3) return 4;
  if (playerCount === 3) {
    if (myRank === 1) return 1;
    if (myRank === 2) return 2;
    return 3;
  }
  if (playerCount === 4) {
    if (myRank === 1) return 1;
    if (myRank === 2) return 2;
    if (myRank === 3) return 3;
    return 4;
  }
  if (playerCount === 5) {
    if (myRank === 1) return 1;
    if (myRank === 2) return 2;
    if (myRank === 3) return 3;
    return 4;
  }
  if (playerCount === 6) {
    if (myRank <= 2) return 1;
    if (myRank === 3) return 2;
    if (myRank === 4) return 3;
    return 4;
  }
  if (playerCount === 7) {
    if (myRank <= 2) return 1;
    if (myRank <= 4) return 2;
    if (myRank === 5) return 3;
    return 4;
  }
  if (playerCount >= 8) {
    if (myRank <= 2) return 1;
    if (myRank <= 4) return 2;
    if (myRank <= 6) return 3;
    return 4;
  }
  return 4;
}

// ─── Helper ───
function makeCar(overrides: any = {}): any {
  return {
    id: 'car-1', name: 'BMW 320i', price: 10000, carClass: 'A', epoch: 60,
    rarity: 3, roadType: 'У', tags: [], installedParts: [],
    stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 },
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════
// getCurrentPrice
// ═══════════════════════════════════════════════════════

describe('getCurrentPrice', () => {
  it('rarity 3 — price stays the same regardless of stage', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 3, purchaseDay: 1 }, 0)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 3, purchaseDay: 1 }, 5)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 3, purchaseDay: 1 }, 100)).toBe(10000);
  });

  it('только что купленная машина стоит как в автосалоне', () => {
    // Редкость 5, куплена в воскресенье 15-го этапа (день 10 + 14*7 = 108)
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 108 }, dayToStage(108))).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 4, purchaseDay: 108 }, dayToStage(108))).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 73 }, dayToStage(73))).toBe(10000);
  });

  it('rarity 1 — −600 за каждый этап в гараже, минимум 50%', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 1 }, 0)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 1 }, 1)).toBe(9400);
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 1 }, 5)).toBe(7000);
    // At stage 10: 10000 - 6000 = 4000, but min is 5000
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 1 }, 10)).toBe(5000);
    // At stage 20: 10000 - 12000 → clamped to 5000
    expect(getCurrentPrice({ price: 10000, rarity: 1, purchaseDay: 1 }, 20)).toBe(5000);
  });

  it('rarity 2 — −300 за каждый этап в гараже, минимум 50%', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 2, purchaseDay: 1 }, 0)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 2, purchaseDay: 1 }, 1)).toBe(9700);
    expect(getCurrentPrice({ price: 10000, rarity: 2, purchaseDay: 1 }, 10)).toBe(7000);
    // At stage 20: 10000 - 6000 = 4000, clamped to 5000
    expect(getCurrentPrice({ price: 10000, rarity: 2, purchaseDay: 1 }, 20)).toBe(5000);
  });

  it('rarity 4 — +500 за каждый этап в гараже', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 4, purchaseDay: 1 }, 0)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 4, purchaseDay: 1 }, 1)).toBe(10500);
    expect(getCurrentPrice({ price: 10000, rarity: 4, purchaseDay: 1 }, 10)).toBe(15000);
  });

  it('rarity 5 — +1000 за каждый этап в гараже', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 1 }, 0)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 1 }, 1)).toBe(11000);
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 1 }, 10)).toBe(20000);
  });

  it('цена меняется строго каждое воскресенье при переходе +2 игровых года (напр. 1968 -> 1970)', () => {
    // Куплена в воскресенье 1968 года (день 31, этап 4), в субботу 1968 (день 37, этап 4) цена прежняя
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 31 }, dayToStage(37))).toBe(10000);
    // Наступило воскресенье 1970 года (день 38, этап 5) — Р5 +$1000, Р4 +$500
    expect(getCurrentPrice({ price: 10000, rarity: 5, purchaseDay: 31 }, dayToStage(38))).toBe(11000);
    expect(getCurrentPrice({ price: 10000, rarity: 4, purchaseDay: 31 }, dayToStage(38))).toBe(10500);
  });

  it('без purchaseDay (старые сейвы) цена не меняется', () => {
    expect(getCurrentPrice({ price: 10000, rarity: 5 }, 15)).toBe(10000);
    expect(getCurrentPrice({ price: 10000, rarity: 1 }, 20)).toBe(10000);
  });

  it('defaults to rarity 3 when undefined', () => {
    expect(getCurrentPrice({ price: 10000, purchaseDay: 1 }, 5)).toBe(10000);
  });

  it('rounds to integer', () => {
    const price = getCurrentPrice({ price: 9999, rarity: 1, purchaseDay: 1 }, 1);
    expect(Number.isInteger(price)).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════
// formatTime
// ═══════════════════════════════════════════════════════

describe('formatTime', () => {
  it('drag race shows seconds with 2 decimals', () => {
    expect(formatTime(12.345, 'Ночной Дрэг')).toBe('12.35 сек');
    expect(formatTime(8.1, 'дрэг')).toBe('8.10 сек');
  });

  it('non-drag race under 60s shows seconds', () => {
    expect(formatTime(45.67, 'Тоге Дрифт')).toBe('45.67 сек');
  });

  it('non-drag race over 60s shows minutes:seconds', () => {
    expect(formatTime(125.5, 'Грунтовое Ралли')).toBe('2 мин 05.50 сек');
  });

  it('handles exact minute boundary', () => {
    expect(formatTime(60.0, 'Ралли')).toBe('1 мин 00.00 сек');
  });

  it('handles zero seconds', () => {
    expect(formatTime(0, 'Ралли')).toBe('0.00 сек');
  });

  it('handles large times', () => {
    const result = formatTime(3661.5, 'Ралли');
    expect(result).toContain('мин');
  });
});

// ═══════════════════════════════════════════════════════
// weightColor
// ═══════════════════════════════════════════════════════

describe('weightColor', () => {
  it('returns red for >= 6', () => {
    expect(weightColor(6)).toBe('#ff4444');
    expect(weightColor(10)).toBe('#ff4444');
  });

  it('returns orange for >= 4', () => {
    expect(weightColor(4)).toBe('#ffaa00');
    expect(weightColor(5)).toBe('#ffaa00');
  });

  it('returns yellow for >= 2', () => {
    expect(weightColor(2)).toBe('#ffdd00');
    expect(weightColor(3)).toBe('#ffdd00');
  });

  it('returns gray for >= 1', () => {
    expect(weightColor(1)).toBe('#aaa');
  });

  it('returns dark for < 1', () => {
    expect(weightColor(0)).toBe('#333');
    expect(weightColor(0.5)).toBe('#333');
  });
});

// ═══════════════════════════════════════════════════════
// coeffColor
// ═══════════════════════════════════════════════════════

describe('coeffColor', () => {
  it('returns green for > 1', () => {
    expect(coeffColor(1.5)).toBe('#44ff44');
    expect(coeffColor(2)).toBe('#44ff44');
  });

  it('returns red for < 1', () => {
    expect(coeffColor(0.5)).toBe('#ff4444');
    expect(coeffColor(0.9)).toBe('#ff4444');
  });

  it('returns gray for exactly 1', () => {
    expect(coeffColor(1)).toBe('#888');
  });
});

// ═══════════════════════════════════════════════════════
// boostBadges
// ═══════════════════════════════════════════════════════

describe('boostBadges', () => {
  it('returns empty array for no boosts', () => {
    const part: Part = { id: 'p1', name: 'Empty', boosts: {}, price: 0, icon: '' };
    expect(boostBadges(part)).toEqual([]);
  });

  it('shows positive power boost', () => {
    const part: Part = { id: 'p1', name: 'Turbo', boosts: { power: 50 }, price: 0, icon: '' };
    const badges = boostBadges(part);
    expect(badges).toHaveLength(1);
    expect(badges[0].text).toBe('+50 лс');
    expect(badges[0].positive).toBe(true);
  });

  it('shows negative power boost', () => {
    const part: Part = { id: 'p1', name: 'Heavy', boosts: { power: -10 }, price: 0, icon: '' };
    const badges = boostBadges(part);
    expect(badges[0].text).toBe('-10 лс');
    expect(badges[0].positive).toBe(false);
  });

  it('shows percentage boosts', () => {
    const part: Part = { id: 'p1', name: 'Chip', boosts: { powerPct: 15, torquePct: 10 }, price: 0, icon: '' };
    const badges = boostBadges(part);
    expect(badges).toHaveLength(2);
    expect(badges[0].text).toBe('15% лс');
    expect(badges[1].text).toBe('10% Нм');
  });

  it('shows all boost types', () => {
    const part: Part = {
      id: 'p1', name: 'Super', price: 0, icon: '',
      boosts: { power: 10, torque: 20, topSpeed: 5, handling: 8, offroad: 3, accelerationPct: 5 },
    };
    const badges = boostBadges(part);
    expect(badges).toHaveLength(6);
  });

  it('accelerationPct is always positive', () => {
    const part: Part = { id: 'p1', name: 'Cam', boosts: { accelerationPct: 10 }, price: 0, icon: '' };
    const badges = boostBadges(part);
    expect(badges[0].positive).toBe(true);
    expect(badges[0].text).toBe('+10% разг');
  });
});

// ═══════════════════════════════════════════════════════
// CLASS_PART_LIMITS
// ═══════════════════════════════════════════════════════

describe('CLASS_PART_LIMITS', () => {
  it('A class has 16 slots', () => expect(CLASS_PART_LIMITS['A']).toBe(16));
  it('B class has 14 slots', () => expect(CLASS_PART_LIMITS['B']).toBe(14));
  it('C class has 12 slots', () => expect(CLASS_PART_LIMITS['C']).toBe(12));
  it('D class has 10 slots', () => expect(CLASS_PART_LIMITS['D']).toBe(10));
  it('E class has 8 slots', () => expect(CLASS_PART_LIMITS['E']).toBe(8));
  it('R class has 6 slots', () => expect(CLASS_PART_LIMITS['R']).toBe(6));
  it('S class has 4 slots', () => expect(CLASS_PART_LIMITS['S']).toBe(4));
});

// ═══════════════════════════════════════════════════════
// checkRequirement
// ═══════════════════════════════════════════════════════

describe('checkRequirement', () => {
  it('returns true for empty requirement', () => {
    expect(checkRequirement(makeCar(), '')).toBe(true);
    expect(checkRequirement(makeCar(), null)).toBe(true);
    expect(checkRequirement(makeCar(), undefined)).toBe(true);
    expect(checkRequirement(makeCar(), '   ')).toBe(true);
  });

  // Tags
  it('checks автоспорт tag', () => {
    expect(checkRequirement(makeCar({ tags: ['АВТОСПОРТ'] }), 'автоспорт')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Спорт'] }), 'автоспорт')).toBe(false);
    expect(checkRequirement(makeCar({ tags: [] }), 'автоспорт')).toBe(false);
  });

  it('checks хэтчбек tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек'] }), 'хэтчбек')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбэк'] }), 'хэтчбэк')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Седан'] }), 'хэтчбек')).toBe(false);
  });

  it('checks hot hatch tag — обычный хэтчбек не проходит', () => {
    // hot hatch проходит требование "hot hatch"
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'hot hatch'] }), 'hot hatch')).toBe(true);
    // обычный хэтчбек под "hot hatch" НЕ подпадает
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек'] }), 'hot hatch')).toBe(false);
    // hot hatch не проходит требование "hot hatch", если метки нет
    expect(checkRequirement(makeCar({ tags: ['США'] }), 'hot hatch')).toBe(false);
    // составные требования из данных гонок
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'США', 'hot hatch'] }), 'hot hatch +США')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'США'] }), 'hot hatch +США')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'США'] }), 'США + hot hatch')).toBe(false);
    // hot hatch остаётся хэтчбеком: общее требование "хэтчбек" по-прежнему проходит
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'hot hatch'] }), 'хэтчбек')).toBe(true);
  });

  it('checks купе tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Купе'] }), 'купе')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Седан'] }), 'купе')).toBe(false);
  });

  it('checks седан tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Седан'] }), 'седан')).toBe(true);
  });

  it('checks внедорожник tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Внедорожник'] }), 'внедорожник')).toBe(true);
  });

  it('checks muscle car tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Muscle Car'] }), 'muscle car')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Muscle Car'] }), 'muscle')).toBe(true);
  });

  it('checks комфорт tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Комфорт'] }), 'комфорт')).toBe(true);
  });

  it('checks коллекция tag', () => {
    expect(checkRequirement(makeCar({ tags: ['Коллекция'] }), 'коллекция')).toBe(true);
  });

  // Countries
  it('checks country tags', () => {
    expect(checkRequirement(makeCar({ tags: ['Франция'] }), 'Франция')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['США'] }), 'США')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Италия'] }), 'Италия')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Германия'] }), 'Германия')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Япония'] }), 'Япония')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['СССР'] }), 'СССР')).toBe(true);
  });

  it('checks немецк → Германия', () => {
    expect(checkRequirement(makeCar({ tags: ['Германия'] }), 'немецкий')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Франция'] }), 'немецкий')).toBe(false);
  });

  // Epoch
  it('checks epoch requirement', () => {
    expect(checkRequirement(makeCar({ epoch: 60 }), 'эпоха 60')).toBe(true);
    expect(checkRequirement(makeCar({ epoch: 70 }), 'эпоха 60')).toBe(false);
    expect(checkRequirement(makeCar({ epoch: 80 }), 'эпоха - 80-ые')).toBe(true);
  });

  // Rarity
  it('checks rarity requirement', () => {
    expect(checkRequirement(makeCar({ rarity: 3 }), 'редкость 3')).toBe(true);
    expect(checkRequirement(makeCar({ rarity: 1 }), 'редкость 3')).toBe(false);
    expect(checkRequirement(makeCar({ rarity: 5 }), 'редкость 5')).toBe(true);
  });

  // Car class
  it('checks car class requirement (Cyrillic)', () => {
    expect(checkRequirement(makeCar({ carClass: 'A' }), 'А-класс')).toBe(true);
    expect(checkRequirement(makeCar({ carClass: 'B' }), 'А-класс')).toBe(false);
    expect(checkRequirement(makeCar({ carClass: 'C' }), 'С-класс')).toBe(true);
  });

  it('checks car class requirement (Latin)', () => {
    expect(checkRequirement(makeCar({ carClass: 'A' }), 'A-класс')).toBe(true);
    expect(checkRequirement(makeCar({ carClass: 'E' }), 'E-класс')).toBe(true);
  });

  // Brands
  it('checks brand by car name', () => {
    expect(checkRequirement(makeCar({ name: 'BMW 320i' }), 'BMW')).toBe(true);
    expect(checkRequirement(makeCar({ name: 'Ford Mustang' }), 'Ford')).toBe(true);
    expect(checkRequirement(makeCar({ name: 'Porsche 911' }), 'Porsche')).toBe(true);
    expect(checkRequirement(makeCar({ name: 'Ferrari F40' }), 'Ferrari')).toBe(true);
    expect(checkRequirement(makeCar({ name: 'BMW 320i' }), 'Ford')).toBe(false);
  });

  // Tires
  it('checks tire type requirement', () => {
    expect(checkRequirement(makeCar({ roadType: 'С' }), 'слик')).toBe(true);
    expect(checkRequirement(makeCar({ roadType: 'У' }), 'слик')).toBe(false);
    expect(checkRequirement(makeCar({ roadType: 'В' }), 'внедорожные шины')).toBe(true);
    expect(checkRequirement(makeCar({ roadType: 'У' }), 'универсальные шины')).toBe(true);
    expect(checkRequirement(makeCar({ roadType: 'Г' }), 'гоночные шины')).toBe(true);
  });

  it('installed tire part overrides roadType for requirement check', () => {
    const car = makeCar({
      roadType: 'У',
      installedParts: [{ slot: 'tires', name: 'Слик Pro', boosts: {} }],
    });
    expect(checkRequirement(car, 'слик')).toBe(true);
  });

  // Power ranges
  it('checks power range requirement', () => {
    expect(checkRequirement(makeCar({ stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), '100-200 лс')).toBe(true);
    expect(checkRequirement(makeCar({ stats: { power: 250, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), '100-200 лс')).toBe(false);
  });

  it('checks мощность до X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 100, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность до 150')).toBe(true);
    expect(checkRequirement(makeCar({ stats: { power: 200, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность до 150')).toBe(false);
  });

  it('checks мощность выше X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 200, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность выше 150')).toBe(true);
    expect(checkRequirement(makeCar({ stats: { power: 100, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность выше 150')).toBe(false);
  });

  it('checks мощность менее X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 100, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность менее 150')).toBe(true);
    expect(checkRequirement(makeCar({ stats: { power: 200, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } }), 'мощность менее 150')).toBe(false);
  });

  // Stat thresholds
  it('checks управляемость выше X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 80, offroad: 30 } }), 'управляемость выше 50')).toBe(true);
    expect(checkRequirement(makeCar({ stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 30, offroad: 30 } }), 'управляемость выше 50')).toBe(false);
  });

  it('checks проходимость выше X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 60 } }), 'проходимость выше 50')).toBe(true);
  });

  it('checks скорость выше X', () => {
    expect(checkRequirement(makeCar({ stats: { power: 150, torque: 200, topSpeed: 300, acceleration: 8, handling: 50, offroad: 30 } }), 'скорость выше 250')).toBe(true);
  });

  // Combined requirements
  it('checks combined requirements with +', () => {
    const car = makeCar({ tags: ['Хэтчбек', 'США'], stats: { power: 150, torque: 200, topSpeed: 220, acceleration: 8, handling: 50, offroad: 30 } });
    expect(checkRequirement(car, 'хэтчбек + США')).toBe(true);
    expect(checkRequirement(car, 'хэтчбек + Германия')).toBe(false);
  });

  it('all conditions must be met for combined', () => {
    const car = makeCar({ tags: ['Купе', 'Германия'], carClass: 'B' });
    expect(checkRequirement(car, 'купе + Германия')).toBe(true);
    expect(checkRequirement(car, 'купе + Франция')).toBe(false);
  });

  // И/ИЛИ operators
  it('ИЛИ — enough to match any alternative ("седан или хэтчбек")', () => {
    expect(checkRequirement(makeCar({ tags: ['Седан'] }), 'седан или хэтчбек')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек'] }), 'седан или хэтчбек')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Купе'] }), 'седан или хэтчбек')).toBe(false);
  });

  it('И между странами — перечисление вариантов ("США и Франция")', () => {
    expect(checkRequirement(makeCar({ tags: ['США'] }), 'США и Франция')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Франция'] }), 'США и Франция')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Германия'] }), 'США и Франция')).toBe(false);
  });

  it('И связывает сильнее ИЛИ ("США + эпоха 60-ых или 70-ых")', () => {
    expect(checkRequirement(makeCar({ tags: ['США'], epoch: 60 }), 'США + эпоха 60-ых или 70-ых')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['США'], epoch: 70 }), 'США + эпоха 60-ых или 70-ых')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['США'], epoch: 80 }), 'США + эпоха 60-ых или 70-ых')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Франция'], epoch: 60 }), 'США + эпоха 60-ых или 70-ых')).toBe(false);
  });

  it('голая эпоха после ИЛИ ("купе + эпоха 80ых или 90-ых")', () => {
    expect(checkRequirement(makeCar({ tags: ['Купе'], epoch: 80 }), 'купе + эпоха 80ых или 90-ых')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Купе'], epoch: 90 }), 'купе + эпоха 80ых или 90-ых')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Купе'], epoch: 60 }), 'купе + эпоха 80ых или 90-ых')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Седан'], epoch: 90 }), 'купе + эпоха 80ых или 90-ых')).toBe(false);
  });

  it('несколько условий без разделителя работают как И', () => {
    expect(checkRequirement(makeCar({ tags: ['Франция'], roadType: 'С' }), 'Франция на сликах')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Франция'], roadType: 'У' }), 'Франция на сликах')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Германия', 'Седан'] }), 'нем седан')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Германия', 'Купе'] }), 'нем седан')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек', 'США'] }), 'хэтчбек США')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Хэтчбек'] }), 'хэтчбек США')).toBe(false);
    expect(checkRequirement(makeCar({ tags: ['Италия'], carClass: 'E' }), 'Италия Е-класса')).toBe(true);
    expect(checkRequirement(makeCar({ tags: ['Италия'], carClass: 'B' }), 'Италия Е-класса')).toBe(false);
  });

  // Payment requirement (always passes)
  it('оплатить 1000 always returns true', () => {
    expect(checkRequirement(makeCar(), 'оплатить 1000')).toBe(true);
  });

  // Full part limit
  it('checks полностью установленным лимитом', () => {
    const fullCar = makeCar({
      carClass: 'S',
      installedParts: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `Part ${i}`, boosts: {}, price: 0, icon: '' })),
    });
    expect(checkRequirement(fullCar, 'полностью установленным лимитом')).toBe(true);

    const notFullCar = makeCar({
      carClass: 'S',
      installedParts: [{ id: 'p1', name: 'Part', boosts: {}, price: 0, icon: '' }],
    });
    expect(checkRequirement(notFullCar, 'полностью установленным лимитом')).toBe(false);
  });

  // Unknown requirement defaults to true
  it('unknown requirement returns true', () => {
    expect(checkRequirement(makeCar(), 'какое-то неизвестное требование')).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════
// Скидки автосалона (Dealer)
// ═══════════════════════════════════════════════════════

describe('dealerEffectivePrice', () => {
  it('без скидок цена салонная', () => {
    expect(dealerEffectivePrice(21000, 0)).toBe(21000);
    expect(dealerDiscountPct(0)).toBe(0);
  });

  it('одна скидка −15%', () => {
    expect(dealerDiscountPct(1)).toBe(15);
    expect(dealerEffectivePrice(21000, 1)).toBe(17850);
    expect(dealerEffectivePrice(10000, 1)).toBe(8500);
  });

  it('скидки суммируются, максимум 100%', () => {
    expect(dealerDiscountPct(2)).toBe(30);
    expect(dealerEffectivePrice(21000, 2)).toBe(14700);
    expect(dealerDiscountPct(7)).toBe(100);
    expect(dealerEffectivePrice(21000, 7)).toBe(0);
  });

  it('сценарий из бага: 20 000 хватает на машину за 21 000 со скидкой', () => {
    const price = dealerEffectivePrice(21000, 1);
    expect(price).toBeLessThanOrEqual(20000);
  });

  it('цена всегда целая', () => {
    expect(Number.isInteger(dealerEffectivePrice(9999, 1))).toBe(true);
    expect(Number.isInteger(dealerEffectivePrice(5555, 3))).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════
// getAllowedDealersCount (Dealer access control)
// ═══════════════════════════════════════════════════════

describe('getAllowedDealersCount', () => {
  it('< 3 players: everyone gets 4 dealers', () => {
    expect(getAllowedDealersCount(2, 1)).toBe(4);
    expect(getAllowedDealersCount(1, 1)).toBe(4);
  });

  it('3 players: 1st=1, 2nd=2, 3rd=3', () => {
    expect(getAllowedDealersCount(3, 1)).toBe(1);
    expect(getAllowedDealersCount(3, 2)).toBe(2);
    expect(getAllowedDealersCount(3, 3)).toBe(3);
  });

  it('4 players: 1st=1, 2nd=2, 3rd=3, 4th=4', () => {
    expect(getAllowedDealersCount(4, 1)).toBe(1);
    expect(getAllowedDealersCount(4, 2)).toBe(2);
    expect(getAllowedDealersCount(4, 3)).toBe(3);
    expect(getAllowedDealersCount(4, 4)).toBe(4);
  });

  it('5 players: 1st=1, 2nd=2, 3rd=3, 4th-5th=4', () => {
    expect(getAllowedDealersCount(5, 1)).toBe(1);
    expect(getAllowedDealersCount(5, 2)).toBe(2);
    expect(getAllowedDealersCount(5, 3)).toBe(3);
    expect(getAllowedDealersCount(5, 4)).toBe(4);
    expect(getAllowedDealersCount(5, 5)).toBe(4);
  });

  it('6 players: 1st-2nd=1, 3rd=2, 4th=3, 5th-6th=4', () => {
    expect(getAllowedDealersCount(6, 1)).toBe(1);
    expect(getAllowedDealersCount(6, 2)).toBe(1);
    expect(getAllowedDealersCount(6, 3)).toBe(2);
    expect(getAllowedDealersCount(6, 4)).toBe(3);
    expect(getAllowedDealersCount(6, 5)).toBe(4);
    expect(getAllowedDealersCount(6, 6)).toBe(4);
  });

  it('7 players: 1st-2nd=1, 3rd-4th=2, 5th=3, 6th-7th=4', () => {
    expect(getAllowedDealersCount(7, 1)).toBe(1);
    expect(getAllowedDealersCount(7, 2)).toBe(1);
    expect(getAllowedDealersCount(7, 3)).toBe(2);
    expect(getAllowedDealersCount(7, 4)).toBe(2);
    expect(getAllowedDealersCount(7, 5)).toBe(3);
    expect(getAllowedDealersCount(7, 6)).toBe(4);
    expect(getAllowedDealersCount(7, 7)).toBe(4);
  });

  it('8 players: 1st-2nd=1, 3rd-4th=2, 5th-6th=3, 7th-8th=4', () => {
    expect(getAllowedDealersCount(8, 1)).toBe(1);
    expect(getAllowedDealersCount(8, 2)).toBe(1);
    expect(getAllowedDealersCount(8, 3)).toBe(2);
    expect(getAllowedDealersCount(8, 4)).toBe(2);
    expect(getAllowedDealersCount(8, 5)).toBe(3);
    expect(getAllowedDealersCount(8, 6)).toBe(3);
    expect(getAllowedDealersCount(8, 7)).toBe(4);
    expect(getAllowedDealersCount(8, 8)).toBe(4);
  });

  it('leader always gets fewest dealers (1)', () => {
    for (let n = 3; n <= 8; n++) {
      expect(getAllowedDealersCount(n, 1)).toBe(1);
    }
  });

  it('last place always gets most dealers', () => {
    expect(getAllowedDealersCount(3, 3)).toBe(3);
    expect(getAllowedDealersCount(4, 4)).toBe(4);
    expect(getAllowedDealersCount(5, 5)).toBe(4);
    expect(getAllowedDealersCount(6, 6)).toBe(4);
    expect(getAllowedDealersCount(7, 7)).toBe(4);
    expect(getAllowedDealersCount(8, 8)).toBe(4);
  });
});

// ═══════════════════════════════════════════════════════
// Расточка двигателя — non-removable parts
// ═══════════════════════════════════════════════════════

describe('Non-removable parts (Расточка двигателя, интеркулер с турбиной)', () => {
  // Как в Jam Shoot (Marketplace.tsx): расточка не снимается; интеркулер
  // не снимается, пока на машине стоят турбина/компрессор
  function isRemovable(part: { name: string; slot?: string }, installedSlots: string[] = []): boolean {
    if (part.name.toLowerCase().includes('расточк') || part.slot === 'bore') return false;
    if (part.slot === 'intercooler' && (installedSlots.includes('turbo') || installedSlots.includes('compressor'))) return false;
    return true;
  }

  it('Расточка двигателя 1 is NOT removable', () => {
    expect(isRemovable({ name: 'Расточка двигателя 1', slot: 'bore' })).toBe(false);
  });

  it('Расточка двигателя 2 is NOT removable', () => {
    expect(isRemovable({ name: 'Расточка двигателя 2', slot: 'bore' })).toBe(false);
  });

  it('Расточка 3 is NOT removable', () => {
    expect(isRemovable({ name: 'Расточка 3', slot: 'bore' })).toBe(false);
  });

  it('Расточка двигателя 4 is NOT removable', () => {
    expect(isRemovable({ name: 'Расточка двигателя 4', slot: 'bore' })).toBe(false);
  });

  it('part with slot bore but different name is NOT removable', () => {
    expect(isRemovable({ name: 'Some Engine Bore', slot: 'bore' })).toBe(false);
  });

  it('Турбина 1 IS removable', () => {
    expect(isRemovable({ name: 'Турбина 1', slot: 'turbo' })).toBe(true);
  });

  it('Интеркулер 1 IS removable without turbo/compressor', () => {
    expect(isRemovable({ name: 'Интеркулер 1', slot: 'intercooler' })).toBe(true);
  });

  it('Интеркулер НЕ снимается, пока стоит турбина', () => {
    expect(isRemovable({ name: 'Интеркулер 1', slot: 'intercooler' }, ['intercooler', 'turbo'])).toBe(false);
  });

  it('Интеркулер НЕ снимается, пока стоит компрессор', () => {
    expect(isRemovable({ name: 'Интеркулер 1', slot: 'intercooler' }, ['intercooler', 'compressor'])).toBe(false);
  });

  it('Турбина и компрессор сами снимаются свободно (потом уйдёт и интеркулер)', () => {
    expect(isRemovable({ name: 'Турбина 3', slot: 'turbo' }, ['intercooler', 'turbo'])).toBe(true);
    expect(isRemovable({ name: 'Компрессор 2', slot: 'compressor' }, ['intercooler', 'compressor'])).toBe(true);
  });

  it('Слики 1 IS removable', () => {
    expect(isRemovable({ name: 'Слики 1', slot: 'tires' })).toBe(true);
  });

  it('Распредвал IS removable', () => {
    expect(isRemovable({ name: 'Распредвал Верхний 1', slot: 'camshaft' })).toBe(true);
  });

  it('part with no slot and no расточк in name IS removable', () => {
    expect(isRemovable({ name: 'Поршни 1' })).toBe(true);
  });
});