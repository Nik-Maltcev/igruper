import { supabase } from './supabase';
import { Car, Part, PrizeDiscount, Room, RoomPhase, TournamentEntry } from '../types';
import {
  fetchPlayers,
  fetchRaceEntries,
  updateRoomPhase,
  updateRoomState,
  sendSystemMessage,
  getScheduleDay,
  resetShopVisits,
  updatePlayerState,
  saveRaceDayResults,
  POWER_CATEGORIES,
  isFinalRaceDay,
  buildFinalStandings,
} from './multiplayer';
import { simulateRace, getEffectiveStats } from './gameEngine';
import {
  RACES_DATA,
  TOURNAMENTS_DATA,
  getRewards,
  FINAL_YEAR,
  LAST_RACE_YEAR,
  LAST_RACE_TRACKS,
  getLastRaceRewards,
} from '../constants';
import { generatePrizesForRace } from './prizeService';
import { recordLastPlaceAndCheckLatecomer } from './achievements';

const FIRST_WEEK_SATURDAY_DAY = 9;
const FIRST_WEEK_BONUS_AMOUNT = 10000;

// Единая защита от одновременного запуска в одной вкладке (ручной клик + таймер 22:00)
const inFlightRooms = new Set<string>();

// Вспомогательная функция: начисляет невостребованные pending_rewards (если игрок так и не досмотрел прошлый гоночный день)
async function flushPendingRewards(roomId: string, maxDayExclusive?: number): Promise<void> {
  const leftoverPlayers = await fetchPlayers(roomId);
  for (const p of leftoverPlayers) {
    const pend = p.pending_rewards;
    if (!pend) continue;
    if (maxDayExclusive !== undefined && pend.day >= maxDayExclusive) continue;
    const updates: {
      money: number;
      points: number;
      pending_rewards: null;
      storage?: (Part | PrizeDiscount)[];
    } = {
      money: p.money + (pend.money || 0),
      points: p.points + (pend.points || 0),
      pending_rewards: null,
    };
    if (pend.prizes?.length) {
      updates.storage = [...(p.storage || []), ...pend.prizes];
    }
    await updatePlayerState(p.id, updates);

    const prizeNames = (pend.prizes || []).map((z: any) => z.name).filter(Boolean);
    const extras = [...(pend.notes || []), ...prizeNames.map((n: string) => `🎁 ${n}`)];
    await sendSystemMessage(
      roomId,
      `💰 ${p.username}: награды за день ${pend.day} начислены автоматически: +$${(pend.money || 0).toLocaleString()} +${pend.points || 0} очк.${extras.length ? ' · ' + extras.join(' · ') : ''}`,
    );
  }
}

export async function advanceRoomDay(room: Room): Promise<boolean> {
  if (!room || inFlightRooms.has(room.id)) return false;
  inFlightRooms.add(room.id);
  try {
    // --- Если сейчас фаза RACE_SETUP — запускаем гонки, сохраняем результаты/призы И сразу переходим на следующий день ---
    if (room.phase === 'RACE_SETUP') {
      // Сначала начисляем зависшие награды с более ранних дней (если кто-то пропустил прошлый гоночный день)
      await flushPendingRewards(room.id, room.current_day);

      const activePlayers = await fetchPlayers(room.id);
      const entries = await fetchRaceEntries(room.id, room.current_day);

      const moneyAccum: Record<string, number> = {};
      const pointsAccum: Record<string, number> = {};
      const prizesAccum: Record<string, any[]> = {};
      const notesAccum: Record<string, string[]> = {};

      if (entries.length > 0) {
        const byRace: Record<string, typeof entries> = {};
        for (const e of entries) {
          if (!byRace[e.race_id]) byRace[e.race_id] = [];
          byRace[e.race_id].push(e);
        }

        const schedule = getScheduleDay(room.current_day, room.current_year);
        let raceOrder: string[] = [];
        if (schedule.raceType === 'LAST_RACE') {
          raceOrder = LAST_RACE_TRACKS.map((r) => r.name);
        } else if (schedule.raceType === 'QUALIFICATION') {
          const qualData = RACES_DATA.specials?.find((s: any) => s.name === 'квалификация');
          if (qualData) raceOrder = qualData.races.map((r: any) => r.name);
        } else {
          const epochData = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
          const roundNum = schedule.raceType === 'CITY' ? 1 : schedule.raceType === 'NATIONAL' ? 2 : 3;
          const roundData = epochData?.rounds.find((r: any) => r.round === roundNum);
          if (roundData) raceOrder = roundData.races.map((r: any) => r.name);
        }

        const sortedRaceEntries = Object.entries(byRace).sort(([a], [b]) => {
          const ia = raceOrder.indexOf(a);
          const ib = raceOrder.indexOf(b);
          return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });

        for (const [raceId, raceEntries] of sortedRaceEntries) {
          if (raceId.startsWith('main-cat-')) continue;
          const raceCars: Car[] = [];
          const playerMap: Record<string, string> = {};
          for (const entry of raceEntries) {
            const player = activePlayers.find(p => p.id === entry.player_id);
            if (!player) continue;
            const car = player.garage.find((c: Car) => c.id === entry.car_id);
            if (!car) continue;
            raceCars.push(car);
            playerMap[car.id] = entry.player_id;
          }
          if (raceCars.length === 0) continue;

          let raceWeatherStr: 'SUNNY' | 'RAIN' | 'STORM' = 'SUNNY';
          if (room.race_weather?.isRaining) {
            if (schedule.raceType === 'LAST_RACE') {
              const raceIdx = LAST_RACE_TRACKS.findIndex((r) => r.name === raceId);
              if (raceIdx === room.race_weather.rainyTrackIdx) raceWeatherStr = 'RAIN';
            } else if (schedule.raceType === 'QUALIFICATION') {
              const qualData = RACES_DATA.specials?.find((s: any) => s.name === 'квалификация');
              if (qualData) {
                const raceIdx = qualData.races.findIndex((r: any) => r.name === raceId);
                if (raceIdx === room.race_weather.rainyTrackIdx) raceWeatherStr = 'RAIN';
              }
            } else {
              const epochData = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
              const roundNum = schedule.raceType === 'CITY' ? 1 : schedule.raceType === 'NATIONAL' ? 2 : 3;
              const roundData = epochData?.rounds.find((r: any) => r.round === roundNum);
              if (roundData) {
                const raceIdx = roundData.races.findIndex((r: any) => r.name === raceId);
                if (raceIdx === room.race_weather.rainyTrackIdx) {
                  raceWeatherStr = 'RAIN';
                }
              }
            }
          }

          let raceWeights = { power: 2, torque: 2, topSpeed: 3, acceleration: 2, handling: 1, offroad: 0 };
          if (schedule.raceType === 'LAST_RACE') {
            const trackDef = LAST_RACE_TRACKS.find((r) => r.name === raceId);
            if (trackDef) raceWeights = trackDef.weights;
          } else if (schedule.raceType === 'QUALIFICATION') {
            const qualData = RACES_DATA.specials?.find((s: any) => s.name === 'квалификация');
            if (qualData) {
              const trackDef = qualData.races.find((r: any) => r.name === raceId);
              if (trackDef) raceWeights = trackDef.weights;
            }
          } else {
            const epochData = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
            const roundNum = schedule.raceType === 'CITY' ? 1 : schedule.raceType === 'NATIONAL' ? 2 : 3;
            const roundData = epochData?.rounds.find((r: any) => r.round === roundNum);
            if (roundData) {
              const trackDef = roundData.races.find((r: any) => r.name === raceId);
              if (trackDef) raceWeights = trackDef.weights;
            }
          }

          const rewards = getRewards(activePlayers.length);
          let rewardTable = rewards.city;
          let worldRaceIndex = -1;
          if (schedule.raceType === 'LAST_RACE') rewardTable = getLastRaceRewards(activePlayers.length);
          else if (schedule.raceType === 'QUALIFICATION') rewardTable = rewards.qualification || rewards.city;
          else if (schedule.raceType === 'CITY') rewardTable = rewards.city;
          else if (schedule.raceType === 'NATIONAL') rewardTable = rewards.national;
          else if (schedule.raceType === 'WORLD') {
            const epochData2 = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
            const roundData2 = epochData2?.rounds.find((r: any) => r.round === 3);
            if (roundData2) {
              worldRaceIndex = roundData2.races.findIndex((r: any) => r.name === raceId);
            }
            if (worldRaceIndex === 0) rewardTable = rewards.worldSaturday || rewards.worldMain;
            else if (worldRaceIndex === 1) rewardTable = (rewards as any).worldBonus || rewards.worldMain;
            else rewardTable = rewards.worldMain;
          }

          const results = simulateRace(raceCars, {
            id: raceId, name: raceId,
            image: '', description: '',
            weights: raceWeights,
            weatherModifier: 0.3,
          }, raceWeatherStr, false, rewardTable);

          const resultsWithPlayers = results.map(r => {
            const pid = playerMap[r.carId];
            const pl = pid ? activePlayers.find(p => p.id === pid) : null;
            const car = pl?.garage?.find(c => c.id === r.carId);
            const stats = car ? getEffectiveStats(car) : null;
            return { ...r, playerName: pl?.username || '', playerPoints: pl?.points || 0, carStats: stats };
          });

          if (worldRaceIndex === 1) {
            const prizeMap = generatePrizesForRace(results.filter(r => !r.didNotStart), activePlayers.length, room.current_year);
            for (const [carId, prizes] of prizeMap) {
              const pid = playerMap[carId];
              if (!pid) continue;
              for (const prize of prizes) {
                if ((prize as any).type === 'money') {
                  if (!moneyAccum[pid]) moneyAccum[pid] = 0;
                  moneyAccum[pid] += (prize as any).amount;
                }
                if (!prizesAccum[pid]) prizesAccum[pid] = [];
                prizesAccum[pid].push(prize);
              }
            }
          }

          if (worldRaceIndex === 1) {
            const resultsWithPrizes = resultsWithPlayers.map(r => {
              const pid = playerMap[r.carId];
              const pp = pid ? (prizesAccum[pid] || []) : [];
              return { ...r, prizes: pp.map(p => ({ name: p.name || '', icon: p.icon || '', type: 'type' in p ? p.type : undefined })) };
            });
            await saveRaceDayResults(room.id, room.current_day, raceId, raceId, resultsWithPrizes, raceWeatherStr);
          } else {
            await saveRaceDayResults(room.id, room.current_day, raceId, raceId, resultsWithPlayers, raceWeatherStr);
          }

          for (const result of results) {
            const pid = playerMap[result.carId];
            if (!pid) continue;
            if (!moneyAccum[pid]) moneyAccum[pid] = 0;
            if (!pointsAccum[pid]) pointsAccum[pid] = 0;
            moneyAccum[pid] += result.earnings;
            pointsAccum[pid] += result.points;
          }
        }

        // === MAIN RACE PER-CATEGORY SIMULATION ===
        const allCatEntries = entries.filter(e => e.race_id.startsWith('main-cat-'));
        if (allCatEntries.length > 0 && schedule.raceType === 'WORLD') {
          const catGroups: Record<string, typeof allCatEntries> = {};
          for (const e of allCatEntries) {
            if (!catGroups[e.race_id]) catGroups[e.race_id] = [];
            catGroups[e.race_id].push(e);
          }
          const rewards = getRewards(activePlayers.length);
          const mainRewardTable = rewards.worldMain;
          const epochData = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
          const roundData = epochData?.rounds.find((r: any) => r.round === 3);
          const mainTrackWeights = roundData?.races?.[2]?.weights || { power: 2, torque: 2, topSpeed: 3, acceleration: 2, handling: 1, offroad: 0 };

          for (let ci = 0; ci < 7; ci++) {
            const catRaceId = `main-cat-${ci}`;
            const catLabel = POWER_CATEGORIES[ci]?.label || `Cat ${ci}`;
            const catEntries = catGroups[catRaceId] || [];

            if (catEntries.length === 0) {
              await saveRaceDayResults(room.id, room.current_day, catRaceId, `Главная гонка: ${catLabel}`, [], (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'));
              continue;
            }

            const catCars: Car[] = [];
            const catPlayerMap: Record<string, string> = {};
            for (const entry of catEntries) {
              const player = activePlayers.find(p => p.id === entry.player_id);
              if (!player) continue;
              const car = player.garage.find(c => c.id === entry.car_id);
              if (!car) continue;
              catCars.push(car);
              catPlayerMap[car.id] = entry.player_id;
            }

            if (catCars.length === 0) {
              await saveRaceDayResults(room.id, room.current_day, catRaceId, `Главная гонка: ${catLabel}`, [], (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'));
              continue;
            }

            const mainRaceName = roundData?.races?.[2]?.name || 'main-cat';
            const catResults = simulateRace(catCars, {
              id: catRaceId, name: mainRaceName,
              image: '', description: '',
              weights: mainTrackWeights,
              weatherModifier: 0.3,
            }, (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'), false, mainRewardTable);

            const catResultsWithPlayers = catResults.map(r => {
              const pid = catPlayerMap[r.carId];
              const pl = pid ? activePlayers.find(p => p.id === pid) : null;
              const car = pl?.garage?.find(c => c.id === r.carId);
              const stats = car ? getEffectiveStats(car) : null;
              return { ...r, playerName: pl?.username || '', playerPoints: pl?.points || 0, carStats: stats };
            });
            await saveRaceDayResults(room.id, room.current_day, catRaceId, `Главная гонка: ${catLabel}`, catResultsWithPlayers, (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'));

            for (const result of catResults) {
              const pid = catPlayerMap[result.carId];
              if (!pid) continue;
              if (!moneyAccum[pid]) moneyAccum[pid] = 0;
              if (!pointsAccum[pid]) pointsAccum[pid] = 0;
              moneyAccum[pid] += result.earnings;
              pointsAccum[pid] += result.points;
            }
          }
        }
      } else {
        await sendSystemMessage(room.id, '⚠ Никто не записался на гонки в этот день.');
      }

      // === ТУРНИРЫ ===
      if (room.tournament_state && room.tournament_state.entries.length > 0) {
        const tournSchedule = getScheduleDay(room.current_day);
        let sectionIdx = -1;
        if (tournSchedule.dayNum === 5) sectionIdx = 0;
        else if (tournSchedule.dayNum === 7) sectionIdx = 1;
        else if (tournSchedule.dayNum === 9) sectionIdx = 2;

        if (sectionIdx !== -1) {
          const tournamentData = TOURNAMENTS_DATA.find(t => t.name === room.tournament_state!.tournamentName);
          if (tournamentData && sectionIdx < tournamentData.sections.length) {
            const section = tournamentData.sections[sectionIdx];
            const tournPlayers = await fetchPlayers(room.id);
            const tCars: Car[] = [];
            for (const entry of room.tournament_state.entries) {
              const player = tournPlayers.find(p => p.id === entry.playerId);
              if (player) {
                const car = player.garage.find(c => c.id === entry.carId);
                if (car) tCars.push(car);
              }
            }

            if (tCars.length > 0) {
              const tResults = simulateRace(tCars, {
                id: `tourn-${sectionIdx}`, name: section.name,
                image: '', description: '', weights: section.weights, weatherModifier: section.weatherModifier
              }, 'SUNNY', false, []);

              const newEntries = room.tournament_state.entries.map(entry => {
                const res = tResults.find(r => r.carId === entry.carId);
                if (res) {
                  const newTimes = [...entry.sectionTimes];
                  newTimes[sectionIdx] = res.time;
                  const newTotal = newTimes.reduce((acc, val) => acc + val, 0);
                  return { ...entry, sectionTimes: newTimes, totalTime: newTotal };
                }
                return entry;
              });

              const updatedTournamentState = {
                ...room.tournament_state,
                entries: newEntries,
                completedSections: sectionIdx + 1,
              };
              await updateRoomState(room.id, { tournament_state: updatedTournamentState });

              const sectName = sectionIdx === 0 ? 'ПЕРВЫЙ УЧАСТОК' : sectionIdx === 1 ? 'ВТОРОЙ УЧАСТОК' : 'ФИНАЛЬНЫЙ УЧАСТОК';
              await sendSystemMessage(room.id, `🏆 Турнир [${room.tournament_state.tournamentName}]: Завершён ${sectName}! Время суммируется, награждение — в субботу по итогам всех трёх участков.`);

              const tournResultsWithPlayers = tResults.map(r => {
                const entry = room.tournament_state!.entries.find(e => e.carId === r.carId);
                const p = entry ? tournPlayers.find(pl => pl.id === entry.playerId) : null;
                const car = p?.garage?.find(c => c.id === r.carId);
                const updEntry = newEntries.find(e => e.carId === r.carId);
                return { ...r, playerName: p?.username || '', carStats: car ? getEffectiveStats(car) : null, totalTime: updEntry?.totalTime || 0 };
              });
              await saveRaceDayResults(room.id, room.current_day, `tournament-section-${sectionIdx}`, `🏆 ${room.tournament_state.tournamentName}: ${sectName}`, tournResultsWithPlayers, 'SUNNY');

              if (sectionIdx === 2) {
                const sortedEntries = [...newEntries].sort((a, b) => a.totalTime - b.totalTime);
                const rewards = getRewards(tournPlayers.length).tournament;
                const rewardFor = (place: number) => rewards?.find(r => r.place === place) || { money: 0, points: 0, prizes: 0 };

                const finalResults: { entry: TournamentEntry; place: number; money: number; points: number }[] = [];
                let idx = 0;
                while (idx < sortedEntries.length) {
                  let end = idx;
                  while (end + 1 < sortedEntries.length && sortedEntries[end + 1].totalTime === sortedEntries[idx].totalTime) end++;
                  const startPlace = idx + 1;
                  const size = end - idx + 1;
                  let moneySum = 0;
                  for (let p = startPlace; p < startPlace + size; p++) moneySum += rewardFor(p).money;
                  const groupMoney = Math.round(moneySum / size);
                  const groupPoints = rewardFor(startPlace).points;
                  for (let k = idx; k <= end; k++) {
                    finalResults.push({ entry: sortedEntries[k], place: startPlace, money: groupMoney, points: groupPoints });
                  }
                  idx = end + 1;
                }

                for (const fr of finalResults) {
                  if (fr.money > 0 || fr.points > 0) {
                    const pid = fr.entry.playerId;
                    if (!moneyAccum[pid]) moneyAccum[pid] = 0;
                    if (!pointsAccum[pid]) pointsAccum[pid] = 0;
                    if (!notesAccum[pid]) notesAccum[pid] = [];
                    moneyAccum[pid] += fr.money;
                    pointsAccum[pid] += fr.points;
                    const shared = finalResults.filter(x => x.place === fr.place).length > 1 ? ' (делённое место)' : '';
                    notesAccum[pid].push(`🏆 [${room.tournament_state.tournamentName}] ${fr.place} место по сумме трёх участков${shared}`);
                  }
                }

                for (const player of tournPlayers) {
                  let changed = false;
                  const newGarage = player.garage.map(c => {
                    if (c.lockedForTournament) {
                      changed = true;
                      return { ...c, lockedForTournament: false };
                    }
                    return c;
                  });
                  if (changed) {
                    await updatePlayerState(player.id, { garage: newGarage });
                  }
                }

                const tournFinalResults = finalResults.map(fr => {
                  const p = tournPlayers.find(pl => pl.id === fr.entry.playerId);
                  const car = p?.garage?.find(c => c.id === fr.entry.carId);
                  return {
                    carId: fr.entry.carId,
                    carName: car?.name || '?',
                    playerName: p?.username || '',
                    position: fr.place,
                    time: fr.entry.totalTime,
                    earnings: fr.money,
                    points: fr.points,
                    carStats: car ? getEffectiveStats(car) : null,
                  };
                });
                await saveRaceDayResults(room.id, room.current_day, 'tournament-final', `🏆 ИТОГИ: ${room.tournament_state.tournamentName}`, tournFinalResults, 'SUNNY');
              }
            }
          }
        }
      }

      const pendPlayers = await fetchPlayers(room.id);

      // Единоразовый бонус ВСЕМ игрокам комнаты строго после подсчёта субботних гонок первой игровой недели (день 9 -> перед автосалоном дня 10)
      if (room.current_day === FIRST_WEEK_SATURDAY_DAY && pendPlayers.length > 0) {
        for (const p of pendPlayers) {
          moneyAccum[p.id] = (moneyAccum[p.id] || 0) + FIRST_WEEK_BONUS_AMOUNT;
          if (!notesAccum[p.id]) notesAccum[p.id] = [];
          notesAccum[p.id].push(`🎁 Вознаграждение за первую игровую неделю  +${FIRST_WEEK_BONUS_AMOUNT}`);
        }
        await saveRaceDayResults(
          room.id,
          room.current_day,
          'first-week-bonus',
          'Вознаграждение за первую игровую неделю  +10000',
          [
            {
              bonus: FIRST_WEEK_BONUS_AMOUNT,
              title: 'Вознаграждение за первую игровую неделю  +10000',
              players: pendPlayers.map((p) => ({
                id: p.id,
                username: p.username,
                raceEarnings: (moneyAccum[p.id] || 0) - FIRST_WEEK_BONUS_AMOUNT,
              })),
            } as any,
          ],
          'SUNNY',
        );
        await sendSystemMessage(
          room.id,
          `🎁 Вознаграждение за первую игровую неделю  +${FIRST_WEEK_BONUS_AMOUNT} начислено всем игрокам!`,
        );
      }

      for (const p of pendPlayers) {
        const money = moneyAccum[p.id] || 0;
        const points = pointsAccum[p.id] || 0;
        const prizes = (prizesAccum[p.id] || []).filter((z: any) => z?.type !== 'money');
        const notes = notesAccum[p.id] || [];
        if (money === 0 && points === 0 && prizes.length === 0) continue;
        await updatePlayerState(p.id, { pending_rewards: { day: room.current_day, money, points, prizes, notes } });
      }

      if (isFinalRaceDay(room.current_day, room.current_year)) {
        const standings = buildFinalStandings(pendPlayers, pointsAccum, moneyAccum);
        await saveRaceDayResults(room.id, room.current_day, 'game-finale', '🏆 ФИНАЛ ЧЕМПИОНАТА', standings, 'SUNNY');
        await updateRoomPhase(room.id, 'RESULTS');
        await sendSystemMessage(room.id, `🏆 ФИНАЛ! Чемпионат завершён! Смотрите результаты последних гонок и церемонию награждения!`);
        return true;
      }

      await sendSystemMessage(room.id, `🏁 Гоночный день завершен. Смотрите результаты!`);
      // Очищаем погоду прошедшего гоночного дня и сразу переходим к следующему дню (например, Вторник -> Среда),
      // чтобы игра не зависала на гоночном дне до следующего 22:00.
      // Награды дня остаются в pending_rewards и начислятся при просмотре «РЕЗУЛЬТАТЫ ГОНОК»
      // (или автоматически при следующем переходе дня).
      await supabase.from('rooms').update({ race_weather: null }).eq('id', room.id);
    }

    // Если фаза RESULTS (старые комнаты или финал) — переходим к следующему дню
    if (room.phase === 'RESULTS') {
      if (isFinalRaceDay(room.current_day, room.current_year)) {
        return false;
      }
      await supabase.from('rooms').update({ race_weather: null }).eq('id', room.id);
      await flushPendingRewards(room.id);
    }

    // На обычных (негоночных) днях при переходе к следующему дню начисляем невостребованные награды прошлых гонок
    if (room.phase !== 'RACE_SETUP' && room.phase !== 'RESULTS') {
      await flushPendingRewards(room.id, room.current_day);
    }

    const nextDay = room.current_day + 1;
    const rawSchedule = getScheduleDay(nextDay);
    const enteringLastRace =
      room.current_year >= FINAL_YEAR &&
      room.current_year < LAST_RACE_YEAR &&
      nextDay > 3 &&
      rawSchedule.dayNum === 10;
    const effectiveNextYear = enteringLastRace ? LAST_RACE_YEAR : room.current_year;
    const schedule = getScheduleDay(nextDay, effectiveNextYear);
    let nextPhase: RoomPhase = 'TUNING';
    let nextYear = effectiveNextYear;
    let newLeaderId = room.leader_id || null;
    let newLeaderStreak = room.leader_streak || 0;

    let nextWeather = null;
    if (schedule.activity === 'RACE') {
      nextPhase = 'RACE_SETUP';
      const isRaining = Math.random() < 0.25;
      const trackCount = schedule.raceType === 'LAST_RACE' ? LAST_RACE_TRACKS.length : 3;
      nextWeather = {
        isRaining,
        rainyTrackIdx: isRaining ? Math.floor(Math.random() * trackCount) : null
      };
    } else if (enteringLastRace) {
      nextPhase = 'TUNING';
      await updateRoomState(room.id, { tournament_state: null });
      await sendSystemMessage(room.id, `🔥 ПОСЛЕДНИЙ ЗАЕЗД! Сезон ${FINAL_YEAR} завершён. В воскресенье — день закупок и открыто Расписание, в понедельник пройдут финальные гонки!`);
    } else if (schedule.activity === 'DEALER') {
      nextPhase = 'DEALER';
      if (nextDay > 3 && schedule.dayNum === 10) {
        nextYear += 2;

        const catchupPlayers = await fetchPlayers(room.id);
        const effPts = (p: any) => (p.points || 0) + (p.pending_rewards?.points || 0);
        const sortedPlayers = [...catchupPlayers].sort((a, b) => effPts(b) - effPts(a));
        if (sortedPlayers.length > 0) {
          const leader = sortedPlayers[0];
          const lastPlayer = sortedPlayers[sortedPlayers.length - 1];
          const secondToLast = sortedPlayers.length >= 2 ? sortedPlayers[sortedPlayers.length - 2] : null;

          if (room.leader_id === leader.id) {
            newLeaderStreak += 1;
          } else {
            newLeaderId = leader.id;
            newLeaderStreak = 1;
          }

          const sponsorBonus = 10000;
          const leaderTax = newLeaderStreak >= 2 && sortedPlayers.length >= 2;
          const validSecondLast = !!secondToLast && secondToLast.id !== lastPlayer.id && secondToLast.id !== leader.id;
          const leaderToLast = leaderTax ? 4000 : 0;
          const leaderToSecondLast = (leaderTax && validSecondLast) ? 2500 : 0;
          const leaderPays = leaderToLast + leaderToSecondLast;

          await updatePlayerState(lastPlayer.id, { money: lastPlayer.money + sponsorBonus + leaderToLast });
          if (leaderToSecondLast > 0 && secondToLast) {
            await updatePlayerState(secondToLast.id, { money: secondToLast.money + leaderToSecondLast });
          }
          if (leaderPays > 0) {
            await updatePlayerState(leader.id, { money: Math.max(0, leader.money - leaderPays) });
          }

          await sendSystemMessage(room.id, `🤝 Конец этапа. Поддержка отстающих:`);
          await sendSystemMessage(room.id, `💰 Отстающий игрок ${lastPlayer.username} получает от спонсоров $${sponsorBonus.toLocaleString()}`);
          if (leaderTax) {
            await sendSystemMessage(room.id, `👑 Лидирующий игрок ${leader.username} (${newLeaderStreak} этапа подряд) выделяет последнему игроку ${lastPlayer.username} $${leaderToLast.toLocaleString()}${leaderToSecondLast > 0 ? ` и предпоследнему игроку ${secondToLast?.username} $${leaderToSecondLast.toLocaleString()}` : ''}`);
          }

          await saveRaceDayResults(room.id, nextDay, 'catchup-support', '🤝 ПОДДЕРЖКА ОТСТАЮЩИХ', [{
            lastPlayer: lastPlayer.username,
            sponsorBonus,
            leaderTax,
            leader: leader.username,
            leaderStreak: newLeaderStreak,
            leaderToLast,
            leaderToSecondLast,
            secondLastPlayer: validSecondLast ? (secondToLast?.username || '') : '',
            rows: sortedPlayers.map((p: any) => ({
              username: p.username,
              points: effPts(p),
              delta: p.id === lastPlayer.id ? sponsorBonus + leaderToLast
                : (validSecondLast && secondToLast && p.id === secondToLast.id) ? leaderToSecondLast
                : (leaderTax && p.id === leader.id) ? -leaderPays
                : 0,
            })),
          }], 'SUNNY');

          await recordLastPlaceAndCheckLatecomer(room.id, lastPlayer);
        }

        const nextTourn = TOURNAMENTS_DATA.find(t => t.years.includes(nextYear));
        if (nextTourn) {
          await updateRoomState(room.id, {
            tournament_state: {
              tournamentName: nextTourn.name,
              entries: [],
              completedSections: 0
            }
          });
          await sendSystemMessage(room.id, `🏆 ВНИМАНИЕ: В этом году (${nextYear}) проходит турнир "${nextTourn.name}"! Готовьте машины!`);
        } else {
          await updateRoomState(room.id, { tournament_state: null });
        }
      }
    }

    const allPlayers = await fetchPlayers(room.id);
    for (const p of allPlayers) {
      await resetShopVisits(p.id);
    }

    await updateRoomPhase(room.id, nextPhase, {
      current_day: nextDay,
      current_year: nextYear,
      race_weather: nextWeather,
      leader_id: newLeaderId,
      leader_streak: newLeaderStreak,
    } as any);

    const label = schedule.label;
    await sendSystemMessage(room.id, `⏩ Переход к дню ${nextDay}: ${label}`);
    return true;
  } catch (err) {
    console.error('advanceRoomDay error:', err);
    await sendSystemMessage(room.id, `❌ Ошибка при переключении дня: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
    return false;
  } finally {
    inFlightRooms.delete(room.id);
  }
}
