import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ACHIEVEMENTS } from '../services/achievements';
import { getRemainingRoomCreations, consumeRoomCreationSlot, awardTrophy, isAdminUser } from '../services/auth';
import { supabase } from '../services/supabase';
import type { Car, Part, PrizeDiscount } from '../types';

function makeCar(overrides: Partial<Car> = {}): Car {
  return {
    id: `car_${Math.random().toString(36).slice(2)}`,
    name: 'Diamant Clio',
    image: '',
    color: '#ffffff',
    price: 10000,
    stats: { power: 120, torque: 160, topSpeed: 190, acceleration: 9.5, handling: 60, offroad: 30 },
    coefficients: { power: 1, torque: 1, topSpeed: 1, acceleration: 1, handling: 1, offroad: 1 },
    tags: ['хэтчбек', 'Франция'],
    carClass: 'A',
    epoch: 90,
    year: 1995,
    installedParts: [],
    ...overrides,
  };
}

function makePart(id: string, boosts: Part['boosts'] = { power: 10 }): Part {
  return {
    id,
    name: `Part ${id}`,
    price: 1000,
    slot: 'ENGINE' as any,
    boosts,
    icon: '🔧',
    description: 'test part',
  };
}

describe('All 11 Achievements criteria (services/achievements.ts)', () => {
  const byId = (id: string) => ACHIEVEMENTS.find(a => a.id === id)!;

  it('defines exactly 11 achievements numbered 1..11', () => {
    expect(ACHIEVEMENTS).toHaveLength(11);
    expect(ACHIEVEMENTS.map(a => a.num)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('1. french_tickler: requires >= 2 Diamant AND >= 2 Traxion (works with extra cars)', () => {
    const check = byId('french_tickler').checkPlayer!;
    expect(check({
      garage: [makeCar({ name: 'Diamant 1' }), makeCar({ name: 'Diamant 2' }), makeCar({ name: 'Traxion 1' })],
      storage: [],
    })).toBe(false);
    expect(check({
      garage: [
        makeCar({ name: 'Diamant 1' }),
        makeCar({ name: 'Diamant 2' }),
        makeCar({ name: 'Traxion 1' }),
        makeCar({ name: 'Traxion 2' }),
        makeCar({ name: 'Traxion 3' }),
      ],
      storage: [],
    })).toBe(true);
  });

  it('2. oldtimer: requires >= 4 cars from 60s, 70s, 80s each', () => {
    const check = byId('oldtimer').checkPlayer!;
    const cars60 = Array.from({ length: 4 }, () => makeCar({ epoch: 60, year: 1965 }));
    const cars70 = Array.from({ length: 4 }, () => makeCar({ epoch: 70, year: 1975 }));
    const cars80 = Array.from({ length: 3 }, () => makeCar({ epoch: 80, year: 1985 }));
    expect(check({ garage: [...cars60, ...cars70, ...cars80], storage: [] })).toBe(false);
    expect(check({ garage: [...cars60, ...cars70, ...cars80, makeCar({ epoch: 80, year: 1988 })], storage: [] })).toBe(true);
  });

  it('3. burger_king: >= 2 Detroit and >= 2 Dorf', () => {
    const check = byId('burger_king').checkPlayer!;
    expect(check({
      garage: [makeCar({ name: 'Detroit A' }), makeCar({ name: 'Detroit B' }), makeCar({ name: 'Dorf A' }), makeCar({ name: 'Dorf B' })],
      storage: [],
    })).toBe(true);
  });

  it('4. pasta_gourmet: >= 2 Santagata and >= 2 Maranello', () => {
    const check = byId('pasta_gourmet').checkPlayer!;
    expect(check({
      garage: [makeCar({ name: 'Santagata A' }), makeCar({ name: 'Santagata B' }), makeCar({ name: 'Maranello A' }), makeCar({ name: 'Maranello B' })],
      storage: [],
    })).toBe(true);
  });

  it('5. burger_kafer: >= 2 Korse and >= 2 Bimmer', () => {
    const check = byId('burger_kafer').checkPlayer!;
    expect(check({
      garage: [makeCar({ name: 'Korse 911' }), makeCar({ name: 'Korse 356' }), makeCar({ name: 'Bimmer M3' }), makeCar({ name: 'Bimmer M5' })],
      storage: [],
    })).toBe(true);
  });

  it('7. to_the_brim: 3+ cars with full installedParts limit per class (S=4, R=6, E=8)', () => {
    const check = byId('to_the_brim').checkPlayer!;
    const fullS = makeCar({ carClass: 'S', installedParts: [makePart('1'), makePart('2'), makePart('3'), makePart('4')] });
    const fullR = makeCar({ carClass: 'R', installedParts: Array.from({ length: 6 }, (_, i) => makePart(`r${i}`)) });
    const almostE = makeCar({ carClass: 'E', installedParts: Array.from({ length: 7 }, (_, i) => makePart(`e${i}`)) });
    const fullE = makeCar({ carClass: 'E', installedParts: Array.from({ length: 8 }, (_, i) => makePart(`e${i}`)) });
    expect(check({ garage: [fullS, fullR, almostE], storage: [] })).toBe(false);
    expect(check({ garage: [fullS, fullR, fullE], storage: [] })).toBe(true);
  });

  it('8. collector: all 7 classes A, B, C, D, E, R, S in garage', () => {
    const check = byId('collector').checkPlayer!;
    const six = ['A', 'B', 'C', 'D', 'E', 'R'].map(carClass => makeCar({ carClass }));
    expect(check({ garage: six, storage: [] })).toBe(false);
    expect(check({ garage: [...six, makeCar({ carClass: 'S' })], storage: [] })).toBe(true);
  });

  it('9. speed_demon: 3+ cars with effective topSpeed > 300 (including tuning boosts)', () => {
    const check = byId('speed_demon').checkPlayer!;
    const fast1 = makeCar({ stats: { power: 500, torque: 500, topSpeed: 310, acceleration: 3.5, handling: 80, offroad: 10 } });
    const fast2 = makeCar({ stats: { power: 500, torque: 500, topSpeed: 300, acceleration: 3.5, handling: 80, offroad: 10 } }); // exactly 300 is NOT > 300
    const tunedFast = makeCar({
      stats: { power: 400, torque: 400, topSpeed: 290, acceleration: 4.0, handling: 75, offroad: 10 },
      installedParts: [makePart('turbo', { topSpeed: 20 })],
    });
    expect(check({ garage: [fast1, fast2, tunedFast], storage: [] })).toBe(false);
    const fast3 = makeCar({ stats: { power: 500, torque: 500, topSpeed: 301, acceleration: 3.5, handling: 80, offroad: 10 } });
    expect(check({ garage: [fast1, fast3, tunedFast], storage: [] })).toBe(true);
  });

  it('10. batya: >= 5 offroad cars (внедорожник tag)', () => {
    const check = byId('batya').checkPlayer!;
    const suvs = Array.from({ length: 4 }, () => makeCar({ tags: ['Внедорожник', 'США'] }));
    expect(check({ garage: suvs, storage: [] })).toBe(false);
    expect(check({ garage: [...suvs, makeCar({ tags: ['внедорожник'] })], storage: [] })).toBe(true);
  });

  it('11. mechanic: >= 5 parts in storage (ignores PrizeDiscounts)', () => {
    const check = byId('mechanic').checkPlayer!;
    const discount: PrizeDiscount = { id: 'd1', type: 'discount', dealerId: 'АЛЬФА', percent: 20, label: '-20%' } as any;
    const fourParts = Array.from({ length: 4 }, (_, i) => makePart(`p${i}`));
    expect(check({ garage: [], storage: [...fourParts, discount, discount] })).toBe(false);
    expect(check({ garage: [], storage: [...fourParts, makePart('p4'), discount] })).toBe(true);
  });
});

describe('Room creation limit & trophy unlock (services/auth.ts)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('allows 1 base room + 1 per trophy, decrements on consumeRoomCreationSlot idempotently', async () => {
    const baseUser: any = { id: 'u1', email: 'a@b.c', user_metadata: {} };
    expect(getRemainingRoomCreations(baseUser)).toBe(1);

    const afterCreate: any = {
      ...baseUser,
      user_metadata: { rooms_created: 1, created_room_ids: ['r1'] },
    };
    vi.spyOn(supabase.auth, 'updateUser').mockResolvedValueOnce({ data: { user: afterCreate }, error: null } as any);
    const res1 = await consumeRoomCreationSlot(baseUser, 'r1');
    expect(res1.remaining).toBe(0);

    // Idempotent for same roomId
    const resDup = await consumeRoomCreationSlot(res1.user, 'r1');
    expect(resDup.remaining).toBe(0);

    // Winning championship awards 1 trophy -> unlocks +1 room creation slot
    const afterTrophy: any = {
      ...afterCreate,
      user_metadata: { ...afterCreate.user_metadata, trophies: 1, trophy_room_ids: ['r1'] },
    };
    vi.spyOn(supabase.auth, 'updateUser').mockResolvedValueOnce({ data: { user: afterTrophy }, error: null } as any);
    const tr = await awardTrophy(res1.user, 'r1');
    expect(tr.awarded).toBe(true);
    expect(getRemainingRoomCreations(tr.user)).toBe(1);
  });

  it('grants 10 base room creation slots to admin emails (case-insensitive) and 1 to regular users', () => {
    const admin1: any = { id: 'a1', email: 'Lexeialexei@yandex.ru', user_metadata: {} };
    const admin2: any = { id: 'a2', email: 'nikmaltcev98@gmail.com', user_metadata: { rooms_created: 3 } };
    const regular: any = { id: 'r1', email: 'player@example.com', user_metadata: {} };

    expect(isAdminUser(admin1)).toBe(true);
    expect(isAdminUser(admin2)).toBe(true);
    expect(isAdminUser(regular)).toBe(false);

    expect(getRemainingRoomCreations(admin1)).toBe(10);
    expect(getRemainingRoomCreations(admin2)).toBe(7);
    expect(getRemainingRoomCreations(regular)).toBe(1);
  });
});
