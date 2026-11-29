import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from '@supabase/supabase-js';
import { AVAILABLE_CARS, FINAL_YEAR, LAST_RACE_YEAR, LAST_RACE_TRACKS, getLastRaceRewards } from '../constants';
import { isFinalRaceDay, buildFinalStandings, getScheduleDay } from '../services/multiplayer';
import { checkRequirement } from '../components/RaceCenter';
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

describe('Last Race schedule & isFinalRaceDay', () => {
  it('sets Sunday of LAST_RACE_YEAR to TUNING (no dealer) and Monday to LAST_RACE', () => {
    expect(FINAL_YEAR).toBe(2022);
    expect(LAST_RACE_YEAR).toBe(2024);

    const sun = getScheduleDay(10, LAST_RACE_YEAR);
    expect(sun.dayNum).toBe(10);
    expect(sun.activity).toBe('TUNING');
    expect(sun.raceType).toBeNull();

    const mon = getScheduleDay(11, LAST_RACE_YEAR); // cycleDay = 4
    expect(mon.dayNum).toBe(4);
    expect(mon.activity).toBe('RACE');
    expect(mon.raceType).toBe('LAST_RACE');
  });

  it('returns true for isFinalRaceDay only on Monday of LAST_RACE_YEAR', () => {
    expect(isFinalRaceDay(4, LAST_RACE_YEAR)).toBe(true);
    expect(isFinalRaceDay(11, LAST_RACE_YEAR)).toBe(true);
    // Saturday 2022 is now followed by Last Race, not the Finale itself
    expect(isFinalRaceDay(9, FINAL_YEAR)).toBe(false);
    // Sunday of Last Race is tuning, not race day
    expect(isFinalRaceDay(10, LAST_RACE_YEAR)).toBe(false);
    // Regular Mondays in earlier years are TUNING
    expect(isFinalRaceDay(4, 1960)).toBe(false);
    expect(isFinalRaceDay(0, LAST_RACE_YEAR)).toBe(false);
  });

  it('defines 14 Last Race tracks with all-1 weights and valid car-matching requirements', () => {
    expect(LAST_RACE_TRACKS).toHaveLength(14);
    for (const track of LAST_RACE_TRACKS) {
      expect(track.weights).toEqual({
        power: 1,
        torque: 1,
        topSpeed: 1,
        acceleration: 1,
        handling: 1,
        offroad: 1,
      });
      const matching = AVAILABLE_CARS.filter((c) => checkRequirement(c, track.requirement));
      expect(matching.length).toBeGreaterThan(0);
    }
  });

  it('returns correct Last Race point-only reward tables for 3..8 players', () => {
    expect(getLastRaceRewards(3).map((r) => r.points)).toEqual([10, 5, 2]);
    expect(getLastRaceRewards(4).map((r) => r.points)).toEqual([10, 6, 4, 2]);
    expect(getLastRaceRewards(5).map((r) => r.points)).toEqual([10, 7, 5, 3, 1]);
    expect(getLastRaceRewards(6).map((r) => r.points)).toEqual([10, 8, 6, 4, 2, 1]);
    expect(getLastRaceRewards(7).map((r) => r.points)).toEqual([10, 8, 6, 5, 3, 2, 1]);
    expect(getLastRaceRewards(8).map((r) => r.points)).toEqual([10, 8, 7, 5, 4, 3, 2, 1]);
    for (let n = 3; n <= 8; n++) {
      for (const r of getLastRaceRewards(n)) {
        expect(r.money).toBe(0);
        expect(r.prizes).toBe(0);
      }
    }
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
