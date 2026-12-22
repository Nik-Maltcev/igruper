import { describe, it, expect } from 'vitest';
import { getEffectivePlayerCount, getRewards, getLastRaceRewards } from '../constants';
import { getAllowedDealersCount } from '../services/multiplayer';
import { generatePrizesForPlayer } from '../services/prizeService';

describe('Dynamic player count rules (on player exit)', () => {
  it('clamps effective player count to [3, 8]', () => {
    expect(getEffectivePlayerCount(8)).toBe(8);
    expect(getEffectivePlayerCount(7)).toBe(7);
    expect(getEffectivePlayerCount(6)).toBe(6);
    expect(getEffectivePlayerCount(3)).toBe(3);
    expect(getEffectivePlayerCount(2)).toBe(3);
    expect(getEffectivePlayerCount(1)).toBe(3);
    expect(getEffectivePlayerCount(10)).toBe(8);
  });

  it('switches reward tables from 7 to 6 players when a player leaves', () => {
    const r7 = getRewards(7);
    const r6 = getRewards(6);
    expect(r6).not.toEqual(r7);
    expect(r6.city).toHaveLength(6);
    expect(r7.city).toHaveLength(7);

    expect(getLastRaceRewards(7)).toHaveLength(7);
    expect(getLastRaceRewards(6)).toHaveLength(6);
  });

  it('keeps 3-player reward tables when dropping from 3 to 2 players', () => {
    expect(getRewards(2)).toEqual(getRewards(3));
    expect(getRewards(1)).toEqual(getRewards(3));
    expect(getLastRaceRewards(2)).toEqual(getLastRaceRewards(3));
    expect(getLastRaceRewards(1)).toEqual(getLastRaceRewards(3));
  });

  it('uses 3-player bonus prize counts when only 2 players remain', () => {
    // 1st place in 3-player bonus track gets 2 prizes, 3rd gets 0
    expect(generatePrizesForPlayer(1, 2, 1960)).toHaveLength(2);
    expect(generatePrizesForPlayer(2, 2, 1960)).toHaveLength(1);
    expect(generatePrizesForPlayer(3, 2, 1960)).toHaveLength(0);
  });

  it('recalculates dealer limits for 7 -> 6 and keeps 3-player limits for 3 -> 2', () => {
    // 3 -> 2 players: still uses 3-player dealer limits (1st -> 1, 2nd -> 2), NOT 4!
    const twoPlayers = [
      { id: 'p1', points: 50 },
      { id: 'p2', points: 20 },
    ];
    expect(getAllowedDealersCount(twoPlayers, 'p1')).toBe(1);
    expect(getAllowedDealersCount(twoPlayers, 'p2')).toBe(2);

    // 7 -> 6 players: 4th place moves from 2 dealers (7 players) to 3 dealers (6 players)
    const sevenPlayers = [
      { id: 'p1', points: 70 },
      { id: 'p2', points: 60 },
      { id: 'p3', points: 50 },
      { id: 'p4', points: 40 },
      { id: 'p5', points: 30 },
      { id: 'p6', points: 20 },
      { id: 'p7', points: 10 },
    ];
    expect(getAllowedDealersCount(sevenPlayers, 'p4')).toBe(2);
    expect(getAllowedDealersCount(sevenPlayers.slice(0, 6), 'p4')).toBe(3);
  });

  it('gives all 4 dealers to everyone when all players have 0 points (first 1960 dealer after qualification)', () => {
    const zeroPointsPlayers = [
      { id: 'p1', points: 0 },
      { id: 'p2', points: 0 },
      { id: 'p3', points: 0 },
      { id: 'p4', points: 0 },
    ];
    expect(getAllowedDealersCount(zeroPointsPlayers, 'p1')).toBe(4);
    expect(getAllowedDealersCount(zeroPointsPlayers, 'p2')).toBe(4);
    expect(getAllowedDealersCount(zeroPointsPlayers, 'p3')).toBe(4);
    expect(getAllowedDealersCount(zeroPointsPlayers, 'p4')).toBe(4);

    // Once points appear on the next stage, standard ranking rules apply
    const scoredPlayers = [
      { id: 'p1', points: 10 },
      { id: 'p2', points: 6 },
      { id: 'p3', points: 3 },
      { id: 'p4', points: 0 },
    ];
    expect(getAllowedDealersCount(scoredPlayers, 'p1')).toBe(1);
    expect(getAllowedDealersCount(scoredPlayers, 'p2')).toBe(2);
    expect(getAllowedDealersCount(scoredPlayers, 'p3')).toBe(3);
    expect(getAllowedDealersCount(scoredPlayers, 'p4')).toBe(4);
  });
});
