// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getEffectiveStats, simulateRace, getRoadCategory, normalizeStat, isPointsRace } from '../services/gameEngine';
import { Car, Track, Part } from '../types';

// ─── Helpers ───

function makeCar(overrides: Partial<Car> = {}): Car {
  return {
    id: 'car-1',
    name: 'Test Car',
    image: '',
    price: 10000,
    color: '#333',
    stats: { power: 100, torque: 150, topSpeed: 200, acceleration: 8, handling: 50, offroad: 30 },
    installedParts: [],
    ...overrides,
  };
}

function makePart(overrides: Partial<Part> = {}): Part {
  return {
    id: 'part-1',
    name: 'Test Part',
    boosts: {},
    price: 500,
    icon: '🔧',
    ...overrides,
  };
}

const DRAG_TRACK: Track = {
  id: 't1', name: 'Drag', image: '', description: '',
  weights: { power: 0.3, torque: 0.15, topSpeed: 0.35, acceleration: 0.15, handling: 0.05, offroad: 0 },
  weatherModifier: 0.2,
};

const DRIFT_TRACK: Track = {
  id: 't2', name: 'Drift', image: '', description: '',
  weights: { power: 0.1, torque: 0.1, topSpeed: 0.1, acceleration: 0.15, handling: 0.5, offroad: 0.05 },
  weatherModifier: 0.8,
};

const RALLY_TRACK: Track = {
  id: 't3', name: 'Rally', image: '', description: '',
  weights: { power: 0.15, torque: 0.15, topSpeed: 0.1, acceleration: 0.1, handling: 0.15, offroad: 0.35 },
  weatherModifier: 1.0,
};

// ═══════════════════════════════════════════════════════
// normalizeStat — пример из правил (ДРЭГ, машина Б)
// ═══════════════════════════════════════════════════════

describe('normalizeStat — контрольный пример из правил', () => {
  // Машина Б: 1000 лс, 1200 Нм, 360 км/ч, 2 с, 107 упр, 32 прох
  it('предварительный результат совпадает с примером', () => {
    expect(normalizeStat('power', 1000)).toBe(1500);
    expect(normalizeStat('torque', 1200)).toBeCloseTo(2015.05, 2);
    expect(normalizeStat('topSpeed', 360)).toBe(1535);
    expect(normalizeStat('acceleration', 2)).toBe(1899);
    expect(normalizeStat('handling', 107)).toBe(786.5);
    expect(normalizeStat('offroad', 32)).toBe(144);
  });

  it('общий результат на ДРЭГе: 28877,15', () => {
    const weights = { power: 1, torque: 3, topSpeed: 4, acceleration: 8, handling: 0, offroad: 0 };
    const total =
      normalizeStat('power', 1000) * weights.power +
      normalizeStat('torque', 1200) * weights.torque +
      normalizeStat('topSpeed', 360) * weights.topSpeed +
      normalizeStat('acceleration', 2) * weights.acceleration +
      normalizeStat('handling', 107) * weights.handling +
      normalizeStat('offroad', 32) * weights.offroad;
    expect(total).toBeCloseTo(28877.15, 2);
  });

  it('границы диапазонов ЕСЛИ/IFS совпадают с правилами', () => {
    // мощность: 299 — переход во вторую ветку ЕСЛИ
    expect(normalizeStat('power', 298)).toBeCloseTo((298 - 25) * 2.16, 9);
    expect(normalizeStat('power', 299)).toBeCloseTo(299 * 1.2 + 300, 9);
    // крутящий момент: 381 — переход
    expect(normalizeStat('torque', 380)).toBeCloseTo((380 - 29) * 1.81, 9);
    expect(normalizeStat('torque', 381)).toBeCloseTo((381 - 29) * 1.55 + 200, 9);
    // скорость: 222 — переход
    expect(normalizeStat('topSpeed', 221)).toBeCloseTo((221 - 96) * 3.9, 9);
    expect(normalizeStat('topSpeed', 222)).toBeCloseTo((222 - 222) * 7.5 + 500, 9);
    // разгон: пороги IFS 5/10/20/30/46
    expect(normalizeStat('acceleration', 5)).toBeCloseTo((10 - 5) * 130 + 250, 9);
    expect(normalizeStat('acceleration', 10)).toBeCloseTo((20 - 10) * 13 + 120, 9);
    expect(normalizeStat('acceleration', 20)).toBeCloseTo((30 - 20) * 6 + 60, 9);
    expect(normalizeStat('acceleration', 30)).toBeCloseTo((46 - 30) * 3.75, 9);
    expect(normalizeStat('acceleration', 46)).toBe(0);
    // управляемость: пороги 45/82/120
    expect(normalizeStat('handling', 45)).toBeCloseTo(45 * 7.5 - 94, 9);
    expect(normalizeStat('handling', 82)).toBeCloseTo(82 * 9.5 - 230, 9);
    expect(normalizeStat('handling', 120)).toBeCloseTo(120 * 11 - 290, 9);
    // проходимость: пороги 45/82/120
    expect(normalizeStat('offroad', 45)).toBeCloseTo(45 * 6.5 - 94, 9);
    expect(normalizeStat('offroad', 82)).toBeCloseTo(82 * 8 - 200, 9);
    expect(normalizeStat('offroad', 120)).toBeCloseTo(120 * 10 - 400, 9);
  });
});

// ═══════════════════════════════════════════════════════
// getEffectiveStats
// ═══════════════════════════════════════════════════════

describe('getEffectiveStats', () => {

  it('returns base stats when no parts installed', () => {
    const car = makeCar();
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(100);
    expect(stats.torque).toBe(150);
    expect(stats.topSpeed).toBe(200);
    expect(stats.acceleration).toBe(8);
    expect(stats.handling).toBe(50);
    expect(stats.offroad).toBe(30);
  });

  it('applies absolute power boost', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { power: 20 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(120); // 100 + 20*1
  });

  it('applies absolute torque boost', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { torque: 30 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.torque).toBe(180); // 150 + 30*1
  });

  it('applies absolute topSpeed boost', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { topSpeed: 15 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.topSpeed).toBe(215); // 200 + 15*1
  });

  it('applies absolute handling boost', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { handling: 10 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.handling).toBe(60);
  });

  it('applies absolute offroad boost', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { offroad: 5 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.offroad).toBe(35);
  });

  it('applies percentage power boost (powerPct)', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { powerPct: 10 } })],
    });
    const stats = getEffectiveStats(car);
    // 100 * (1 + 10*1/100) = 100 * 1.1 = 110
    expect(stats.power).toBe(110);
  });

  it('applies percentage torque boost (torquePct)', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { torquePct: 20 } })],
    });
    const stats = getEffectiveStats(car);
    // 150 * (1 + 20*1/100) = 150 * 1.2 = 180
    expect(stats.torque).toBe(180);
  });

  it('applies topSpeedPct with special formula V = ((450-X)*P/100)*K + X', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { topSpeedPct: 10 } })],
    });
    const stats = getEffectiveStats(car);
    // X=200, P=10, K=1 → ((450-200)*10/100)*1 + 200 = 25 + 200 = 225
    expect(stats.topSpeed).toBe(225);
  });

  it('applies accelerationPct (positive = improvement = lower seconds)', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { accelerationPct: 10 } })],
    });
    const stats = getEffectiveStats(car);
    // 8 * (1 - 10*1/100) = 8 * 0.9 = 7.2
    expect(stats.acceleration).toBe(7.2);
  });

  it('applies coefficients to absolute boosts', () => {
    const car = makeCar({
      coefficients: { power: 1.5, torque: 0.8, topSpeed: 1, acceleration: 1, handling: 1, offroad: 1 },
      installedParts: [makePart({ boosts: { power: 20, torque: 30 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(130); // 100 + 20*1.5 = 130
    expect(stats.torque).toBe(174); // 150 + 30*0.8 = 174
  });

  it('applies coefficients to percentage boosts', () => {
    const car = makeCar({
      coefficients: { power: 1.5, torque: 1, topSpeed: 2, acceleration: 0.5, handling: 1, offroad: 1 },
      installedParts: [makePart({ boosts: { powerPct: 10, topSpeedPct: 10, accelerationPct: 10 } })],
    });
    const stats = getEffectiveStats(car);
    // power: 100 * (1 + 10*1.5/100) = 100 * 1.15 = 115
    expect(stats.power).toBe(115);
    // topSpeed: ((450-200)*10/100)*2 + 200 = 50 + 200 = 250
    expect(stats.topSpeed).toBe(250);
    // acceleration: 8 * (1 - 10*0.5/100) = 8 * 0.95 = 7.6
    expect(stats.acceleration).toBe(7.6);
  });

  it('stacks multiple parts sequentially', () => {
    const car = makeCar({
      installedParts: [
        makePart({ boosts: { power: 20 } }),
        makePart({ boosts: { power: 30 } }),
      ],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(150); // 100 + 20 + 30
  });

  it('stacks absolute then percentage boost correctly', () => {
    const car = makeCar({
      installedParts: [
        makePart({ boosts: { power: 50 } }),       // 100 + 50 = 150
        makePart({ boosts: { powerPct: 10 } }),     // 150 * 1.1 = 165
      ],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(165);
  });

  it('stacks percentage then absolute boost correctly', () => {
    const car = makeCar({
      installedParts: [
        makePart({ boosts: { powerPct: 10 } }),     // 100 * 1.1 = 110
        makePart({ boosts: { power: 50 } }),         // 110 + 50 = 160
      ],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(160);
  });

  it('enforces minimum values', () => {
    const car = makeCar({
      stats: { power: 5, torque: 5, topSpeed: 15, acceleration: 0.5, handling: 2, offroad: 2 },
      installedParts: [makePart({ boosts: { power: -100, torque: -100, topSpeed: -100, handling: -100, offroad: -100 } })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBeGreaterThanOrEqual(1);
    expect(stats.torque).toBeGreaterThanOrEqual(1);
    expect(stats.topSpeed).toBeGreaterThanOrEqual(10);
    expect(stats.acceleration).toBeGreaterThanOrEqual(0.01);
    expect(stats.handling).toBeGreaterThanOrEqual(0);
    expect(stats.offroad).toBeGreaterThanOrEqual(0);
  });

  it('rounds stats to integers (except acceleration to 2 decimals)', () => {
    const car = makeCar({
      installedParts: [makePart({ boosts: { power: 3, torque: 7 } })],
      coefficients: { power: 1.3, torque: 1.3, topSpeed: 1, acceleration: 1, handling: 1, offroad: 1 },
    });
    const stats = getEffectiveStats(car);
    // power: 100 + 3*1.3 = 103.9 → 104
    expect(stats.power).toBe(104);
    // torque: 150 + 7*1.3 = 159.1 → 159
    expect(stats.torque).toBe(159);
    expect(Number.isInteger(stats.power)).toBe(true);
    expect(Number.isInteger(stats.torque)).toBe(true);
    expect(Number.isInteger(stats.topSpeed)).toBe(true);
    expect(Number.isInteger(stats.handling)).toBe(true);
    expect(Number.isInteger(stats.offroad)).toBe(true);
  });

  it('handles car with no coefficients (defaults to 1)', () => {
    const car = makeCar({ coefficients: undefined });
    car.installedParts = [makePart({ boosts: { power: 10, powerPct: 10 } })];
    const stats = getEffectiveStats(car);
    // power: (100 + 10*1) = 110, then 110 * (1 + 10*1/100) = 110 * 1.1 = 121
    expect(stats.power).toBe(121);
  });

  it('handles empty installedParts array', () => {
    const car = makeCar({ installedParts: [] });
    const stats = getEffectiveStats(car);
    expect(stats).toEqual({
      power: 100, torque: 150, topSpeed: 200, acceleration: 8, handling: 50, offroad: 30,
    });
  });

  it('applies combined boosts from a single part', () => {
    const car = makeCar({
      installedParts: [makePart({
        boosts: { power: 10, torque: 20, topSpeed: 5, handling: 8, offroad: 3 },
      })],
    });
    const stats = getEffectiveStats(car);
    expect(stats.power).toBe(110);
    expect(stats.torque).toBe(170);
    expect(stats.topSpeed).toBe(205);
    expect(stats.handling).toBe(58);
    expect(stats.offroad).toBe(33);
  });
});

// ═══════════════════════════════════════════════════════
// simulateRace
// ═══════════════════════════════════════════════════════

describe('simulateRace', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // luck = 0.5*10-5 = 0
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns results sorted by time (fastest first)', () => {
    const fast = makeCar({ id: 'fast', stats: { power: 500, torque: 600, topSpeed: 300, acceleration: 3, handling: 100, offroad: 50 } });
    const slow = makeCar({ id: 'slow', stats: { power: 50, torque: 60, topSpeed: 100, acceleration: 15, handling: 20, offroad: 10 } });
    const results = simulateRace([fast, slow], DRAG_TRACK, 'SUNNY', false);
    expect(results[0].carId).toBe('fast');
    expect(results[1].carId).toBe('slow');
    expect(results[0].time).toBeLessThan(results[1].time);
  });

  it('assigns correct positions', () => {
    const cars = [
      makeCar({ id: 'a', stats: { power: 300, torque: 400, topSpeed: 250, acceleration: 5, handling: 80, offroad: 40 } }),
      makeCar({ id: 'b', stats: { power: 100, torque: 150, topSpeed: 150, acceleration: 10, handling: 40, offroad: 20 } }),
    ];
    const results = simulateRace(cars, DRAG_TRACK, 'SUNNY', false);
    expect(results[0].position).toBe(1);
    expect(results[1].position).toBe(2);
  });

  it('assigns default rewards when no rewardTable provided', () => {
    const cars = Array.from({ length: 6 }, (_, i) =>
      makeCar({ id: `car-${i}`, stats: { power: 500 - i * 80, torque: 500 - i * 80, topSpeed: 300 - i * 40, acceleration: 3 + i * 2, handling: 100 - i * 15, offroad: 50 - i * 8 } })
    );
    const results = simulateRace(cars, DRAG_TRACK, 'SUNNY', false);
    expect(results[0].earnings).toBe(5000);
    expect(results[0].points).toBe(25);
    expect(results[1].earnings).toBe(2500);
    expect(results[1].points).toBe(18);
    expect(results[2].earnings).toBe(1000);
    expect(results[2].points).toBe(15);
    expect(results[3].earnings).toBe(250);
    expect(results[3].points).toBe(10);
    expect(results[4].earnings).toBe(250);
    expect(results[4].points).toBe(10);
    expect(results[5].earnings).toBe(50);
    expect(results[5].points).toBe(0);
  });

  it('uses custom rewardTable when provided', () => {
    const car = makeCar({ id: 'solo' });
    const rewardTable = [
      { place: 1, money: 9999, points: 50, prizes: 0 },
    ];
    const results = simulateRace([car], DRAG_TRACK, 'SUNNY', false, rewardTable);
    expect(results[0].earnings).toBe(9999);
    expect(results[0].points).toBe(50);
  });

  it('applies RAIN weather penalty for slick tires (С)', () => {
    const car = makeCar({ id: 'slick', roadType: 'С' });
    const sunnyResults = simulateRace([car], RALLY_TRACK, 'SUNNY', false);
    const rainResults = simulateRace([car], RALLY_TRACK, 'RAIN', false);
    // Rain should make the car slower (higher time)
    expect(rainResults[0].time).toBeGreaterThan(sunnyResults[0].time);
  });

  it('applies STORM weather penalty (worse than RAIN)', () => {
    const car = makeCar({ id: 'slick', roadType: 'С' });
    const rainResults = simulateRace([car], RALLY_TRACK, 'RAIN', false);
    const stormResults = simulateRace([car], RALLY_TRACK, 'STORM', false);
    expect(stormResults[0].time).toBeGreaterThan(rainResults[0].time);
  });

  it('offroad tires (В) have minimal rain penalty', () => {
    const offroad = makeCar({ id: 'offroad', roadType: 'В' });
    const slick = makeCar({ id: 'slick', roadType: 'С' });
    // Both same stats, but offroad should be faster in rain
    const results = simulateRace([offroad, slick], RALLY_TRACK, 'RAIN', false);
    const offroadResult = results.find(r => r.carId === 'offroad')!;
    const slickResult = results.find(r => r.carId === 'slick')!;
    expect(offroadResult.time).toBeLessThan(slickResult.time);
  });

  it('universal tires (У) have moderate rain penalty', () => {
    const universal = makeCar({ id: 'uni', roadType: 'У' });
    const slick = makeCar({ id: 'slick', roadType: 'С' });
    const results = simulateRace([universal, slick], RALLY_TRACK, 'RAIN', false);
    const uniResult = results.find(r => r.carId === 'uni')!;
    const slickResult = results.find(r => r.carId === 'slick')!;
    expect(uniResult.time).toBeLessThan(slickResult.time);
  });

  it('installed tire part overrides car roadType', () => {
    const car = makeCar({
      id: 'override',
      roadType: 'С', // slick by default
      installedParts: [makePart({ slot: 'tires', name: 'Внедорожные шины', boosts: {} })],
    });
    // With offroad tires installed, rain penalty should be minimal (В = 5%)
    const sunnyResults = simulateRace([car], RALLY_TRACK, 'SUNNY', false);
    const rainResults = simulateRace([car], RALLY_TRACK, 'RAIN', false);
    // The penalty should be small (offroad = 5% vs slick = 40%)
    const timeDiff = rainResults[0].time - sunnyResults[0].time;
    // For slick tires the diff would be much larger
    const slickCar = makeCar({ id: 'slick-only', roadType: 'С' });
    const slickSunny = simulateRace([slickCar], RALLY_TRACK, 'SUNNY', false);
    const slickRain = simulateRace([slickCar], RALLY_TRACK, 'RAIN', false);
    const slickDiff = slickRain[0].time - slickSunny[0].time;
    expect(timeDiff).toBeLessThan(slickDiff);
  });

  it('includes bots when includeBots=true', () => {
    const car = makeCar({ id: 'player' });
    const results = simulateRace([car], DRAG_TRACK, 'SUNNY', true);
    // Should have player + 4 bots = 5
    expect(results.length).toBe(5);
  });

  it('excludes bots when includeBots=false', () => {
    const car = makeCar({ id: 'player' });
    const results = simulateRace([car], DRAG_TRACK, 'SUNNY', false);
    expect(results.length).toBe(1);
  });

  it('time is always positive', () => {
    const car = makeCar();
    const results = simulateRace([car], DRAG_TRACK, 'SUNNY', false);
    expect(results[0].time).toBeGreaterThan(0);
  });

  it('drag time lands in the realistic 6..20 range', () => {
    const car = makeCar({ stats: { power: 200, torque: 300, topSpeed: 250, acceleration: 5, handling: 70, offroad: 40 } });
    const results = simulateRace([car], DRAG_TRACK, 'SUNNY', false);
    // Средняя машина на дрэге 400 м — порядка 8-12 с
    expect(results[0].time).toBeGreaterThan(5);
    expect(results[0].time).toBeLessThan(25);
  });

  it('handles tie-breaking (same time gets same position)', () => {
    // Force identical cars
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const car1 = makeCar({ id: 'a' });
    const car2 = makeCar({ id: 'b' });
    const results = simulateRace([car1, car2], DRAG_TRACK, 'SUNNY', false);
    // With same random and same stats, times should be equal
    if (results[0].time === results[1].time) {
      expect(results[0].position).toBe(1);
      expect(results[1].position).toBe(1);
    }
  });

  it('identical cars tie even with different random draws', () => {
    // Разные значения random для двух машин — время всё равно одинаковое:
    // бросок случайности один на уникальную расчётную скорость
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.05).mockReturnValueOnce(0.95);
    const car1 = makeCar({ id: 'a' });
    const car2 = makeCar({ id: 'b' });
    const results = simulateRace([car1, car2], DRAG_TRACK, 'SUNNY', false);
    expect(results).toHaveLength(2);
    expect(results[0].time).toBe(results[1].time);
    expect(results[0].position).toBe(1);
    expect(results[1].position).toBe(1);
  });

  it('ties occupy same place, next car gets place further down (1,2,2,4)', () => {
    // Пример из правил: A=150лс, Б и В по 110лс, Г=90лс, оценивается только мощность
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const powerTrack: Track = {
      id: 'p', name: 'Power', image: '', description: '',
      weights: { power: 1, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 },
      weatherModifier: 0,
    };
    const powerCar = (id: string, power: number) =>
      makeCar({ id, name: id, stats: { power, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 } });
    const results = simulateRace(
      [powerCar('A', 150), powerCar('Б', 110), powerCar('В', 110), powerCar('Г', 90)],
      powerTrack, 'SUNNY', false,
    );
    const byId = Object.fromEntries(results.map(r => [r.carId, r]));
    expect(byId['A'].position).toBe(1);
    expect(byId['Б'].position).toBe(2);
    expect(byId['В'].position).toBe(2);
    expect(byId['Г'].position).toBe(4);
  });

  it('tied cars share averaged money and get points of the best place', () => {
    // Б и В делят места 2-3: деньги (2200 + 1000) / 2 = 1600, очки как за 2 место
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const powerTrack: Track = {
      id: 'p', name: 'Power', image: '', description: '',
      weights: { power: 1, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 },
      weatherModifier: 0,
    };
    const powerCar = (id: string, power: number) =>
      makeCar({ id, name: id, stats: { power, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 } });
    const rewardTable = [
      { place: 1, money: 3500, points: 3, prizes: 0 },
      { place: 2, money: 2200, points: 2, prizes: 0 },
      { place: 3, money: 1000, points: 1, prizes: 0 },
    ];
    const results = simulateRace(
      [powerCar('A', 150), powerCar('Б', 110), powerCar('В', 110), powerCar('Г', 90)],
      powerTrack, 'SUNNY', false, rewardTable,
    );
    const byId = Object.fromEntries(results.map(r => [r.carId, r]));
    expect(byId['A']).toMatchObject({ position: 1, earnings: 3500, points: 3 });
    expect(byId['Б']).toMatchObject({ position: 2, earnings: 1600, points: 2 });
    expect(byId['В']).toMatchObject({ position: 2, earnings: 1600, points: 2 });
    expect(byId['Г']).toMatchObject({ position: 4, earnings: 0, points: 0 });
  });

  it('three-way tie for first place splits money of places 1-3, points as for 1st', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const rewardTable = [
      { place: 1, money: 3500, points: 3, prizes: 0 },
      { place: 2, money: 2200, points: 2, prizes: 0 },
      { place: 3, money: 1000, points: 1, prizes: 0 },
    ];
    const cars = [makeCar({ id: 'a' }), makeCar({ id: 'b' }), makeCar({ id: 'c' })];
    const results = simulateRace(cars, DRAG_TRACK, 'SUNNY', false, rewardTable);
    for (const r of results) {
      expect(r.position).toBe(1);
      expect(r.earnings).toBe(Math.round((3500 + 2200 + 1000) / 3)); // 2233
      expect(r.points).toBe(3);
    }
  });

  // ─── Дождь: тип покрытия, тучка, «не едет» ───

  const SAND_TRACK: Track = {
    id: 'sand', name: 'Песок', image: '', description: '',
    weights: { power: 1, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 },
    weatherModifier: 0,
  };
  const COUNTRY_TRACK: Track = {
    id: 'c', name: 'Сельская дорога', image: '', description: '',
    weights: { power: 1, torque: 0, topSpeed: 0, acceleration: 0, handling: 0, offroad: 0 },
    weatherModifier: 0,
  };
  const powerCar = (id: string, power: number, overrides: Partial<Car> = {}) =>
    makeCar({ id, name: id, stats: { power, torque: 0, topSpeed: 0, acceleration: 0, handling: 50, offroad: 30 }, ...overrides });

  it('categorizes road type by track name (строки таблицы «Влияние осадков»)', () => {
    expect(getRoadCategory('Песок')).toBe('sand');
    expect(getRoadCategory('Болото')).toBe('sand');
    expect(getRoadCategory('Лёд дрифт 1')).toBe('snow');
    expect(getRoadCategory('Снег слалом')).toBe('snow');
    expect(getRoadCategory('Полигон')).toBe('snow');
    expect(getRoadCategory('Грунтовка 3')).toBe('dirt');
    expect(getRoadCategory('Мотокросс 2')).toBe('dirt');
    expect(getRoadCategory('Бездорожье')).toBe('dirt');
    expect(getRoadCategory('Сельская дорога 2')).toBe('country');
    expect(getRoadCategory('ДРИФТ')).toBe('asphalt');
    expect(getRoadCategory('Дрэг 400 метров')).toBe('asphalt');
    expect(getRoadCategory('Асфальт')).toBe('asphalt');
    expect(getRoadCategory('Трасса 1')).toBe('asphalt');
  });

  it('slicks do not start on heavy road in rain: last place, no rewards', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const results = simulateRace(
      [powerCar('fast', 200, { roadType: 'С' }), powerCar('slow', 50, { roadType: 'У' })],
      SAND_TRACK, 'RAIN', false,
    );
    const byId = Object.fromEntries(results.map(r => [r.carId, r]));
    expect(byId['fast'].didNotStart).toBe(true);
    expect(byId['fast'].position).toBe(2); // последнее место
    expect(byId['fast'].earnings).toBe(0);
    expect(byId['fast'].points).toBe(0);
    expect(byId['slow'].didNotStart).toBeFalsy();
    expect(byId['slow'].position).toBe(1);
  });

  it('slicks drive on asphalt and on heavy road in sunny weather', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const onAsphalt = simulateRace([powerCar('s', 100, { roadType: 'С' })], DRAG_TRACK, 'RAIN', false);
    expect(onAsphalt[0].didNotStart).toBeFalsy();
    expect(onAsphalt[0].rainAffected).toBe(true);
    const onSandSunny = simulateRace([powerCar('s', 100, { roadType: 'С' })], SAND_TRACK, 'SUNNY', false);
    expect(onSandSunny[0].didNotStart).toBeFalsy();
    expect(onSandSunny[0].rainAffected).toBeFalsy();
  });

  it('cloud appears per «Влияние осадков» table', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const race = (track: Track, roadType: string) =>
      simulateRace([powerCar('x', 100, { roadType })], track, 'RAIN', false)[0];

    // асфальт: универсальные — нет тучки, остальные — тучка
    expect(race(DRAG_TRACK, 'У').rainAffected).toBeFalsy();
    expect(race(DRAG_TRACK, 'Г').rainAffected).toBe(true);
    expect(race(DRAG_TRACK, 'В').rainAffected).toBe(true);
    // тяжёлое покрытие: внедорожные — нет тучки, остальные — тучка
    expect(race(SAND_TRACK, 'В').rainAffected).toBeFalsy();
    expect(race(SAND_TRACK, 'У').rainAffected).toBe(true);
    expect(race(SAND_TRACK, 'Г').rainAffected).toBe(true);
    // сельская дорога/лес: тучка у всех
    expect(race(COUNTRY_TRACK, 'У').rainAffected).toBe(true);
    expect(race(COUNTRY_TRACK, 'В').rainAffected).toBe(true);
    // в солнечную погоду тучек нет
    expect(simulateRace([powerCar('x', 100, { roadType: 'Г' })], SAND_TRACK, 'SUNNY', false)[0].rainAffected).toBeFalsy();
  });

  it('DNS time is detached: finishers keep places and rewards ahead of it', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const rewardTable = [
      { place: 1, money: 3500, points: 3, prizes: 0 },
      { place: 2, money: 2200, points: 2, prizes: 0 },
    ];
    const results = simulateRace(
      [powerCar('a', 100, { roadType: 'С' }), powerCar('b', 90, { roadType: 'С' }), powerCar('m', 80, { roadType: 'У' })],
      SAND_TRACK, 'RAIN', false, rewardTable,
    );
    const byId = Object.fromEntries(results.map(r => [r.carId, r]));
    expect(byId['m'].position).toBe(1);
    expect(byId['m'].earnings).toBe(3500);
    expect(byId['a'].position).toBe(2); // две «неедущие» делят последнее место
    expect(byId['b'].position).toBe(2);
    expect(byId['a'].earnings).toBe(0);
    expect(byId['b'].earnings).toBe(0);
  });

  it('rain penalties follow the table regardless of track weatherModifier', () => {
    const noWeatherTrack: Track = {
      ...DRAG_TRACK,
      weatherModifier: 0,
    };
    const car = makeCar({ id: 'test', roadType: 'С' });
    const sunny = simulateRace([car], noWeatherTrack, 'SUNNY', false);
    const rain = simulateRace([car], noWeatherTrack, 'RAIN', false);
    // Слики на асфальте в дождь теряют 30У и 1 сек разгона по таблице — штраф абсолютный
    expect(rain[0].time).toBeGreaterThan(sunny[0].time);
  });

  it('offroad tires: no rain penalty on snow per table, racing tires suffer', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const SNOW_TRACK: Track = { ...RALLY_TRACK, name: 'Снег' };
    // Внедорожные шины на снегу — «нет тучки»: время в дождь равно времени в солнце
    const offroad = makeCar({ id: 'v', roadType: 'В' });
    const sunnyV = simulateRace([offroad], SNOW_TRACK, 'SUNNY', false);
    const rainV = simulateRace([offroad], SNOW_TRACK, 'RAIN', false);
    expect(rainV[0].time).toBe(sunnyV[0].time);
    // Гоночные на снегу в дождь: −20П, −25У, +1,5с разгона — заметно медленнее
    const racing = makeCar({ id: 'g', roadType: 'Г' });
    const sunnyG = simulateRace([racing], SNOW_TRACK, 'SUNNY', false);
    const rainG = simulateRace([racing], SNOW_TRACK, 'RAIN', false);
    expect(rainG[0].time).toBeGreaterThan(sunnyG[0].time);
  });

  it('gоночные tire name is detected from installed part', () => {
    const car = makeCar({
      id: 'test',
      roadType: 'У',
      installedParts: [makePart({ slot: 'tires', name: 'Гоночные шины Pro', boosts: {} })],
    });
    // Should use Г tire type from installed part
    const sunnyResults = simulateRace([car], RALLY_TRACK, 'SUNNY', false);
    const rainResults = simulateRace([car], RALLY_TRACK, 'RAIN', false);
    // Г penalty = 25%, should be noticeable
    expect(rainResults[0].time).toBeGreaterThan(sunnyResults[0].time);
  });

  it('слик tire name is detected from installed part', () => {
    const car = makeCar({
      id: 'test',
      roadType: 'У',
      installedParts: [makePart({ slot: 'tires', name: 'Слик Extreme', boosts: {} })],
    });
    const sunnyResults = simulateRace([car], RALLY_TRACK, 'SUNNY', false);
    const rainResults = simulateRace([car], RALLY_TRACK, 'RAIN', false);
    // С penalty = 40%, should be very noticeable
    const diff = rainResults[0].time - sunnyResults[0].time;
    expect(diff).toBeGreaterThan(0);
  });

  it('rain penalty per table: racing tires on asphalt lose exactly 20 handling', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // Машина с упр. 80 в солнце едет ровно так же, как машина с упр. 100 в дождь (100 − 20У)
    const sunnyCar = makeCar({ id: 'sunny', roadType: 'Г', stats: { power: 200, torque: 200, topSpeed: 200, acceleration: 8, handling: 80, offroad: 30 } });
    const rainyCar = makeCar({ id: 'rainy', roadType: 'Г', stats: { power: 200, torque: 200, topSpeed: 200, acceleration: 8, handling: 100, offroad: 30 } });
    const sunny = simulateRace([sunnyCar], RALLY_TRACK, 'SUNNY', false);
    const rain = simulateRace([rainyCar], RALLY_TRACK, 'RAIN', false);
    expect(rain[0].time).toBe(sunny[0].time);
  });

  it('rain penalty per table: slicks on asphalt lose 30 handling and 1 sec of acceleration', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // Слики в дождь на асфальте: −30У и +1 сек разгона. Машина с упр. 70/разгоном 4.0
    // в солнце эквивалентна машине с упр. 100/разгоном 3.0 в дождь
    const sunnyCar = makeCar({ id: 'sunny', roadType: 'С', stats: { power: 200, torque: 200, topSpeed: 200, acceleration: 4.0, handling: 70, offroad: 30 } });
    const rainyCar = makeCar({ id: 'rainy', roadType: 'С', stats: { power: 200, torque: 200, topSpeed: 200, acceleration: 3.0, handling: 100, offroad: 30 } });
    const sunny = simulateRace([sunnyCar], RALLY_TRACK, 'SUNNY', false);
    const rain = simulateRace([rainyCar], RALLY_TRACK, 'RAIN', false);
    expect(rain[0].time).toBe(sunny[0].time);
  });

  it('DNS when rain penalty drops handling below zero (e.g. offroad tires with handling 8 on asphalt: 8 - 15 < 0)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const k10 = makeCar({
      id: 'k10',
      roadType: 'В',
      stats: { power: 305, torque: 481, topSpeed: 145, acceleration: 16.9, handling: 8, offroad: 140 },
    });
    const finisher = makeCar({
      id: 'ok',
      roadType: 'У',
      stats: { power: 100, torque: 120, topSpeed: 150, acceleration: 12, handling: 25, offroad: 20 },
    });
    const res = simulateRace([k10, finisher], DRAG_TRACK, 'RAIN', false, [
      { place: 1, money: 5000, points: 5, prizes: 0 },
      { place: 2, money: 2500, points: 3, prizes: 0 },
    ]);
    const k10Res = res.find(r => r.carId === 'k10')!;
    expect(k10Res.didNotStart).toBe(true);
    expect(k10Res.dnsReason).toBe('handling');
    expect(k10Res.earnings).toBe(0);
    expect(k10Res.points).toBe(0);
    expect(k10Res.position).toBe(2);
  });

  it('DNS when rain penalty drops offroad below zero (slicks on country road or racing tires on dirt)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const slickLowOffroad = makeCar({
      id: 'slick-low',
      roadType: 'С', // на Сельской дороге в дождь: -30У -10П +1.5с
      stats: { power: 250, torque: 300, topSpeed: 220, acceleration: 6, handling: 80, offroad: 5 },
    });
    const racingLowOffroad = makeCar({
      id: 'racing-low',
      roadType: 'Г', // на Грунтовке в дождь: -15П -10У
      stats: { power: 250, torque: 300, topSpeed: 220, acceleration: 6, handling: 80, offroad: 10 },
    });
    const resCountry = simulateRace([slickLowOffroad], COUNTRY_TRACK, 'RAIN', false);
    expect(resCountry[0].didNotStart).toBe(true);
    expect(resCountry[0].dnsReason).toBe('offroad');

    const DIRT_TRACK: Track = { ...RALLY_TRACK, name: 'Грунтовка 1' };
    const resDirt = simulateRace([racingLowOffroad], DIRT_TRACK, 'RAIN', false);
    expect(resDirt[0].didNotStart).toBe(true);
    expect(resDirt[0].dnsReason).toBe('offroad');
  });

  it('car still drives when rain penalty brings handling or offroad to exactly 0 (not below 0)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const exactZeroHandling = makeCar({
      id: 'exact-zero',
      roadType: 'В', // асфальт в дождь: -15У → 15 - 15 = 0
      stats: { power: 200, torque: 200, topSpeed: 200, acceleration: 8, handling: 15, offroad: 50 },
    });
    const res = simulateRace([exactZeroHandling], DRAG_TRACK, 'RAIN', false);
    expect(res[0].didNotStart).toBe(false);
    expect(res[0].dnsReason).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════
// Балльные гонки (слалом/дрифт)
// ═══════════════════════════════════════════════════════

describe('isPointsRace', () => {
  it('распознаёт слалом и дрифт в любом регистре и раскладке', () => {
    expect(isPointsRace('Слалом')).toBe(true);
    expect(isPointsRace('Дрифт 1')).toBe(true);
    expect(isPointsRace('слалом-спринт')).toBe(true);
    expect(isPointsRace('Slalom')).toBe(true);
    expect(isPointsRace('Drift')).toBe(true);
  });

  it('остальные трассы — секундные', () => {
    expect(isPointsRace('Дрэг 400 м')).toBe(false);
    expect(isPointsRace('Сельская дорога 1')).toBe(false);
    expect(isPointsRace('')).toBe(false);
  });
});

describe('simulateRace — балльные гонки (слалом/дрифт)', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('результат — баллы формулы, а не секунды', () => {
    const car = makeCar({ stats: { power: 300, torque: 400, topSpeed: 250, acceleration: 5, handling: 120, offroad: 40 } });
    const results = simulateRace([car], DRIFT_TRACK, 'SUNNY', false);
    expect(results[0].pointsBased).toBe(true);
    // Старая формула (4 км / скорость) давала бы доли секунды; баллы — сотни
    expect(results[0].time).toBeGreaterThan(100);
  });

  it('более цепкая машина набирает больше баллов и занимает место выше', () => {
    const fast = makeCar({ id: 'fast', stats: { power: 800, torque: 900, topSpeed: 350, acceleration: 2.5, handling: 200, offroad: 80 } });
    const slow = makeCar({ id: 'slow', stats: { power: 60, torque: 80, topSpeed: 120, acceleration: 20, handling: 30, offroad: 20 } });
    const results = simulateRace([fast, slow], DRIFT_TRACK, 'SUNNY', false);
    expect(results[0].carId).toBe('fast');
    // Сортировка по убыванию баллов: у победителя баллов больше
    expect(results[0].time).toBeGreaterThan(results[1].time);
    expect(results[0].position).toBe(1);
  });

  it('flag pointsBased проставлен у всех результатов заезда', () => {
    const results = simulateRace([makeCar({ id: 'a' }), makeCar({ id: 'b' })], DRIFT_TRACK, 'RAIN', false);
    for (const r of results) expect(r.pointsBased).toBe(true);
  });

  it('не едет в балльной гонке — 0 баллов и последнее место', () => {
    // Слики + дождь + снег (категория по слову «снегу») → DNS
    const snowSlalom: Track = { ...DRIFT_TRACK, name: 'Слалом на снегу' };
    const slick = makeCar({ id: 'slick', roadType: 'С' });
    const normal = makeCar({ id: 'normal', roadType: 'У' });
    const results = simulateRace([slick, normal], snowSlalom, 'RAIN', false);
    const slickRes = results.find(r => r.carId === 'slick')!;
    expect(slickRes.didNotStart).toBe(true);
    expect(slickRes.time).toBe(0);
    expect(slickRes.position).toBe(2);
    expect(slickRes.earnings).toBe(0);
    expect(slickRes.points).toBe(0);
    // Едущая машина — первая, с баллами больше нуля
    const normalRes = results.find(r => r.carId === 'normal')!;
    expect(normalRes.position).toBe(1);
    expect(normalRes.time).toBeGreaterThan(0);
  });

  it('ничья по баллам делит место, как в секундных гонках', () => {
    const car1 = makeCar({ id: 'a' });
    const car2 = makeCar({ id: 'b' });
    const results = simulateRace([car1, car2], DRIFT_TRACK, 'SUNNY', false);
    // Одинаковые машины с фиксированным рандомом дают одинаковые баллы
    expect(results[0].time).toBe(results[1].time);
    expect(results[0].position).toBe(1);
    expect(results[1].position).toBe(1);
  });
});