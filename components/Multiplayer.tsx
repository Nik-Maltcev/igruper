import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { Car, Room, RoomPlayer, RoomPhase, View, TournamentEntry, Part, PrizeDiscount } from '../types';
import {
  createRoom, joinRoom, fetchPlayers, startGame,
  updateRoomPhase, updateRoomState, sendSystemMessage,
  getScheduleDay, WEEK_SCHEDULE, resetShopVisits,
  fetchRaceEntries, updatePlayerState, saveRaceDayResults,
  leaveRoom as apiLeaveRoom, POWER_CATEGORIES, shouldAutoAdvanceDay,
  isFinalRaceDay, buildFinalStandings
} from '../services/multiplayer';
import { simulateRace, getEffectiveStats } from '../services/gameEngine';
import { RACES_DATA, TOURNAMENTS_DATA, getRewards, FINAL_YEAR, LAST_RACE_YEAR, LAST_RACE_TRACKS, getLastRaceRewards } from '../constants';
import { generatePrizesForRace } from '../services/prizeService';
import { recordLastPlaceAndCheckLatecomer } from '../services/achievements';
import { signIn, signUp, getUserName, getUserTrophies, getRemainingRoomCreations, consumeRoomCreationSlot } from '../services/auth';
import type { User } from '@supabase/supabase-js';
import Chat from './Chat';

interface MultiplayerProps {
  room: Room | null;
  player: RoomPlayer | null;
  playerId: string;
  authUser: User | null;
  incomingTradeCount?: number;
  onRoomJoined: (room: Room, playerId: string) => void;
  onRoomLeft: () => void;
  onLogout: () => void;
  onAuthSuccess: (user: User) => void;
  onNavigate: (view: View) => void;
  onBack: () => void;
}

type Step = 'AUTH' | 'LOBBY_SELECT' | 'ROOM' | 'GAME';

const EPOCHS_LIST = [1960, 1962, 1964, 1966, 1968, 1970, 1972, 1974, 1976, 1978,
  1980, 1982, 1984, 1986, 1988, 1990, 1992, 1994, 1996, 1998,
  2000, 2002, 2004, 2006, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024];

const Multiplayer: React.FC<MultiplayerProps> = ({ room, player, playerId, authUser, incomingTradeCount = 0, onRoomJoined, onRoomLeft, onLogout, onAuthSuccess, onNavigate, onBack }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [step, setStep] = useState<Step>(() => {
    if (room && room.status === 'PLAYING') return 'GAME';
    if (room) return 'ROOM';
    if (authUser) return 'LOBBY_SELECT';
    return 'AUTH';
  });
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [timeLeft, setTimeLeft] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [resultsSeen, setResultsSeen] = useState<boolean>(() => {
    const seen = localStorage.getItem(`results_seen_${playerId}`);
    return seen === String(room?.current_day);
  });

  // Sync step with room status and auth
  useEffect(() => {
    if (room?.status === 'PLAYING') setStep('GAME');
    else if (room?.status === 'WAITING') setStep('ROOM');
    else if (authUser && !room) { setStep('LOBBY_SELECT'); }
    else if (!authUser) setStep('AUTH');
  }, [room?.status, authUser]);

  // Reset resultsSeen when day changes
  useEffect(() => {
    if (!room || !playerId) return;
    const seen = localStorage.getItem(`results_seen_${playerId}`);
    setResultsSeen(seen === String(room.current_day));
  }, [room?.current_day, playerId]);

  if (!isSupabaseConfigured()) {
    return (
      <div className="p-4 max-w-2xl mx-auto text-center mt-8">
        <div className="pixel-card p-6 border-[#ff4444]">
          <div className="text-2xl mb-3">⚠</div>
          <h2 className="text-[10px] text-[#ff4444] mb-3">SUPABASE НЕ НАСТРОЕН</h2>
          <p className="text-[7px] text-[#666] mb-4">НАСТРОЙТЕ SUPABASE В services/supabase.ts</p>
          <button onClick={onBack} className="retro-btn text-[#aaa] text-[8px] py-1 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #555' }}>НАЗАД</button>
        </div>
      </div>
    );
  }

  // Realtime: players list
  useEffect(() => {
    if (!room) return;
    const channel = supabase
      .channel(`mp-players:${room.id}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'room_players',
        filter: `room_id=eq.${room.id}`,
      }, () => {
        fetchPlayers(room.id).then(setPlayers);
      })
      .subscribe();
    fetchPlayers(room.id).then(setPlayers);
    return () => { supabase.removeChannel(channel); };
  }, [room?.id]);

  // Timer to 22:00
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') return;
    const interval = setInterval(() => {
      const now = new Date();
      const target = new Date();
      target.setHours(22, 0, 0, 0);
      if (now >= target) target.setDate(target.getDate() + 1);
      const diff = target.getTime() - now.getTime();
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(interval);
  }, [room?.status]);

  // Защита от повторного запуска: advanceDay долгая (симуляции + десятки запросов к БД),
  // двойной клик по кнопке или автоперевод во время ручного перевода задублировали бы
  // строки результатов и сообщения
  const advancingRef = useRef(false);
  const advanceDay = useCallback(async () => {
    if (!room || advancingRef.current) return;
    advancingRef.current = true;
    try {
    // --- Если сейчас фаза RACE_SETUP — запускаем гонки и раздаём призы ---
    if (room.phase === 'RACE_SETUP') {
      // Берём актуальный список игроков из БД: если кто-то вышел до старта гонок,
      // таблицы наград и призов считаются по текущему числу участников (минимум как для 3)
      const activePlayers = await fetchPlayers(room.id);
      const entries = await fetchRaceEntries(room.id, room.current_day);

      // Аккумуляторы для суммирования денег/очков/призов за все гонки дня
      // (и за финал турнира — см. ниже). Сразу на балансы НЕ начисляем: копим
      // в pending_rewards — игрок получит награды, когда досмотрит результаты дня,
      // а если не посмотрит — автоматически при переходе к следующему дню.
      const moneyAccum: Record<string, number> = {};
      const pointsAccum: Record<string, number> = {};
      const prizesAccum: Record<string, any[]> = {};
      const notesAccum: Record<string, string[]> = {};

      if (entries.length > 0) {
        // Группируем заявки по race_id
        const byRace: Record<string, typeof entries> = {};
        for (const e of entries) {
          if (!byRace[e.race_id]) byRace[e.race_id] = [];
          byRace[e.race_id].push(e);
        }

        // Для каждой гонки — симулируем и раздаём призы
        // Определяем порядок гонок из races_data (или LAST_RACE_TRACKS для «Последнего заезда»)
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
        // Сортируем гонки по порядку из расписания
        const sortedRaceEntries = Object.entries(byRace).sort(([a], [b]) => {
          const ia = raceOrder.indexOf(a);
          const ib = raceOrder.indexOf(b);
          return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });

        for (const [raceId, raceEntries] of sortedRaceEntries) {
          // Skip main-cat entries - they're handled separately
          if (raceId.startsWith('main-cat-')) continue;
          // Собираем машины игроков
          const raceCars: Car[] = [];
          const playerMap: Record<string, string> = {}; // carId -> playerId
          for (const entry of raceEntries) {
            const player = activePlayers.find(p => p.id === entry.player_id);
            if (!player) continue;
            const car = player.garage.find((c: Car) => c.id === entry.car_id);
            if (!car) continue;
            raceCars.push(car);
            playerMap[car.id] = entry.player_id;
          }
          if (raceCars.length === 0) continue;

          // Определяем погоду для гонки
          let raceWeatherStr: 'SUNNY' | 'RAIN' | 'STORM' = 'SUNNY';
          if (room.race_weather?.isRaining) {
            // Найдем индекс гонки в раунде, чтобы проверить идет ли тут дождь
            const schedule = getScheduleDay(room.current_day, room.current_year);
            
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
                  raceWeatherStr = 'RAIN'; // Или STORM для экстрима, пока RAIN
                }
              }
            }
          }

          // Настоящие веса трассы (берем из RACES_DATA или LAST_RACE_TRACKS)
          let raceWeights = { power: 2, torque: 2, topSpeed: 3, acceleration: 2, handling: 1, offroad: 0 };
          const schedule = getScheduleDay(room.current_day, room.current_year);

          if (schedule.raceType === 'LAST_RACE') {
            const trackDef = LAST_RACE_TRACKS.find((r) => r.name === raceId);
            if (trackDef) raceWeights = trackDef.weights;
          } else if (schedule.raceType === 'QUALIFICATION') {
            const numPlayers = Math.max(3, Math.min(8, players.length));
            // Ищем в specials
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

          // Определяем таблицу наград для этого типа гонки по актуальному числу игроков (минимум 3)
          const rewards = getRewards(activePlayers.length);
          let rewardTable = rewards.city; // дефолт
          let worldRaceIndex = -1; // -1 = not world series
          if (schedule.raceType === 'LAST_RACE') rewardTable = getLastRaceRewards(activePlayers.length);
          else if (schedule.raceType === 'QUALIFICATION') rewardTable = rewards.qualification || rewards.city;
          else if (schedule.raceType === 'CITY') rewardTable = rewards.city;
          else if (schedule.raceType === 'NATIONAL') rewardTable = rewards.national;
          else if (schedule.raceType === 'WORLD') {
            // Determine which of the 3 World Series races this is by index
            const epochData2 = RACES_DATA.epochs.find((e: any) => e.year === room.current_year);
            const roundData2 = epochData2?.rounds.find((r: any) => r.round === 3);
            if (roundData2) {
              worldRaceIndex = roundData2.races.findIndex((r: any) => r.name === raceId);
            }
            if (worldRaceIndex === 0) rewardTable = rewards.worldSaturday || rewards.worldMain;
            else if (worldRaceIndex === 1) rewardTable = (rewards as any).worldBonus || rewards.worldMain;
            else rewardTable = rewards.worldMain;
          }

          // Симулируем
          const results = simulateRace(raceCars, {
            id: raceId, name: raceId,
            image: '', description: '',
            weights: raceWeights,
            weatherModifier: 0.3, // Влияние погоды
          }, raceWeatherStr, false, rewardTable);

          // Сохраняем результаты в БД для экрана результатов (добавляем имя игрока)
          const resultsWithPlayers = results.map(r => {
            const pid = playerMap[r.carId];
            const pl = pid ? activePlayers.find(p => p.id === pid) : null;
            const car = pl?.garage?.find(c => c.id === r.carId);
            const stats = car ? getEffectiveStats(car) : null;
            return { ...r, playerName: pl?.username || '', playerPoints: pl?.points || 0, carStats: stats };
          });
          // Генерируем призы из Bonus Track (World Series Race 2) — только финишировавшим.
          // В чат НЕ сообщаем: призы войдут в pending_rewards и будут видны на экране результатов.
          // Денежный приз начисляется на баланс (moneyAccum), детали/скидки — на склад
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
                prizesAccum[pid].push(prize); // показ на экране результатов
              }
            }
          }

          // Add prizes to Bonus Track results for display
          if (worldRaceIndex === 1) {
            const resultsWithPrizes = resultsWithPlayers.map(r => {
              const pid = playerMap[r.carId];
              const pp = pid ? (prizesAccum[pid] || []) : [];
              return { ...r, prizes: pp.map(p => ({ name: (p).name || '', icon: (p).icon || '', type: 'type' in p ? (p).type : undefined })) };
            });
            await saveRaceDayResults(room.id, room.current_day, raceId, raceId, resultsWithPrizes, raceWeatherStr);
          } else {
            await saveRaceDayResults(room.id, room.current_day, raceId, raceId, resultsWithPlayers, raceWeatherStr);
          }

          // Аккумулируем деньги/очки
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
        // Process main-cat-* entries that weren't in the standard race loop
        const allCatEntries = entries.filter(e => e.race_id.startsWith('main-cat-'));
        if (allCatEntries.length > 0 && schedule.raceType === 'WORLD') {
          const catGroups = {};
          for (const e of allCatEntries) {
            if (!catGroups[e.race_id]) catGroups[e.race_id] = [];
            catGroups[e.race_id].push(e);
          }
          const rewards = getRewards(activePlayers.length);
          const mainRewardTable = rewards.worldMain;
          // Get track weights from 3rd race in round 3
          const epochData = RACES_DATA.epochs.find((e) => e.year === room.current_year);
          const roundData = epochData?.rounds.find((r) => r.round === 3);
          const mainTrackWeights = roundData?.races?.[2]?.weights || { power: 2, torque: 2, topSpeed: 3, acceleration: 2, handling: 1, offroad: 0 };

          for (let ci = 0; ci < 7; ci++) {
            const catRaceId = `main-cat-${ci}`;
            const catLabel = POWER_CATEGORIES[ci]?.label || `Cat ${ci}`;
            const catEntries = catGroups[catRaceId] || [];

            if (catEntries.length === 0) {
              // Save empty result
              await saveRaceDayResults(room.id, room.current_day, catRaceId, `Главная гонка: ${catLabel}`, [], (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'));
              continue;
            }

            // Build cars for this category
            const catCars = [];
            const catPlayerMap = {};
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

            // Реальное имя трассы главной гонки (нужно движку для типа покрытия при дожде)
            const mainRaceName = roundData?.races?.[2]?.name || 'main-cat';
            const catResults = simulateRace(catCars, {
              id: catRaceId, name: mainRaceName,
              image: '', description: '',
              weights: mainTrackWeights,
              weatherModifier: 0.3,
            }, (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'), false, mainRewardTable);

            // Save results with player names
            const catResultsWithPlayers = catResults.map(r => {
              const pid = catPlayerMap[r.carId];
              const pl = pid ? activePlayers.find(p => p.id === pid) : null;
              const car = pl?.garage?.find(c => c.id === r.carId);
            const stats = car ? getEffectiveStats(car) : null;
            return { ...r, playerName: pl?.username || '', playerPoints: pl?.points || 0, carStats: stats };
            });
            await saveRaceDayResults(room.id, room.current_day, catRaceId, `Главная гонка: ${catLabel}`, catResultsWithPlayers, (room.race_weather?.isRaining ? 'RAIN' : 'SUNNY'));

            // Accumulate money/points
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
        // === END MAIN RACE ===

        // Деньги/очки/призы здесь НЕ начисляем — накопленное уйдёт в pending_rewards
        // после турнирного блока (награды турниров складываются в те же аккумуляторы)
      } else {
        await sendSystemMessage(room.id, '⚠ Никто не записался на гонки в этот день.');
      }

      // === ТУРНИРЫ ===
      if (room.tournament_state && room.tournament_state.entries.length > 0) {
        // Determine tournament section by schedule dayNum (5=Tue, 7=Thu, 9=Sat)
        const tournSchedule = getScheduleDay(room.current_day);
        let sectionIdx = -1;
        if (tournSchedule.dayNum === 5) sectionIdx = 0;  // Tuesday - section 1
        else if (tournSchedule.dayNum === 7) sectionIdx = 1;  // Thursday - section 2
        else if (tournSchedule.dayNum === 9) sectionIdx = 2;  // Saturday - section 3

        if (sectionIdx !== -1) {
          const tournamentData = TOURNAMENTS_DATA.find(t => t.name === room.tournament_state!.tournamentName);
          if (tournamentData && sectionIdx < tournamentData.sections.length) {
            const section = tournamentData.sections[sectionIdx];

            // Свежие данные игроков: машины и склад для симуляции/итогов
            // (балансы в этом ходе не меняются — награды уходят в pending_rewards)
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
              // Пустая таблица наград: за участок деньги/очки не начисляются —
              // награждение одно, в субботу, по сумме трёх участков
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

              // Сохраняем результаты участка турнира для визуализации в RaceResults
              const tournResultsWithPlayers = tResults.map(r => {
                const entry = room.tournament_state!.entries.find(e => e.carId === r.carId);
                const p = entry ? tournPlayers.find(pl => pl.id === entry.playerId) : null;
                const car = p?.garage?.find(c => c.id === r.carId);
                const updEntry = newEntries.find(e => e.carId === r.carId);
                return { ...r, playerName: p?.username || '', carStats: car ? getEffectiveStats(car) : null, totalTime: updEntry?.totalTime || 0 };
              });
              await saveRaceDayResults(room.id, room.current_day, `tournament-section-${sectionIdx}`, `🏆 ${room.tournament_state.tournamentName}: ${sectName}`, tournResultsWithPlayers, 'SUNNY');

              if (sectionIdx === 2) {
                const sortedEntries = [...newEntries].sort((a,b) => a.totalTime - b.totalTime);
                const rewards = getRewards(tournPlayers.length).tournament;
                const rewardFor = (place: number) => rewards?.find(r => r.place === place) || { money: 0, points: 0, prizes: 0 };

                // Машины с одинаковой суммой времени делят диапазон мест:
                // деньги за занятые места делится поровну, очки — как за лучшее место группы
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
                    // Награды финала турнира копятся в общие аккумуляторы дня —
                    // выдача вместе со всеми наградами дня через pending_rewards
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

                // Разблокируем машины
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

                // Сохраняем итоговые результаты турнира с наградами для отображения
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
      // === КОНЕЦ ТУРНИРОВ ===

      // Сохраняем накопленные за день награды в pending_rewards каждого игрока.
      // На балансы не начисляем: игрок увидит начисление после просмотра результатов,
      // а если не посмотрит — при переходе к следующему дню (ветка RESULTS ниже)
      const pendPlayers = await fetchPlayers(room.id);
      for (const p of pendPlayers) {
        const money = moneyAccum[p.id] || 0;
        const points = pointsAccum[p.id] || 0;
        // На склад идут только детали и скидки — денежные призы уже в moneyAccum
        const prizes = (prizesAccum[p.id] || []).filter((z: any) => z?.type !== 'money');
        const notes = notesAccum[p.id] || [];
        if (money === 0 && points === 0 && prizes.length === 0) continue;
        await updatePlayerState(p.id, { pending_rewards: { day: room.current_day, money, points, prizes, notes } });
      }

      // Финал чемпионата: суббота последней эпохи — сохраняем итоговый снимок
      // таблицы (с учётом очков за последний день), чтобы пьедестал не зависел от того,
      // кто уже успел выйти из комнаты
      if (isFinalRaceDay(room.current_day, room.current_year)) {
        const standings = buildFinalStandings(pendPlayers, pointsAccum, moneyAccum);
        await saveRaceDayResults(room.id, room.current_day, 'game-finale', '🏆 ФИНАЛ ЧЕМПИОНАТА', standings, 'SUNNY');
        await updateRoomPhase(room.id, 'RESULTS');
        await sendSystemMessage(room.id, `🏆 ФИНАЛ! Чемпионат завершён! Смотрите результаты последних гонок и церемонию награждения!`);
        return;
      }

      // Переходим в фазу показа результатов
      await updateRoomPhase(room.id, 'RESULTS');
      await sendSystemMessage(room.id, `🏁 Гоночный день завершен. Смотрите результаты!`);
      return; // Ждем пока хост нажмет "СЛЕДУЮЩИЙ ДЕНЬ" на экране результатов
    }

    // Если фаза RESULTS — переходим к следующему дню
    if (room.phase === 'RESULTS') {
      // После финального дня чемпионата дальше идти некуда — остаёмся на экране финала
      if (isFinalRaceDay(room.current_day, room.current_year)) {
        return;
      }
      // Очищаем погоду перед следующим днем
      await supabase.from('rooms').update({ race_weather: null }).eq('id', room.id);

      // Невостребованные награды: игрок не досмотрел результаты дня (или не заходил в игру).
      // Начисляем их автоматически, чтобы смена дня гарантированно закрывала гоночный день
      const leftoverPlayers = await fetchPlayers(room.id);
      for (const p of leftoverPlayers) {
        const pend = p.pending_rewards;
        if (!pend) continue;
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
        await sendSystemMessage(room.id, `💰 ${p.username}: награды за день ${pend.day} начислены автоматически: +$${(pend.money || 0).toLocaleString()} +${pend.points || 0} очк.${extras.length ? ' · ' + extras.join(' · ') : ''}`);
      }
    }

    const nextDay = room.current_day + 1;
    const rawSchedule = getScheduleDay(nextDay);
    // После окончания сезона 2022 начинается «Последний заезд»:
    // в воскресенье вместо автосалонов — день закупок и открыто Расписание,
    // в понедельник — 14 финальных гонок.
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

    // Генерируем погоду если следующий день — RACE
    let nextWeather = null;
    if (schedule.activity === 'RACE') {
      nextPhase = 'RACE_SETUP';
      // 25% шанс дождя
      const isRaining = Math.random() < 0.25;
      const trackCount = schedule.raceType === 'LAST_RACE' ? LAST_RACE_TRACKS.length : 3;
      nextWeather = {
        isRaining,
        rainyTrackIdx: isRaining ? Math.floor(Math.random() * trackCount) : null
      };
    } else if (enteringLastRace) {
      // Воскресенье «Последнего заезда»: день закупок запчастей + открыто Расписание
      nextPhase = 'TUNING';
      await updateRoomState(room.id, { tournament_state: null });
      await sendSystemMessage(room.id, `🔥 ПОСЛЕДНИЙ ЗАЕЗД! Сезон ${FINAL_YEAR} завершён. В воскресенье — день закупок и открыто Расписание, в понедельник пройдут финальные гонки!`);
    } else if (schedule.activity === 'DEALER') {
      nextPhase = 'DEALER';
      if (nextDay > 3 && schedule.dayNum === 10) {
        // Упрощенный инкремент года
        nextYear += 2;

        // --- Система поддержки отстающих (Catch-up) ---
        const catchupPlayers = await fetchPlayers(room.id);
        const sortedPlayers = [...catchupPlayers].sort((a, b) => b.points - a.points);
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
            // Табличка поддержки по каждому игроку (для экрана результатов)
            rows: sortedPlayers.map((p: any) => ({
              username: p.username,
              points: p.points || 0,
              delta: p.id === lastPlayer.id ? sponsorBonus + leaderToLast
                : (validSecondLast && secondToLast && p.id === secondToLast.id) ? leaderToSecondLast
                : (leaderTax && p.id === leader.id) ? -leaderPays
                : 0,
            })),
          }], 'SUNNY');

          // Достижение #6 «Опоздун»: 3 раза подряд последнее место в турнирной таблице
          await recordLastPlaceAndCheckLatecomer(room.id, lastPlayer);
        }

        // --- Установка турнира на новый год ---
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

    // Reset shop visits for all players on day change
    for (const p of players) {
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
    } catch (err) {
      console.error('advanceDay error:', err);
      await sendSystemMessage(room.id, `❌ Ошибка при переключении дня: ${err instanceof Error ? err.message : String(err)}`).catch(() => {});
    } finally {
      advancingRef.current = false;
    }
  }, [room, players, playerId]);

  // Auto phase change at 22:00 (host only)
  const lastAutoAdvanceDate = useRef<string | null>(null);

  useEffect(() => {
    if (!room || room.status !== 'PLAYING') return;
    if (room.phase === 'RESULTS' && isFinalRaceDay(room.current_day, room.current_year)) return;
    const me = players.find(p => p.id === playerId);
    if (!me?.is_host) return;

    const checkPhase = setInterval(async () => {
      const now = new Date();
      const todayStr = now.toDateString();
      if (now.getHours() === 22 && now.getMinutes() <= 5) {
        // Убедимся, что мы не запускали перевод времени сегодня
        if (lastAutoAdvanceDate.current !== todayStr) {
          // Защита от перескока дня: решение принимаем по СЕРВЕРНОМУ day_started_at
          // (локальный ref не спасает при второй вкладке хоста или перезагрузке страницы).
          // Перечитываем комнату, чтобы не полагаться на возможно устаревший room из стейта.
          const { data: freshRoom } = await supabase.from('rooms').select('day_started_at').eq('id', room.id).single();
          if (!shouldAutoAdvanceDay(freshRoom?.day_started_at, now)) {
            // Фаза уже началась после 22:00 — день кто-то перевёл, повторно не считаем
            lastAutoAdvanceDate.current = todayStr;
            return;
          }
          lastAutoAdvanceDate.current = todayStr;
          await advanceDay();
        }
      }
    }, 10000);
    return () => clearInterval(checkPhase);
  }, [room, players, advanceDay, playerId]);

  // Выход из игры с подтверждением
  const handleLeaveGame = async () => {
    if (!room || !playerId) return;
    if (window.confirm('ВЫ ТОЧНО ЭТОГО ХОТИТЕ? ВСЕ ДОСТИЖЕНИЯ В ИГРЕ БУДУТ ПОТЕРЯНЫ')) {
      await apiLeaveRoom(room.id, playerId);
      onRoomLeft();
    }
  };

  if (!room && step === 'ROOM') return null;

  // Handlers
  const handleAuth = async () => {
    setError(null);
    if (!email.trim()) { setError('ВВЕДИТЕ EMAIL'); return; }
    if (!password || password.length < 6) { setError('ПАРОЛЬ МИНИМУМ 6 СИМВОЛОВ'); return; }
    setAuthLoading(true);
    try {
      if (isRegister) {
        if (!username.trim()) { setError('ВВЕДИТЕ НИКНЕЙМ'); setAuthLoading(false); return; }
        const result = await signUp(email.trim(), password, username.trim());
        if (result.error) { setError(result.error); setAuthLoading(false); return; }
        if (result.user) onAuthSuccess(result.user);
      } else {
        const result = await signIn(email.trim(), password);
        if (result.error) { setError(result.error); setAuthLoading(false); return; }
        if (result.user) onAuthSuccess(result.user);
      }
    } catch (e: any) {
      setError(e.message || 'Неизвестная ошибка');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!authUser) return;
    setError(null);
    // Перечитываем актуального пользователя из Supabase (защита от обхода в двух вкладках)
    const { data: freshData } = await supabase.auth.getUser();
    const freshUser = freshData?.user ?? authUser;
    if (getRemainingRoomCreations(freshUser) <= 0) {
      setError('ЛИМИТ СОЗДАНИЯ КОМНАТ ИСЧЕРПАН. ПОБЕДИТЕ В ЧЕМПИОНАТЕ 🏆, ЧТОБЫ ПОЛУЧИТЬ ЕЩЁ ОДНУ ВОЗМОЖНОСТЬ!');
      return;
    }
    const displayName = getUserName(freshUser);
    const result = await createRoom(displayName, freshUser.id);
    if ('error' in result) { setError(result.error); return; }
    const { user: updatedUser } = await consumeRoomCreationSlot(freshUser, result.room.id);
    onAuthSuccess(updatedUser);
    onRoomJoined(result.room, result.playerId);
    setStep('ROOM');
  };

  const handleJoin = async () => {
    if (!roomCodeInput.trim() || !authUser) return;
    setError(null);
    const displayName = getUserName(authUser);
    const result = await joinRoom(roomCodeInput.trim(), displayName, authUser.id);
    if ('error' in result) { setError(result.error); return; }
    onRoomJoined(result.room, result.playerId);
    setStep('ROOM');
  };

  const handleStartGame = async () => {
    if (!room || players.length < 3) return;
    await startGame(room.id);
  };

  const copyCode = () => {
    if (room) {
      navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const leaveLobby = () => {
    if (window.confirm('ПОКИНУТЬ КОМНАТУ?')) {
      onRoomLeft();
      setStep('LOBBY_SELECT');
    }
  };

  const currentSchedule = room ? getScheduleDay(room.current_day, room.current_year) : null;
  const isFinaleResults = !!(room && room.phase === 'RESULTS' && isFinalRaceDay(room.current_day, room.current_year));
  const me = player;
  const displayName = authUser ? getUserName(authUser) : '';
  const userTrophies = getUserTrophies(authUser);
  const remainingRoomCreations = getRemainingRoomCreations(authUser);
  return (
    <div className="p-3 max-w-4xl mx-auto text-[8px]">
      <div className="pixel-card p-4 mb-3">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[10px] text-[#00aaff]">МУЛЬТИПЛЕЕР</h2>
          {room && <span className="text-[#888]">КОД: <b className="text-[#fff]">{room.code}</b></span>}
        </div>

        {step === 'AUTH' && (
          <div className="space-y-2">
            <p className="text-[#aaa]">{isRegister ? 'Регистрация' : 'Вход в аккаунт'}</p>
            <input
              className="w-full bg-[#0f0f1f] border border-[#333] p-2 text-[#fff]"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              type="email"
            />
            <input
              className="w-full bg-[#0f0f1f] border border-[#333] p-2 text-[#fff]"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Пароль"
              type="password"
            />
            {isRegister && (
              <input
                className="w-full bg-[#0f0f1f] border border-[#333] p-2 text-[#fff]"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Никнейм (будет виден в игре)"
                maxLength={20}
              />
            )}
            <div className="flex gap-2">
              <button className="retro-btn" onClick={handleAuth} disabled={authLoading}>
                {authLoading ? 'ЗАГРУЗКА...' : isRegister ? 'ЗАРЕГИСТРИРОВАТЬСЯ' : 'ВОЙТИ'}
              </button>
            </div>
            <button className="text-[#888] underline" onClick={() => { setIsRegister(!isRegister); setError(null); }}>
              {isRegister ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Регистрация'}
            </button>
          </div>
        )}

        {step === 'LOBBY_SELECT' && authUser && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[#aaa] flex items-center gap-2">
                <span>Привет, <span className="text-[#fff]">{getUserName(authUser)}</span></span>
                {userTrophies > 0 && (
                  <span
                    className="px-1.5 py-0.5 text-[8px] font-bold border border-[#ffdd00] text-[#ffdd00] bg-[#261a00]"
                    title={`Кубки чемпиона: ${userTrophies}`}
                  >
                    🏆 {userTrophies}
                  </span>
                )}
              </p>
              <button className="text-[#888] text-[7px] underline" onClick={onLogout}>ВЫЙТИ ИЗ АККАУНТА</button>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <button
                  className={`retro-btn ${remainingRoomCreations <= 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
                  onClick={handleCreate}
                  disabled={remainingRoomCreations <= 0}
                >
                  СОЗДАТЬ КОМНАТУ ({remainingRoomCreations})
                </button>
              </div>
              {remainingRoomCreations <= 0 && (
                <p className="text-[7px] text-[#ffaa44]">
                  Лимит создания комнат исчерпан. Победите в чемпионате 🏆, чтобы получить +1 возможность!
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 bg-[#0f0f1f] border border-[#333] p-2 text-[#fff] uppercase"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                placeholder="КОД КОМНАТЫ"
                maxLength={6}
              />
              <button className="retro-btn" onClick={handleJoin}>ВОЙТИ</button>
            </div>
          </div>
        )}

        {(step === 'ROOM' || step === 'GAME') && room && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[#aaa]">Комната: <b className="text-[#fff]">{room.code}</b></div>
                <div className="text-[#666]">Игроков: {players.length}/{room.max_players}</div>
              </div>
              <button className="retro-btn" onClick={copyCode}>{copied ? 'СКОПИРОВАНО' : 'КОПИРОВАТЬ КОД'}</button>
            </div>

            <div className="pixel-card p-2 bg-[#0f0f1f]">
              <div className="text-[#aaa] mb-1">Игроки:</div>
              {[...players].sort((a, b) => b.points - a.points).map((p) => (
                <div key={p.id} className="flex justify-between text-[#ddd]">
                  <span>{p.username} {p.is_host ? '👑' : ''}</span>
                  <span className="text-[#888]">💰 {p.money.toLocaleString()} | 🏆 {p.points}</span>
                </div>
              ))}
            </div>

            {room.status === 'WAITING' && (
              <div className="flex gap-2">
                {me?.is_host && (
                  <button className="retro-btn" onClick={handleStartGame} disabled={players.length < 3}>
                    СТАРТ ({players.length}/3+)
                  </button>
                )}
                <button className="retro-btn text-[#ff8888]" onClick={handleLeaveGame}>ВЫЙТИ</button>
              </div>
            )}

            {room.status === 'PLAYING' && (
              <>
                <div className="pixel-card p-2 bg-[#101026]">
                  <div>День: <b>{room.current_day}</b></div>
                  <div>Эпоха: <b>{room.current_year >= LAST_RACE_YEAR ? 'ПОСЛЕДНИЙ ЗАЕЗД' : room.current_year}</b></div>
                  <div>Фаза: <b>{room.phase}</b></div>
                  {currentSchedule && <div>Сегодня: <b>{currentSchedule.label}</b> ({currentSchedule.activity})</div>}
                  <div className="flex items-center gap-2">
                    До 22:00: <b>{timeLeft || '—'}</b>
                    {me?.is_host && !isFinaleResults && (
                      <button onClick={advanceDay} className="text-[8px] px-2 py-0.5 retro-btn" style={{ backgroundColor: '#663300', border: '1px solid #ffaa00', color: '#ffaa00' }}>
                        +12 ЧАСОВ ⏩
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  <button className="retro-btn" onClick={() => onNavigate('GARAGE')}>ГАРАЖ</button>
                  {/* МАГАЗИН: показываем только в фазе тюнинга */}
                  {room.phase === 'TUNING' && (
                    <button className="retro-btn" onClick={() => onNavigate('SHOP')}>МАГАЗИН</button>
                  )}
                  {/* АВТОСАЛОН: показываем только в фазе DEALER */}
                  {room.phase === 'DEALER' && (
                    <button className="retro-btn" onClick={() => onNavigate('DEALER')}>АВТОСАЛОН</button>
                  )}
                  <button className="retro-btn" style={{ borderColor: '#44ffaa', color: '#44ffaa' }} onClick={() => onNavigate('PLAYERS')}>СОПЕРНИКИ</button>
                  <button
                    className={`retro-btn ${incomingTradeCount > 0 ? 'animate-pulse' : ''}`}
                    style={
                      incomingTradeCount > 0
                        ? {
                            backgroundColor: '#2c2200',
                            border: '2px solid #ffdd00',
                            color: '#ffdd00',
                            boxShadow: '0 0 12px rgba(255, 221, 0, 0.75)',
                          }
                        : { borderColor: '#ffaa44', color: '#ffcc77' }
                    }
                    onClick={() => onNavigate('TRADE')}
                  >
                    {incomingTradeCount > 0 ? `🤝 ТОРГОВЛЯ (${incomingTradeCount}) 🔥` : '🤝 ТОРГОВЛЯ'}
                  </button>
                  <button className="retro-btn" onClick={() => onNavigate('WORKLIST')}>ГОНОЧНЫЙ ЦЕНТР</button>
                  {/* Task 13: скрываем РАСПИСАНИЕ во время квалификации (дни 1-3) */}
                  {room.current_day > 3 && room.phase !== 'DEALER' && (
                    <button className="retro-btn" onClick={() => onNavigate('SCHEDULE')}>РАСПИСАНИЕ</button>
                  )}
                  <button className="retro-btn" onClick={() => onNavigate('RULES')}>ПРАВИЛА</button>
                  {/* Кнопка результатов гонок — показываем пока игрок не посмотрит */}
                  {(room.phase === 'RESULTS' || !resultsSeen) && room.current_day > 1 && (
                    <button className="retro-btn text-[#00ffaa]" style={{ border: isFinaleResults ? '2px solid #ffdd00' : '2px solid #00ffaa', color: isFinaleResults ? '#ffdd00' : '#00ffaa' }} onClick={() => {
                      setResultsSeen(true);
                      localStorage.setItem(`results_seen_${playerId}`, String(room.current_day));
                      onNavigate('RACE_RESULTS');
                    }}>
                      {isFinaleResults ? '🏆 РЕЗУЛЬТАТЫ И ФИНАЛ' : 'РЕЗУЛЬТАТЫ ГОНОК'}
                    </button>
                  )}
                  {/* Task 16: кнопка перемотки дня только для хоста */}
                  {me?.is_host && !isFinaleResults && (
                    <button className="retro-btn text-[#ffaa00]" style={{ border: '2px solid #ffaa00' }} onClick={advanceDay}>
                      {room.phase === 'RACE_SETUP' ? '▶ ЗАПУСТИТЬ ГОНКИ' : '⏩ СЛЕДУЮЩИЙ ДЕНЬ'}
                    </button>
                  )}
                  {/* Кнопка выхода из игры */}
                  <button className="retro-btn text-[#ff4444]" style={{ border: '2px solid #ff4444' }} onClick={handleLeaveGame}>
                    🚪 ВЫЙТИ ИЗ ИГРЫ
                  </button>
                </div>
              </>
            )}

            <Chat roomId={room.id} playerId={playerId} username={me?.username || displayName} />
          </div>
        )}

        {error && <div className="mt-2 text-[#ff6666]">{error}</div>}
      </div>
    </div>
  );
};

export default Multiplayer;
