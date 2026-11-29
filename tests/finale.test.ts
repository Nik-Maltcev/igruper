import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { FINAL_YEAR } from '../constants';
import { isFinalRaceDay, buildFinalStandings } from '../services/multiplayer';
import { getUserTrophies, awardTrophy } from '../services/auth';
import { supabase } from '../services/supabase';
import type { RoomPlayer } from '../types';

const makePlayer = (id: string, username: string, points: number, money: number, auth_uid?: string): RoomPlayer => ({
  id,
  room_id: 'room-1',
  username,
  is_host: false,
  money,
  garage: [],
  storage: [],
  points,
  is_ready: false,
  shop_visits: {},
  joined_at: '2026-01-01T00:00:00Z',
  auth_uid,
});

describe('isFinalRaceDay', () => {
  it('returns true on Saturday (WORLD, dayNum 9) of FINAL_YEAR', () => {
    expect(FINAL_YEAR).toBe(2022);
    expect(isFinalRaceDay(9, FINAL_YEAR)).toBe(true);
    expect(isFinalRaceDay(16, FINAL_YEAR)).toBe(true); // 9 + 7
  });

  it('returns false on earlier years even on WORLD Saturday', () => {
    expect(isFinalRaceDay(9, FINAL_YEAR - 2)).toBe(false);
    expect(isFinalRaceDay(9, 1960)).toBe(false);
  });

  it('returns false on non-WORLD days of FINAL_YEAR', () => {
    expect(isFinalRaceDay(5, FINAL_YEAR)).toBe(false); // Tuesday CITY
    expect(isFinalRaceDay(7, FINAL_YEAR)).toBe(false); // Thursday NATIONAL
    expect(isFinalRaceDay(8, FINAL_YEAR)).toBe(false); // Friday TUNING
    expect(isFinalRaceDay(10, FINAL_YEAR)).toBe(false); // Sunday DEALER
    expect(isFinalRaceDay(0, FINAL_YEAR)).toBe(false);
  });
});

describe('buildFinalStandings', () => {
  it('combines base points/money with final-day accumulators and ranks correctly', () => {
    const players = [
      makePlayer('p1', 'Alice', 100, 5000, 'u1'),
      makePlayer('p2', 'Bob', 90, 8000, 'u2'),
      makePlayer('p3', 'Charlie', 110, 2000, 'u3'),
    ];
    const standings = buildFinalStandings(
      players,
      { p1: 30, p2: 15, p3: 5 },
      { p1: 1000, p2: 2000, p3: 500 },
    );

    expect(standings.map(s => ({ u: s.username, place: s.place, pts: s.points, money: s.money }))).toEqual([
      { u: 'Alice', place: 1, pts: 130, money: 6000 },
      { u: 'Charlie', place: 2, pts: 115, money: 2500 },
      { u: 'Bob', place: 3, pts: 105, money: 10000 },
    ]);
  });

  it('breaks point ties by money and shares place on exact tie', () => {
    const players = [
      makePlayer('p1', 'Alice', 100, 5000),
      makePlayer('p2', 'Bob', 100, 9000),
      makePlayer('p3', 'Charlie', 100, 5000),
      makePlayer('p4', 'Dave', 80, 1000),
    ];
    const standings = buildFinalStandings(players);

    expect(standings.map(s => ({ u: s.username, place: s.place }))).toEqual([
      { u: 'Bob', place: 1 },
      { u: 'Alice', place: 2 },
      { u: 'Charlie', place: 2 },
      { u: 'Dave', place: 4 },
    ]);
  });
});

describe('getUserTrophies & awardTrophy', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reads trophy count safely from user_metadata', () => {
    expect(getUserTrophies(null)).toBe(0);
    expect(getUserTrophies({ user_metadata: {} } as unknown as User)).toBe(0);
    expect(getUserTrophies({ user_metadata: { trophies: -2 } } as unknown as User)).toBe(0);
    expect(getUserTrophies({ user_metadata: { trophies: 3 } } as unknown as User)).toBe(3);
  });

  it('awards a trophy once per roomId and persists via supabase.auth.updateUser', async () => {
    const initialUser = {
      id: 'u1',
      user_metadata: { username: 'Champ' },
    } as unknown as User;

    const updatedUser = {
      id: 'u1',
      user_metadata: { username: 'Champ', trophies: 1, trophy_room_ids: ['room-1'] },
    } as unknown as User;

    const updateSpy = vi
      .spyOn(supabase.auth, 'updateUser')
      .mockResolvedValue({ data: { user: updatedUser }, error: null } as any);

    const first = await awardTrophy(initialUser, 'room-1');
    expect(first.awarded).toBe(true);
    expect(first.trophies).toBe(1);
    expect(updateSpy).toHaveBeenCalledWith({
      data: { trophies: 1, trophy_room_ids: ['room-1'] },
    });

    // Idempotent for same room
    const second = await awardTrophy(first.user, 'room-1');
    expect(second.awarded).toBe(false);
    expect(second.trophies).toBe(1);
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });
});
