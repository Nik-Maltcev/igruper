import { describe, it, expect } from 'vitest';
import { computeDailyActionStatus } from '../services/dailyStatus';
import { Car, Room, RoomPlayer } from '../types';
import { getStarterCars } from '../services/multiplayer';

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: 'room-1',
    code: 'TEST',
    status: 'PLAYING',
    host_id: 'p1',
    current_day: 1,
    current_year: 1960,
    phase: 'TUNING',
    day_started_at: null,
    week_started_at: null,
    created_at: new Date().toISOString(),
    max_players: 8,
    ...overrides,
  };
}

function makePlayer(overrides: Partial<RoomPlayer> = {}): RoomPlayer {
  return {
    id: 'p1',
    room_id: 'room-1',
    username: 'Roman',
    is_host: false,
    money: 15000,
    points: 0,
    garage: getStarterCars(),
    storage: [],
    shop_visits: {},
    is_ready: false,
    joined_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('computeDailyActionStatus', () => {
  it('TUNING: tells player they can still spend money or save for future when parts are affordable', () => {
    const room = makeRoom({ phase: 'TUNING', current_day: 1, current_year: 1960 });
    const player = makePlayer({ money: 2500 });
    const res = computeDailyActionStatus({ room, player });
    expect(res.allDone).toBe(false);
    expect(res.suggestedAction?.view).toBe('SHOP');
    expect(res.lines.some((l) => l.includes(`$${(2500).toLocaleString()}`))).toBe(true);
    expect(res.lines.some((l) => l.includes('оставить их на будущее'))).toBe(true);
  });

  it('TUNING: marks allDone when remaining money is below cheapest installable part and storage is empty', () => {
    const room = makeRoom({ phase: 'TUNING', current_day: 1, current_year: 1960 });
    const player = makePlayer({ money: 50, storage: [] });
    const res = computeDailyActionStatus({ room, player });
    expect(res.allDone).toBe(true);
    expect(res.lines.some((l) => l.includes('Сегодня всё сделано'))).toBe(true);
  });

  it('RACE_SETUP: reports 1 / 3 assigned cars and remaining race names', () => {
    const room = makeRoom({ phase: 'RACE_SETUP', current_day: 2, current_year: 1960 });
    const cars: Car[] = getStarterCars();
    const player = makePlayer({ garage: cars });
    const res0 = computeDailyActionStatus({ room, player, raceEntries: [] });
    expect(res0.allDone).toBe(false);
    expect(res0.lines[0]).toContain('0 / 3');

    // Assign 1 car to first qualification track
    const firstTrackMatch = res0.lines[1]?.match(/Осталось назначить:\s*([^,.]+)/);
    const firstTrackName = firstTrackMatch ? firstTrackMatch[1].trim() : 'Дрэг';
    const res1 = computeDailyActionStatus({
      room,
      player,
      raceEntries: [
        { id: 'e1', room_id: 'room-1', player_id: 'p1', race_id: firstTrackName, car_id: cars[0].id, day: 2 },
      ],
    });
    expect(res1.lines[0]).toContain('1 / 3');
  });

  it('DEALER: marks allDone when player cannot afford any car in accessible dealers', () => {
    const room = makeRoom({ phase: 'DEALER', current_day: 3, current_year: 1960 });
    const player = makePlayer({ money: 100 });
    const res = computeDailyActionStatus({ room, player, allPlayers: [player] });
    expect(res.allDone).toBe(true);
    expect(res.lines.some((l) => l.includes('Сегодня всё сделано'))).toBe(true);
  });

  it('DEALER: suggests opening dealer when player can afford cars', () => {
    const room = makeRoom({ phase: 'DEALER', current_day: 3, current_year: 1960 });
    const player = makePlayer({ money: 25000 });
    const res = computeDailyActionStatus({ room, player, allPlayers: [player] });
    expect(res.allDone).toBe(false);
    expect(res.suggestedAction?.view).toBe('DEALER');
  });
});
