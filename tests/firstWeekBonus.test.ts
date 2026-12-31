import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as mp from '../services/multiplayer';
import * as ach from '../services/achievements';
import { supabase } from '../services/supabase';
import { advanceRoomDay } from '../services/dayAdvancer';
import { Room, RoomPlayer, Car } from '../types';

function makeCar(id: string): Car {
  return {
    id,
    name: 'Test Car',
    image: '',
    price: 5000,
    color: '#444',
    stats: { power: 140, torque: 180, topSpeed: 190, acceleration: 9, handling: 45, offroad: 35 },
    installedParts: [],
  };
}

function makePlayer(id: string, username: string, points: number, carId: string): RoomPlayer {
  return {
    id,
    room_id: 'room-1',
    username,
    is_host: id === 'p1',
    money: 4000,
    garage: [makeCar(carId)],
    storage: [],
    points,
    is_ready: true,
    shop_visits: {},
    joined_at: new Date().toISOString(),
  };
}

function makeRoom(day: number, year: number = 1960): Room {
  return {
    id: 'room-1',
    code: 'TEST',
    status: 'PLAYING',
    host_id: 'p1',
    current_day: day,
    current_year: year,
    phase: 'RACE_SETUP',
    day_started_at: new Date().toISOString(),
    week_started_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    max_players: 8,
  };
}

describe('First-week +10000 Saturday bonus (advanceRoomDay)', () => {
  const players = [
    makePlayer('p1', 'Alice', 12, 'c1'),
    makePlayer('p2', 'Bob', 8, 'c2'),
    makePlayer('p3', 'Charlie', 3, 'c3'),
  ];

  let savedResults: any[] = [];
  let playerUpdates: { playerId: string; updates: any }[] = [];
  let systemMessages: string[] = [];

  beforeEach(() => {
    vi.restoreAllMocks();
    savedResults = [];
    playerUpdates = [];
    systemMessages = [];

    vi.spyOn(mp, 'fetchPlayers').mockResolvedValue(players.map((p) => ({ ...p })));
    vi.spyOn(mp, 'saveRaceDayResults').mockImplementation(async (roomId, day, raceId, raceName, results, weather) => {
      savedResults.push({ roomId, day, raceId, raceName, results, weather });
    });
    vi.spyOn(mp, 'updatePlayerState').mockImplementation(async (playerId, updates) => {
      playerUpdates.push({ playerId, updates });
    });
    vi.spyOn(mp, 'sendSystemMessage').mockImplementation(async (_roomId, msg) => {
      systemMessages.push(msg);
    });
    vi.spyOn(mp, 'resetShopVisits').mockResolvedValue();
    vi.spyOn(mp, 'updateRoomPhase').mockResolvedValue();
    vi.spyOn(mp, 'updateRoomState').mockResolvedValue();
    vi.spyOn(ach, 'recordLastPlaceAndCheckLatecomer').mockResolvedValue(null);
    vi.spyOn(supabase, 'from').mockReturnValue({
      update: () => ({ eq: async () => ({ error: null }) }),
    } as any);
  });

  it('awards +10000 to EVERY player after Saturday races of Week 1 (day 9 -> day 10), even to players who missed races', async () => {
    // Только p1 записался на платную гонку субботы (ДРЭГ), а p2 и p3 пропустили запись — бонус +10000 получают все трое!
    vi.spyOn(mp, 'fetchRaceEntries').mockResolvedValue([
      { id: 'e1', room_id: 'room-1', player_id: 'p1', race_id: 'ДРЭГ', car_id: 'c1', day: 9 },
    ]);

    const ok = await advanceRoomDay(makeRoom(9, 1960));
    expect(ok).toBe(true);

    // Записана карточка 'first-week-bonus' на 9-й день
    const bonusRow = savedResults.find((r) => r.raceId === 'first-week-bonus');
    expect(bonusRow).toBeDefined();
    expect(bonusRow.day).toBe(9);
    expect(bonusRow.raceName).toBe('Вознаграждение за первую игровую неделю  +10000');
    expect(bonusRow.results[0].bonus).toBe(10000);
    expect(bonusRow.results[0].players).toHaveLength(3);

    // Всем 3 игрокам записаны pending_rewards за день 9 с +10000 (у p1 сверху ещё призовые за ДРЭГ)
    const pendingUpdates = playerUpdates.filter((u) => u.updates.pending_rewards?.day === 9);
    expect(pendingUpdates).toHaveLength(3);

    const p1Pend = pendingUpdates.find((u) => u.playerId === 'p1')!.updates.pending_rewards;
    const p2Pend = pendingUpdates.find((u) => u.playerId === 'p2')!.updates.pending_rewards;
    const p3Pend = pendingUpdates.find((u) => u.playerId === 'p3')!.updates.pending_rewards;

    expect(p1Pend.money).toBeGreaterThan(10000); // призовые за 1 место в ДРЭГе + 10000
    expect(p2Pend.money).toBe(10000);
    expect(p3Pend.money).toBe(10000);
    expect(systemMessages.some((m) => m.includes('Вознаграждение за первую игровую неделю  +10000'))).toBe(true);
  });

  it('does NOT award the +10000 bonus on Qualification Saturday (day 2) or Week 2 Saturday (day 16)', async () => {
    vi.spyOn(mp, 'fetchRaceEntries').mockResolvedValue([]);

    await advanceRoomDay(makeRoom(2, 1960));
    await advanceRoomDay(makeRoom(16, 1962));

    expect(savedResults.find((r) => r.raceId === 'first-week-bonus')).toBeUndefined();
    expect(playerUpdates.filter((u) => u.updates.pending_rewards)).toHaveLength(0);
  });
});
