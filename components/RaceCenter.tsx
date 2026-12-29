import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Car, RaceResult, RaceEntry } from '../types';
import { RACES_DATA, TOURNAMENTS_DATA, getRewards, LAST_RACE_YEAR, LAST_RACE_TRACKS, getLastRaceRewards, getEffectivePlayerCount } from '../constants';
import type { RewardEntry } from '../constants';
import { submitRaceEntry, fetchRaceEntries, fetchPlayers, POWER_CATEGORIES, joinTournament, getScheduleDay } from '../services/multiplayer';
import { getEffectiveStats } from '../services/gameEngine';
import { playEffect } from '../services/sound';
import ConfirmModal from './ConfirmModal';
import { supabase } from '../services/supabase';

export interface RaceCenterSandbox {
  entries: RaceEntry[];
  players: any[];
  onSubmitEntry: (raceId: string, carId: string, isPaidRace?: boolean) => Promise<void> | void;
  onCancelEntry: (raceId: string) => Promise<void> | void;
  onJoinTournament: (carId: string) => Promise<{ error?: string } | void> | { error?: string } | void;
}

interface RaceCenterProps {
  phase: string;
  epochRevealed?: boolean;
  cars: Car[];
  gameYear: number;
  roomId?: string;
  playerId?: string;
  currentDay?: number;
  raceWeather?: any; // { isRaining: boolean, rainyTrackIdx: number | null }
  onBack: () => void;
  playerMoney?: number;
  onMoneyChange?: (delta: number) => void;
  onRaceComplete: (results: RaceResult[]) => void;
  tournamentState?: any;
  sandbox?: RaceCenterSandbox;
}

const STAT_HEADERS = ['Мощность', 'Крут.момент', 'Скорость', 'Разгон', 'Управляемость', 'Проходимость'];
const STAT_HEADERS_SHORT = ['Мощн', 'Мом', 'Скор', 'Разг', 'Упр', 'Прох'];
const STAT_KEYS = ['power', 'torque', 'topSpeed', 'acceleration', 'handling', 'offroad'] as const;

interface RaceRewardInfo {
  label: string;
  count: number;
  table: RewardEntry[];
  note?: string;
}

// Проверка требований трассы (эвристика по строке requirement)
// Операторы: "+" и пробел между условиями — И (все должны выполняться).
// Отдельные слова "или" и "и" — ИЛИ: перечисление допустимых вариантов
// (напр. "седан или хэтчбек", "США и Франция", "эпоха 60-ых или 70-ых").
// ИЛИ связывает слабее И: "купе + эпоха 80ых или 90-ых" = купе И (80 ИЛИ 90)
export function checkRequirement(car, req) {
  if (!req || req.trim() === '') return true;

  const andTerms = req.toLowerCase().split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
  return andTerms.every(term =>
    term.split(/\s+(?:или|и)\s+/).some(alt => checkSingleRequirement(car, alt))
  );
}

function checkSingleRequirement(car, r0) {
  // Normalize common Cyrillic/Latin mixups
  let r = r0.trim().toLowerCase();
  r = r.replace(/^с(?=h)/i, 'c'); // сhevrolet -> chevrolet
  // Effective stats (with installed parts)
  const effStats = getEffectiveStats(car);
  // Effective tire type
  let effectiveTire = car.roadType || null;
  const tiresPart = car.installedParts?.find(p => p.slot === 'tires');
  if (tiresPart) {
    const n = tiresPart.name.toLowerCase();
    if (n.includes('слик')) effectiveTire = 'С';
    else if (n.includes('гоночн')) effectiveTire = 'Г';
    else if (n.includes('внедор')) effectiveTire = 'В';
    else if (n.includes('универс')) effectiveTire = 'У';
  }

  const hasTag = (t: string) => !!car.tags?.some(x => x.toLowerCase() === t);

  // Все узнанные условия строки должны выполняться одновременно (И).
  // Если строка не распознана — требование считаем выполненным.
  let matched = false;
  let ok = true;
  const req = (applies: boolean, passes: boolean) => {
    if (!applies) return;
    matched = true;
    ok = ok && passes;
  };

  // Автоспорт
  req(r.includes('автоспорт'), hasTag('автоспорт'));

  // Эпоха (e.g. "эпоха - 70-ые", "эпоха 60-ые", "эпоха -60-ые")
  const epochMatch = r.match(/эпоха[\s-]*(?:(\d{2}))/);
  req(!!epochMatch, epochMatch ? car.epoch === parseInt(epochMatch[1]) : false);

  // Редкость (e.g. "редкость 3", "редкость 1")
  const rarityMatch = r.match(/[рp]едкость\s*(\d)/);
  req(!!rarityMatch, rarityMatch ? car.rarity === parseInt(rarityMatch[1]) : false);

  // Классы (A-S)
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
  // Also handle "1 авто X класса" patterns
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

  // Тип кузова/теги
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

  // Страны
  req(r.includes('франция'), hasTag('франция'));
  req(r.includes('сша'), hasTag('сша'));
  req(r.includes('италия'), hasTag('италия'));
  req(r.includes('германия'), hasTag('германия'));
  req(r.includes('япония'), hasTag('япония'));
  req(r.includes('ссср'), hasTag('ссср'));

  // Марки авто (новые игровые названия + обратная совместимость со старыми)
  const brandPairs: [string, string][] = [
    ['korse', 'porsche'],
    ['maranello', 'ferrari'],
    ['santagata', 'lamborghini'],
    ['bimmer', 'bmw'],
    ['dorf', 'ford'],
    ['detroit', 'chevrolet'],
    ['diamant', 'renault'],
    ['traxion', 'citroen'],
  ];
  const carNameLower = car.name.toLowerCase();
  for (const [newBrand, oldBrand] of brandPairs) {
    if (r.includes(newBrand) || r.includes(oldBrand)) {
      req(true, carNameLower.includes(newBrand) || carNameLower.includes(oldBrand));
    }
  }

  // Шины
  req(r.includes('слик'), effectiveTire === 'С');
  req(r.includes('шин') && (r.includes('внедорож') || r.includes('шипов')), effectiveTire === 'В');
  req(r.includes('шин') && r.includes('универсал'), effectiveTire === 'У');
  req(r.includes('шин') && r.includes('гоночн'), effectiveTire === 'Г');

  // Мощность ranges
  const powerRange = r.match(/(\d+)[-–](\d+)\s*л[сc]/);
  req(!!powerRange, powerRange ? effStats.power >= parseInt(powerRange[1]) && effStats.power <= parseInt(powerRange[2]) : false);
  // General "мощность до X" and "мощность менее X" patterns
  const powerTo = r.match(/мощность\s*до\s*(\d+)/);
  req(!!powerTo, powerTo ? effStats.power <= parseInt(powerTo[1]) : false);
  const powerAbove = r.match(/мощность\s*выше\s*(\d+)/);
  req(!!powerAbove, powerAbove ? effStats.power > parseInt(powerAbove[1]) : false);
  const powerBelow = r.match(/мощность\s*менее\s*(\d+)/);
  req(!!powerBelow, powerBelow ? effStats.power < parseInt(powerBelow[1]) : false);

  // Статы (Управляемость выше X, Проходимость выше X, Скорость выше X)
  const handlingAbove = r.match(/управляемость\s*выше\s*(\d+)/);
  req(!!handlingAbove, handlingAbove ? effStats.handling > parseInt(handlingAbove[1]) : false);
  const offroadAbove = r.match(/проходимость\s*выше\s*(\d+)/);
  req(!!offroadAbove, offroadAbove ? effStats.offroad > parseInt(offroadAbove[1]) : false);
  const speedAbove = r.match(/скорость\s*выше\s*(\d+)/);
  req(!!speedAbove, speedAbove ? effStats.topSpeed > parseInt(speedAbove[1]) : false);

  // Оплатить взнос — это не фильтр машин, пропускаем
  req(r.includes('оплатить'), true);

  // Полный лимит деталей
  req(r.includes('полностью установленны') || r.includes('полным установленным лимитом'), (() => {
    const limits = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };
    const limit = limits[car.carClass] || 16;
    return car.installedParts.length >= limit;
  })());

  // Немецкий = Германия
  req(r.includes('нем ') || r.includes('немецк'), hasTag('германия'));

  // Голая эпоха после ИЛИ или +: "эпоха 80ых или 90-ых", "купе + 60ые", "комфорт + 00-ые"
  const bareEpoch = r.match(/^(\d{2})\s*[-–]?\s*(?:ые|ых|е|х)(?!\d)/);
  req(!!bareEpoch, bareEpoch ? car.epoch === parseInt(bareEpoch[1], 10) : false);

  if (!matched) return true;
  return ok;
}

function weightColor(v: number) {
  if (v >= 6) return '#ff4444';
  if (v >= 4) return '#ffaa00';
  if (v >= 2) return '#ffdd00';
  if (v >= 1) return '#aaa';
  return '#333';
}

const RaceCenter: React.FC<RaceCenterProps> = ({
  phase, epochRevealed = false, cars, gameYear,
  roomId, playerId, currentDay = 0, raceWeather,
  onBack, onRaceComplete, playerMoney = 0, onMoneyChange, tournamentState, sandbox,
}) => {
  const [entries, setEntries] = useState<RaceEntry[]>([]);
  const [pickingRaceId, setPickingRaceId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [allPlayers, setAllPlayers] = useState<any[]>([]);
  const [pendingRaceConfirm, setPendingRaceConfirm] = useState<
    | {
        kind: 'race';
        raceId: string;
        raceTitle: string;
        car: Car;
        isPaidRace: boolean;
        categoryLabel?: string;
      }
    | {
        kind: 'tournament';
        tournamentName: string;
        car: Car;
      }
    | null
  >(null);

  const [mainRaceCategory, setMainRaceCategory] = useState(null);
  const availableEpochs = useMemo(() => {
    return (RACES_DATA.epochs || []).filter((e: any) => e.year <= gameYear);
  }, [gameYear]);

  const playerCount = getEffectivePlayerCount(allPlayers.length);
  const rewards = useMemo(() => getRewards(allPlayers.length), [allPlayers.length]);

  const specials = RACES_DATA.specials || [];
  const qualification = specials.find((s: any) => s.name === 'квалификация');

  useEffect(() => {
    if (sandbox) {
      setEntries(sandbox.entries);
      setAllPlayers(sandbox.players);
    }
  }, [sandbox]);

  // Загружаем заявки текущего дня
  const loadEntries = useCallback(async () => {
    if (sandbox || !roomId || !currentDay) return;
    const data = await fetchRaceEntries(roomId, currentDay);
    setEntries(data);
  }, [roomId, currentDay, sandbox]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  // Загружаем список игроков и подписываемся на изменения (при выходе игрока пересчитываем призы)
  useEffect(() => {
    if (sandbox || !roomId) return;
    const refresh = () => { fetchPlayers(roomId).then(setAllPlayers); };
    refresh();
    const ch = supabase
      .channel(`rc-players:${roomId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'room_players',
        filter: `room_id=eq.${roomId}`,
      }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [roomId]);

  // Определяем предстоящую гонку
  const isLastRace = gameYear >= LAST_RACE_YEAR;
  const cycleDay = currentDay <= 3 ? currentDay : ((currentDay - 4) % 7) + 4;
  const isCityRace = !isLastRace && cycleDay >= 4 && cycleDay <= 5;
  const isWorldSeries = !isLastRace && cycleDay >= 8 && cycleDay <= 9;

  const raceRewardsInfo = (raceIndex: number): RaceRewardInfo | undefined => {
    if (isLastRace) return { label: 'ПОСЛЕДНИЙ ЗАЕЗД — НАГРАДЫ', count: playerCount, table: getLastRaceRewards(allPlayers.length), note: 'Призовые — только победные баллы чемпионата' };
    if (cycleDay <= 2) return { label: 'КВАЛИФИКАЦИЯ — НАГРАДЫ', count: playerCount, table: rewards.qualification || rewards.city, note: 'Призовые — только деньгами, очки чемпионата не начисляются' };
    if (cycleDay >= 4 && cycleDay <= 5) return { label: 'ГОРОДСКИЕ СОРЕВНОВАНИЯ — НАГРАДЫ', count: playerCount, table: rewards.city };
    if (cycleDay >= 6 && cycleDay <= 7) return { label: 'НАЦИОНАЛЬНЫЕ СОРЕВНОВАНИЯ — НАГРАДЫ', count: playerCount, table: rewards.national };
    if (raceIndex === 0) return { label: 'ПЛАТНАЯ ГОНКА — НАГРАДЫ', count: playerCount, table: rewards.worldSaturday, note: 'Взнос за участие: $1000 · очки не начисляются' };
    if (raceIndex === 1) return { label: 'БОНУСНЫЙ ЗАЕЗД — НАГРАДЫ', count: playerCount, table: rewards.worldBonus, note: '🎁 — случайный приз: запчасть на тир выше доступных или скидка 15% в автосалоне' };
    return { label: 'ГЛАВНАЯ ГОНКА — НАГРАДЫ', count: playerCount, table: rewards.worldMain, note: 'Гонка идёт по категориям мощности — призовые внутри вашей категории' };
  };
  const epochData = availableEpochs.find((e: any) => e.year === gameYear);
  
  let targetRace: { title: string, titleColor: string, rounds: any[] } | null = null;
  if (isLastRace) {
    targetRace = { title: 'ПОСЛЕДНИЙ ЗАЕЗД', titleColor: '#ff4444', rounds: [{ round: 1, requirement: '', races: LAST_RACE_TRACKS }] };
  } else if (cycleDay <= 2) {
    if (qualification) targetRace = { title: 'КВАЛИФИКАЦИЯ', titleColor: '#ffaa00', rounds: [{ round: 1, requirement: '', races: qualification.races }] };
  } else if (cycleDay >= 4 && cycleDay <= 5) {
    const round = epochData?.rounds.find((r: any) => r.round === 1);
    if (round) targetRace = { title: `ГОРОДСКИЕ СОРЕВНОВАНИЯ`, titleColor: '#4488ff', rounds: [round] };
  } else if (cycleDay >= 6 && cycleDay <= 7) {
    const round = epochData?.rounds.find((r: any) => r.round === 2);
    if (round) targetRace = { title: `НАЦИОНАЛЬНЫЕ СОРЕВНОВАНИЯ`, titleColor: '#ff44aa', rounds: [round] };
  } else if (cycleDay >= 8 && cycleDay <= 9) {
    const round = epochData?.rounds.find((r: any) => r.round === 3);
    if (round) targetRace = { title: `МИРОВАЯ СЕРИЯ`, titleColor: '#ffdd00', rounds: [round] };
  }

  // Получить имя игрока и название машины по entry
  const getEntryLabel = (entry: RaceEntry) => {
    const p = allPlayers.find(pl => pl.id === entry.player_id);
    const playerName = p?.username || 'Игрок';

    const car = p?.garage?.find((c: any) => c.id === entry.car_id);
    const carName = car?.name || 'Авто';
    return `${playerName} — ${carName}`;
  };

  // Заявка игрока на конкретную гонку
  const myEntryForRace = (raceId: string) =>
    entries.find(e => e.player_id === playerId && e.race_id === raceId);

  const handleEnterCar = async (raceId: string, carId: string, isPaidRace = false) => {
    if (!roomId || !playerId) return;

    // Проверка: участвует ли эта машина уже в другой гонке сегодня?
    // В Мировой Серии (суббота) заезды идут не одновременно — одна и та же
    // машина может быть заявлена на все три гонки (платную, бонусную, главную)
    if (carId && !isWorldSeries) {
      const alreadyAssigned = entries.find(e => e.player_id === playerId && e.car_id === carId && e.race_id !== raceId);
      if (alreadyAssigned) {
        alert('Эта машина уже заявлена на другую гонку сегодня!');
        return;
      }
    }

    // Платная гонка: взнос списывается только при фактической записи машины.
    // Если игрок вышел из выбора без записи — деньги не трогаем.
    if (carId && isPaidRace && playerMoney < 1000) {
      alert('Недостаточно средств (нужно 1000)');
      return;
    }

    setSubmitting(true);
    try {
      if (sandbox) {
        if (carId) {
          await sandbox.onSubmitEntry(raceId, carId, isPaidRace);
          playEffect('race-entry');
          if (isPaidRace && onMoneyChange) await onMoneyChange(-1000);
        } else {
          await sandbox.onCancelEntry(raceId);
        }
        setPickingRaceId(null);
        return;
      }
      if (carId) {
        await submitRaceEntry(roomId, playerId, raceId, carId, currentDay);
        playEffect('race-entry');
        if (isPaidRace && onMoneyChange) await onMoneyChange(-1000);
      } else {
        // Отмена заявки
        await supabase.from('race_entries').delete()
          .eq('room_id', roomId).eq('player_id', playerId)
          .eq('race_id', raceId).eq('day', currentDay);
      }
      await loadEntries();
      setPickingRaceId(null);
    } catch (e: any) {
      alert(`Ошибка при заявке на гонку: ${e.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  // Все гонки всех раундов в плоский список для поиска заявок
  const allRaces = useMemo(() => {
    const result: any[] = [];
    (RACES_DATA.epochs || []).forEach((e: any) =>
      (e.rounds || []).forEach((r: any) =>
        (r.races || []).forEach((race: any) => result.push(race))
      )
    );
    (RACES_DATA.specials || []).forEach((s: any) =>
      (s.races || []).forEach((race: any) => result.push(race))
    );
    return result;
  }, []);

  const EntryButton = ({ race, raceIndex = 0 }: { race: any; raceIndex?: number }) => {
    const raceId = race.name || race.id || Math.random().toString();
    const myEntry = myEntryForRace(raceId);
    const myCar = myEntry ? cars.find(c => c.id === myEntry.car_id) : null;
    const otherEntries = entries.filter(e => e.race_id === raceId && e.player_id !== playerId);
    // Платная гонка — первый заезд Мировой Серии: взнос $1000 списывается
    // при записи машинки (см. handleEnterCar), а не при открытии выбора
    const isPaidRace = isWorldSeries && raceIndex === 0;

    if (!roomId || !playerId || phase !== 'RACE_DAY') return null;

    if (myEntry && myCar) {
      return (
        <div className="flex items-center gap-2 mt-2 flex-wrap">
          <div className="flex items-center gap-1 bg-[#002200] border border-[#00aa00] px-2 py-1">
            <span className="text-[8px] text-[#00ff00]">✔ {myCar.name}</span>
            <button
              onClick={() => handleEnterCar(raceId, '')}
              className="text-[7px] text-[#ff4444] ml-1 hover:text-[#ff6666]"
              title="Отменить заявку (без возврата)"
            >✕</button>
          </div>
          {otherEntries.length > 0 && (
            <span className="text-[7px] text-[#888] ml-2">Записано: {otherEntries.length + 1}</span>
          )}
        </div>
      );
    }

    return (
      <div className="mt-2">

        {pickingRaceId === 'main-categories' && isWorldSeries && raceIndex === 2 ? (
          <div className="flex flex-col gap-2">
            <div className="text-[8px] text-[#ffdd00] mb-1">Выберите категорию мощности <span className="text-[#00ff88]">— одну машину можно заявить на все три заезда серии</span>:</div>
            {POWER_CATEGORIES.map((cat, ci) => {
              const catRaceId = `main-cat-${ci}`;
              const catEntry = entries.find(e => e.race_id === catRaceId && e.player_id === playerId);
              const catCar = catEntry ? cars.find(c => c.id === catEntry.car_id) : null;
              const matchingCars = cars.filter(c => {
                const eff = getEffectiveStats(c);
                return eff.power >= cat.min && eff.power <= cat.max && checkRequirement(c, race.requirement) && !c.lockedForTournament;
              });
              return (
                <div key={ci} className="border border-[#333] p-2 bg-[#0a0a14]">
                  <div className="flex justify-between items-center">
                    <span className="text-[8px] text-[#ffdd00]">{cat.label}</span>
                    {catEntry && catCar ? (
                      <div className="flex items-center gap-1">
                        <span className="text-[7px] text-[#00ff00]">✔ {catCar.name}</span>
                        <button onClick={async () => {
                          if (sandbox) {
                            await sandbox.onCancelEntry(catRaceId);
                            return;
                          }
                          await supabase.from('race_entries').delete().eq('room_id', roomId).eq('player_id', playerId).eq('race_id', catRaceId).eq('day', currentDay);
                          loadEntries();
                        }} className="text-[7px] text-[#ff4444]">✕</button>
                      </div>
                    ) : mainRaceCategory === ci ? (
                      <div className="flex flex-wrap gap-1">
                        {matchingCars.length === 0 ? (
                          <span className="text-[7px] text-[#ff4444]">Нет подходящих машин</span>
                        ) : matchingCars.map(car => {
                          const alreadyInOtherCat = entries.some(e => e.car_id === car.id && e.race_id.startsWith('main-cat-') && e.player_id === playerId);
                          return (
                            <button key={car.id} disabled={alreadyInOtherCat}
                              onClick={() => {
                                if (alreadyInOtherCat) { alert('Эта машина уже заявлена в другую категорию'); return; }
                                setPendingRaceConfirm({
                                  kind: 'race',
                                  raceId: catRaceId,
                                  raceTitle: `${race.name} (Главная гонка)`,
                                  car,
                                  isPaidRace: false,
                                  categoryLabel: cat.label,
                                });
                              }}
                              className="text-[7px] px-2 py-1 border"
                              style={{ borderColor: alreadyInOtherCat ? '#555' : '#00aa00', color: alreadyInOtherCat ? '#555' : '#00ff00', opacity: alreadyInOtherCat ? 0.5 : 1 }}>
                              {car.name} ({getEffectiveStats(car).power}лс)
                            </button>
                          );
                        })}
                        <button onClick={() => setMainRaceCategory(null)} className="text-[7px] px-1 text-[#555]">✕</button>
                      </div>
                    ) : (
                      <button onClick={() => setMainRaceCategory(ci)} className="text-[7px] px-2 py-0.5 border border-[#444] text-[#aaa]">
                        Выбрать ({matchingCars.length})
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <button onClick={() => { setPickingRaceId(null); setMainRaceCategory(null); }} className="text-[7px] px-2 py-1 border border-[#333] text-[#555]">Закрыть</button>
          </div>
        ) : null}
        {pickingRaceId === raceId ? (
          <div className="flex flex-col gap-1">
            <div className="text-[7px] text-[#888] mb-1">
              Выберите машину <span className="text-[#ffaa00]">{race.requirement ? `(Метка: ${race.requirement})` : ''}</span>
              {isPaidRace && <span className="text-[#ffaa00]"> — взнос $1000 спишется при записи</span>}
              {isWorldSeries && <span className="text-[#00ff88]"> — одну машину можно заявить на все три заезда серии</span>}:
            </div>
            {cars.filter(c => checkRequirement(c, race.requirement) && !(isCityRace && c.tags?.some(t => t.toLowerCase() === 'автоспорт')) && !c.lockedForTournament).length === 0 ? (
              <span className="text-[7px] text-[#ff4444]">Нет подходящих машин в гараже</span>
            ) : (
              <div className="flex flex-wrap gap-1">
                {cars.filter(c => checkRequirement(c, race.requirement) && !(isCityRace && c.tags?.some(t => t.toLowerCase() === 'автоспорт')) && !c.lockedForTournament).map(car => {
                  const s = getEffectiveStats(car);

                  let effectiveTire = car.roadType || null;
                  const tiresPart = car.installedParts?.find(p => p.slot === 'tires');
                  if (tiresPart) {
                    const n = tiresPart.name.toLowerCase();
                    if (n.includes('слик')) effectiveTire = 'С';
                    else if (n.includes('гоночн')) effectiveTire = 'Г';
                    else if (n.includes('внедор')) effectiveTire = 'В';
                    else if (n.includes('универс')) effectiveTire = 'У';
                  }

                  // В Мировой Серии одна машина может ехать все три заезда —
                  // занятость в другой субботней гонке не блокирует выбор
                  const isAssignedElsewhere = !isWorldSeries && entries.some(e => e.player_id === playerId && e.car_id === car.id && e.race_id !== raceId);

                  return (
                    <button
                      key={car.id}
                      disabled={submitting || isAssignedElsewhere}
                      onClick={() =>
                        setPendingRaceConfirm({
                          kind: 'race',
                          raceId,
                          raceTitle: race.name || raceId,
                          car,
                          isPaidRace,
                        })
                      }
                      className="text-[7px] px-2 py-1 border hover:border-[#00ff00] transition-colors"
                      style={{
                        backgroundColor: isAssignedElsewhere ? '#330000' : '#001a00',
                        borderColor: isAssignedElsewhere ? '#880000' : '#333',
                        color: isAssignedElsewhere ? '#888' : '#ccc',
                        opacity: isAssignedElsewhere ? 0.5 : 1,
                        cursor: isAssignedElsewhere ? 'not-allowed' : 'pointer'
                      }}
                      title={isAssignedElsewhere ? "Машина уже участвует в другой гонке" : ""}
                    >
                      <div>{car.name}</div>
                      <div style={{ color: '#888' }}>
                        {s.topSpeed}км/ч · {s.power}лс
                        {effectiveTire && <span className="text-[#ffdd00]"> · шины: {effectiveTire}</span>}
                      </div>
                      {isAssignedElsewhere && <div className="text-[#ff4444] mt-1">ЗАНЯТА</div>}
                    </button>
                  );
                })}
                <button
                  onClick={() => setPickingRaceId(null)}
                  className="text-[7px] px-2 py-1 border border-[#333] text-[#555]"
                >✕</button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => { if (isWorldSeries && raceIndex === 0) { handlePaidRaceRegister(raceId); } else if (isWorldSeries && raceIndex === 2) { setPickingRaceId('main-categories'); } else { setPickingRaceId(raceId); } }}
              className="retro-btn text-[7px] py-0.5 px-2"
              style={{ backgroundColor: '#001a00', border: '1px solid #00aa00', color: '#00aa00' }}
            >
              🏎 ЗАПИСАТЬСЯ
            </button>
            {otherEntries.length > 0 && (
              <span className="text-[7px] text-[#888] ml-2">Записано: {otherEntries.length}</span>
            )}
          </div>
        )}
      </div>
    );
  };

  
  // Платная гонка: подтверждение открывает выбор машины. Сам взнос $1000
  // списывается только при фактической записи машинки (в handleEnterCar).
  const handlePaidRaceRegister = (raceId) => {
    if (playerMoney < 1000) {
      alert('Недостаточно средств (нужно $1 000)');
      return;
    }
    setPickingRaceId(raceId);
  };

  
if (!targetRace) {
    return (
      <div className="p-3 max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-lg retro-title text-[#aaa]">🏎 ГОНОЧНЫЙ ЦЕНТР</h2>
          <button onClick={onBack} className="retro-btn text-[8px] py-1.5 px-3" style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
        </div>
        <div className="pixel-card p-4 text-center border-[#333]">
          <div className="text-[9px] text-[#555] mb-1">🏁 НЕТ ДОСТУПНЫХ ГОНОК</div>
          <div className="text-[7px] text-[#444]">Сегодня день закупки в Автосалонах. Гоночные расстановки недоступны.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3 max-w-6xl mx-auto flex flex-col">
      <div className="flex justify-between items-center mb-3">
        <div className="flex items-center gap-4">
          <h2 className="text-lg retro-title" style={{ color: targetRace.titleColor }}>🏁 {targetRace.title}</h2>
          {raceWeather && (
            <div className="text-[12px]" title={raceWeather.isRaining ? 'Ожидается дождь на одной из трасс' : 'Солнечная погода'}>
              {raceWeather.isRaining ? '🌧️ ДОЖДЬ' : '☀️ ЯСНО'}
            </div>
          )}
        </div>
        <button onClick={onBack} className="retro-btn text-[8px] py-1.5 px-3" style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
      </div>

      {/* Карточки гонок дня. order: 1 — визуально НИЖЕ турнирного блока (он в конце
          JSX, но запись на турнир важнее и не должна теряться внизу экрана) */}
      <div className="flex flex-col gap-4 pb-20" style={{ order: 1 }}>
        {isCityRace && (
          <div className="bg-[#2a0808] px-3 py-2 border border-[#ff4444] text-[8px] sm:text-[9px] text-[#ff7777] font-bold">
            ⛔ ВТОРНИК (ГОРОДСКИЕ СОРЕВНОВАНИЯ) — не допускается автоспорт
          </div>
        )}
        {targetRace.rounds.map((round: any, ri: number) => (
          <div key={ri}>
            {round.requirement && (
              <div className="mb-2 bg-[#330000] p-2 border border-[#ff4444]">
                <div className="text-[8px] text-[#ff4444] mb-1">ОБЩЕЕ ТРЕБОВАНИЕ РАУНДА:</div>
                <div className="text-[10px] text-white font-bold">{round.requirement}</div>
              </div>
            )}
            <div className="flex flex-col gap-3">
              {round.races.map((race: any, rri: number) => (
                <RaceCard key={rri} race={race} entryButton={<EntryButton race={race} raceIndex={rri} />} rewards={raceRewardsInfo(rri)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    
      {/* ТУРНИР */}
      {tournamentState && tournamentState.tournamentName && (() => {
        const tournDef = TOURNAMENTS_DATA.find(t => t.name === tournamentState.tournamentName);
        const isRegistered = tournamentState.entries?.some((e: any) => e.playerId === playerId);
        // Запись на турнир — только во вторник (день первого участка): машина обязана
        // пройти все 3 участка, поэтому в четверг и субботу составы уже не меняются
        const scheduleDayNum = currentDay && currentDay > 0 ? getScheduleDay(currentDay).dayNum : 0;
        const isSignupDay = phase === 'RACE_DAY' && scheduleDayNum === 5;
        const registrationOpen = isSignupDay && tournamentState.completedSections === 0;
        return (
        <div className="pixel-card p-4 mb-4 border-[#aa44ff]" style={{ borderWidth: '3px' }}>
          <h3 className="text-sm text-[#aa44ff] mb-2">🏆 ТУРНИР: {tournamentState.tournamentName}</h3>
          <div className="text-[8px] text-[#aaa] mb-2">
            Участок {Math.min(tournamentState.completedSections + 1, 3)} из 3 | Требование: <span className="text-[#ffaa00]">АВТОСПОРТ</span>
          </div>
          <div className="text-[7px] text-[#888] mb-3">
            Машина отправляется на все 3 участка и не участвует в обычных гонках до субботы. Награды — после финала в субботу.
          </div>

          {rewards.tournament && rewards.tournament.length > 0 && (
            <div className="mb-3">
              <div className="text-[7px] text-[#ffdd00] mb-1">
                НАГРАДЫ ТУРНИРА <span className="text-[#888]">(при {playerCount} игроках)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {rewards.tournament.map((rw, i) => (
                  <span key={i} className="text-[7px] px-1.5 py-0.5 border border-[#333] bg-[#111] whitespace-nowrap">
                    <span className="text-[#ffdd00]">{rw.place}</span>
                    <span className="text-[#888]"> место:</span>
                    <span className="text-[#00ff00]"> ${rw.money.toLocaleString()}</span>
                    {rw.points > 0 && <span className="text-[#00aaff]"> · {rw.points} очк.</span>}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Таблица участков */}
          {tournDef && (
            <div className="mb-3 overflow-x-auto">
              <table className="w-full text-center" style={{ borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th className="text-[7px] text-[#aa44ff] px-2 py-1 text-left border-b border-[#333]">Участок</th>
                    {['Мощн.', 'Кр.мом.', 'Скор.', 'Разг.', 'Упр.', 'Прох.'].map((h, i) => (
                      <th key={i} className="text-[7px] text-[#ddd] px-1 py-1 border-b border-[#333] font-normal">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tournDef.sections.map((sec, si) => {
                    const dayLabel = si === 0 ? 'Вт' : si === 1 ? 'Чт' : 'Сб';
                    const done = si < tournamentState.completedSections;
                    const active = si === tournamentState.completedSections;
                    return (
                      <tr key={si} style={{ opacity: done ? 0.5 : 1, backgroundColor: active ? '#1a0033' : 'transparent' }}>
                        <td className="text-[8px] text-left px-2 py-1 border-b border-[#222]">
                          <span className="text-[#aa44ff]">[{dayLabel}]</span> {sec.name}
                          {done && <span className="text-[#00ff00] ml-1">✔</span>}
                          {active && <span className="text-[#ffdd00] ml-1">◀</span>}
                        </td>
                        {(['power', 'torque', 'topSpeed', 'acceleration', 'handling', 'offroad'] as const).map((k, ki) => (
                          <td key={ki} className="text-[9px] px-1 py-1 border-b border-[#222]" style={{ color: weightColor(Math.round(sec.weights[k] * 15)) }}>
                            {Math.round(sec.weights[k] * 15)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Текущие результаты турнира */}
          {tournamentState.completedSections > 0 && tournamentState.entries?.length > 0 && (
            <div className="mb-3 bg-[#0a0a14] border border-[#333] p-2">
              <div className="text-[7px] text-[#aa44ff] mb-1">ПРОМЕЖУТОЧНЫЕ РЕЗУЛЬТАТЫ:</div>
              {[...tournamentState.entries].sort((a: any, b: any) => a.totalTime - b.totalTime).map((entry: any, i: number) => {
                const p = allPlayers.find((pl: any) => pl.id === entry.playerId);
                const car = p?.garage?.find((c: any) => c.id === entry.carId);
                return (
                  <div key={i} className="flex justify-between text-[8px] py-0.5">
                    <span className="text-[#ddd]">#{i + 1} {p?.username || 'Игрок'} <span className="text-[#888]">— {car?.name || '?'}</span></span>
                    <span className="text-[#aaa]">{entry.totalTime.toFixed(2)}с ({entry.sectionTimes.filter((t: number) => t > 0).length}/3 участков)</span>
                  </div>
                );
              })}
            </div>
          )}

          {isRegistered ? (
            <div className="text-[8px] text-[#00ff00]">✔ Вы уже записаны на турнир</div>
          ) : phase !== 'RACE_DAY' ? (
            <div className="text-[8px] text-[#888]">Запись на турнир доступна в гоночный день (вторник)</div>
          ) : !isSignupDay ? (
            <div className="text-[8px] text-[#ff4444]">Запись закрыта: машина должна пройти все 3 участка турнира — записаться можно только во вторник</div>
          ) : !registrationOpen ? (
            <div className="text-[8px] text-[#ff4444]">Турнир уже начался, запись закрыта</div>
          ) : (
            <div>
              <div className="text-[8px] text-[#888] mb-1">Выберите машину с меткой АВТОСПОРТ:</div>
              <div className="flex flex-wrap gap-1">
                {cars.filter(c => c.tags?.some(t => t.toLowerCase() === 'автоспорт') && !c.lockedForTournament).length === 0 ? (
                  <span className="text-[7px] text-[#ff4444]">Нет подходящих машин</span>
                ) : cars.filter(c => c.tags?.some(t => t.toLowerCase() === 'автоспорт') && !c.lockedForTournament).map(car => (
                  <button key={car.id}
                    onClick={() =>
                      setPendingRaceConfirm({
                        kind: 'tournament',
                        tournamentName: tournamentState.tournamentName,
                        car,
                      })
                    }
                    className="text-[7px] px-2 py-1 border border-[#aa44ff] text-[#aa44ff] hover:bg-[#1a0033]">
                    {car.name} ({getEffectiveStats(car).power}лс)
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        );
      })()}

      {pendingRaceConfirm && (
        <ConfirmModal
          title={
            pendingRaceConfirm.kind === 'tournament'
              ? '🏆 ОТПРАВКА АВТОМОБИЛЯ НА ТУРНИР'
              : '🏁 ПОДТВЕРЖДЕНИЕ ЗАЯВКИ НА ГОНКУ'
          }
          confirmColor={pendingRaceConfirm.kind === 'tournament' ? '#cc77ff' : '#00ff88'}
          lines={
            pendingRaceConfirm.kind === 'tournament'
              ? [
                  `Турнир: ${pendingRaceConfirm.tournamentName}`,
                  `Автомобиль: ${pendingRaceConfirm.car.name} (${getEffectiveStats(pendingRaceConfirm.car).power} лс)`,
                ]
              : [
                  `Заезд: ${pendingRaceConfirm.raceTitle}`,
                  ...(pendingRaceConfirm.categoryLabel ? [`Категория: ${pendingRaceConfirm.categoryLabel}`] : []),
                  `Автомобиль: ${pendingRaceConfirm.car.name} (${getEffectiveStats(pendingRaceConfirm.car).power} лс, ${getEffectiveStats(pendingRaceConfirm.car).topSpeed} км/ч)`,
                ]
          }
          warning={
            pendingRaceConfirm.kind === 'tournament'
              ? '⚠ Машина уедет на все 3 участка турнира (Вт, Чт, Сб) и будет скрыта из гаража до субботы — тюнинговать и ставить её в обычные гонки будет нельзя.'
              : pendingRaceConfirm.isPaidRace
                ? `💰 Платная гонка: при подтверждении спишется взнос $1,000 (останется $${Math.max(0, playerMoney - 1000).toLocaleString()}).`
                : undefined
          }
          confirmLabel={
            pendingRaceConfirm.kind === 'tournament' ? '✔ ОТПРАВИТЬ НА ТУРНИР' : '✔ ЗАЯВИТЬ МАШИНУ'
          }
          onCancel={() => setPendingRaceConfirm(null)}
          onConfirm={async () => {
            const target = pendingRaceConfirm;
            setPendingRaceConfirm(null);
            if (target.kind === 'tournament') {
              if (sandbox) {
                const res = await sandbox.onJoinTournament(target.car.id);
                if (res && res.error) { alert(res.error); return; }
                playEffect('race-entry');
                return;
              }
              if (!roomId || !playerId) return;
              const { data: roomData } = await supabase.from('rooms').select('*').eq('id', roomId).single();
              if (!roomData) return;
              const pl = (await fetchPlayers(roomId)).find(p => p.id === playerId);
              if (!pl) return;
              const result = await joinTournament(pl, target.car.id, roomData);
              if (result.error) { alert(result.error); return; }
              loadEntries();
              return;
            }
            if (target.raceId.startsWith('main-cat-')) {
              if (sandbox) {
                await sandbox.onSubmitEntry(target.raceId, target.car.id, false);
                playEffect('race-entry');
                setMainRaceCategory(null);
                return;
              }
              if (!roomId || !playerId) return;
              await submitRaceEntry(roomId, playerId, target.raceId, target.car.id, currentDay);
              playEffect('race-entry');
              await loadEntries();
              setMainRaceCategory(null);
              return;
            }
            await handleEnterCar(target.raceId, target.car.id, target.isPaidRace);
          }}
        />
      )}
    </div>
  );
};

// Карточка гонки
const RaceCard: React.FC<{ race: any; entryButton?: React.ReactNode; rewards?: RaceRewardInfo }> = ({ race, entryButton, rewards }) => {
  return (
    <div className="pixel-card p-0 overflow-hidden" style={{ borderColor: '#555', borderWidth: '2px' }}>
      <div className="flex flex-col md:flex-row items-stretch md:min-h-[72px]">
        {/* Левая часть: название */}
        <div className="flex flex-col justify-center px-3 py-2 w-full md:w-auto md:min-w-[160px] md:max-w-[200px] border-b md:border-b-0 md:border-r border-[#222]">
          <div className="text-[10px] text-white leading-tight" style={{ textShadow: '1px 1px 0 #000' }}>{race.name}</div>
          {race.requirement && (
            <div className="text-[7px] text-[#ffaa00] mt-1">{race.requirement}</div>
          )}
        </div>

        {/* Таблица весов */}
        <div className="flex-grow flex flex-col justify-center overflow-x-auto">
          <table className="w-full text-center" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {STAT_HEADERS.map((h, hi) => (
                  <th key={hi} className="text-[7px] md:text-[8px] text-[#ddd] px-1 md:px-2 py-1 font-normal border-b border-[#333] whitespace-nowrap">
                    <span className="hidden md:inline">{h}</span>
                    <span className="md:hidden">{STAT_HEADERS_SHORT[hi]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {STAT_KEYS.map((k, ki) => (
                  <td key={ki} className="text-[10px] md:text-[11px] px-1 md:px-2 py-1" style={{ color: weightColor(race.weights[k]) }}>
                    {race.weights[k]}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      {/* Кнопка записи — под таблицей */}
      {entryButton && (
        <div className="border-t border-[#1a1a2e] px-3 py-2">
          {entryButton}
        </div>
      )}

      {rewards && rewards.table.length > 0 && (
        <div className="border-t border-[#1a1a2e] px-3 py-2 bg-[#0a0a14]">
          <div className="text-[7px] text-[#ffdd00] mb-1">
            {rewards.label} <span className="text-[#888]">(при {rewards.count} игроках)</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {rewards.table.map((rw, i) => (
              <span key={`${rw.place}-${i}`} className="text-[7px] px-1.5 py-0.5 border border-[#333] bg-[#111] whitespace-nowrap">
                <span className="text-[#ffdd00]">{rw.place}</span>
                <span className="text-[#888]"> место:</span>
                {rw.money > 0 && <span className="text-[#00ff00]"> ${rw.money.toLocaleString()}</span>}
                {rw.points > 0 && <span className="text-[#00aaff]">{rw.money > 0 ? ' · ' : ' '}{rw.points} очк.</span>}
                {rw.prizes > 0 && <span className="text-[#aa44ff]"> · 🎁×{rw.prizes}</span>}
              </span>
            ))}
          </div>
          {rewards.note && <div className="text-[6px] text-[#888] mt-1">{rewards.note}</div>}
        </div>
      )}
    </div>
  );
}

export default RaceCenter;
