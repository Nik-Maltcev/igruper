import { supabase } from './supabase';
import { Car, ClaimedAchievement, RoomPlayer } from '../types';
import { getEffectiveStats } from './gameEngine';
import { fetchPlayer, sendSystemMessage, updatePlayerState } from './multiplayer';

export const ACHIEVEMENT_REWARD = 10000;

// Храним полученные достижения в race_day_results с day = -2 (трейды = -1, гонки >= 1),
// а счётчик серии последних мест для «Опоздун» — с day = -3. Никаких SQL-миграций не требуется.
const ACH_DAY_SENTINEL = -2;
const LAST_PLACE_DAY_SENTINEL = -3;

const CLASS_PART_LIMITS: Record<string, number> = {
  A: 16,
  B: 14,
  C: 12,
  D: 10,
  E: 8,
  R: 6,
  S: 4,
};

export interface AchievementDef {
  id: string;
  num: number;
  title: string;
  icon: string;
  description: string;
  checkPlayer?: (player: Pick<RoomPlayer, 'garage' | 'storage'>) => boolean;
}

function hasBrand(car: Car, newName: string, oldName: string): boolean {
  const n = (car.name || '').toLowerCase();
  return n.includes(newName.toLowerCase()) || n.includes(oldName.toLowerCase());
}

function getCarEpoch(car: Car): number | null {
  if (car.epoch !== undefined && car.epoch !== null) return car.epoch;
  if (car.year) {
    if (car.year >= 1960 && car.year < 1970) return 60;
    if (car.year >= 1970 && car.year < 1980) return 70;
    if (car.year >= 1980 && car.year < 1990) return 80;
    if (car.year >= 1990 && car.year < 2000) return 90;
    if (car.year >= 2000 && car.year < 2010) return 0;
    if (car.year >= 2010 && car.year < 2020) return 10;
    if (car.year >= 2020) return 20;
  }
  return null;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'french_tickler',
    num: 1,
    title: 'Французский Щекотальщик',
    icon: '🇫🇷',
    description: 'В гараже имеется не менее двух Diamant и двух Traxion.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => hasBrand(c, 'diamant', 'renault')).length >= 2 &&
      garage.filter(c => hasBrand(c, 'traxion', 'citroen')).length >= 2,
  },
  {
    id: 'oldtimer',
    num: 2,
    title: 'Олдтаймер',
    icon: '🕰️',
    description: 'В гараже не менее 4 машин эпохи 60-ых, 4 машин эпохи 70-ых и 4 машин эпохи 80-ых.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => getCarEpoch(c) === 60).length >= 4 &&
      garage.filter(c => getCarEpoch(c) === 70).length >= 4 &&
      garage.filter(c => getCarEpoch(c) === 80).length >= 4,
  },
  {
    id: 'burger_king',
    num: 3,
    title: 'БургерКинг',
    icon: '🍔',
    description: 'В гараже имеется не менее двух Detroit и двух Dorf.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => hasBrand(c, 'detroit', 'chevrolet')).length >= 2 &&
      garage.filter(c => hasBrand(c, 'dorf', 'ford')).length >= 2,
  },
  {
    id: 'pasta_gourmet',
    num: 4,
    title: 'Изысканный макаронник',
    icon: '🍝',
    description: 'В гараже имеется не менее двух Santagata и двух Maranello.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => hasBrand(c, 'santagata', 'lamborghini')).length >= 2 &&
      garage.filter(c => hasBrand(c, 'maranello', 'ferrari')).length >= 2,
  },
  {
    id: 'burger_kafer',
    num: 5,
    title: 'BurgerKäfer',
    icon: '🇩🇪',
    description: 'В гараже имеется не менее двух Korse и двух Bimmer.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => hasBrand(c, 'korse', 'porsche')).length >= 2 &&
      garage.filter(c => hasBrand(c, 'bimmer', 'bmw')).length >= 2,
  },
  {
    id: 'latecomer',
    num: 6,
    title: 'Опоздун',
    icon: '🐢',
    description: 'Занимаешь три раза подряд последнее место в турнирной таблице по итогам этапа.',
    // Проверяется хостом в конце этапа (recordLastPlaceAndCheckLatecomer)
  },
  {
    id: 'to_the_brim',
    num: 7,
    title: 'До отвала',
    icon: '⚙️',
    description: 'На трёх (или более) машинах в гараже лимит установленных деталей полностью исчерпан.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => {
        const limit = CLASS_PART_LIMITS[(c.carClass || 'A').toUpperCase()] ?? 16;
        return (c.installedParts?.length || 0) >= limit;
      }).length >= 3,
  },
  {
    id: 'collector',
    num: 8,
    title: 'Коллекционер',
    icon: '👑',
    description: 'В гараже есть автомобили всех классов (A, B, C, D, E, R, S).',
    checkPlayer: ({ garage }) => {
      const classes = new Set(garage.map(c => (c.carClass || '').toUpperCase()));
      return ['A', 'B', 'C', 'D', 'E', 'R', 'S'].every(cl => classes.has(cl));
    },
  },
  {
    id: 'speed_demon',
    num: 9,
    title: 'Скорострел',
    icon: '⚡',
    description: 'Скорость трёх (или более) машин в гараже превышает 300 км/ч.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => getEffectiveStats(c).topSpeed > 300).length >= 3,
  },
  {
    id: 'batya',
    num: 10,
    title: 'Батя',
    icon: '🚙',
    description: 'В гараже имеется не менее пяти внедорожников.',
    checkPlayer: ({ garage }) =>
      garage.filter(c => c.tags?.some(t => t.toLowerCase().includes('внедорожник'))).length >= 5,
  },
  {
    id: 'mechanic',
    num: 11,
    title: 'Механик',
    icon: '🔧',
    description: 'На складе в наличии не менее пяти деталей.',
    checkPlayer: ({ storage }) =>
      (storage || []).filter(item => item && !('type' in item)).length >= 5,
  },
];

function rowToClaimed(row: any): ClaimedAchievement | null {
  const r = row?.results;
  if (!r || typeof r !== 'object' || Array.isArray(r) || !r.achievementId) return null;
  return {
    id: row.id,
    achievementId: r.achievementId,
    title: r.title || '',
    description: r.description || '',
    winnerId: r.winnerId,
    winnerName: r.winnerName || 'Игрок',
    reward: Number(r.reward) || ACHIEVEMENT_REWARD,
    claimedAt: row.created_at || r.claimedAt || new Date().toISOString(),
  };
}

export async function fetchClaimedAchievements(roomId: string): Promise<ClaimedAchievement[]> {
  const { data, error } = await supabase
    .from('race_day_results')
    .select('id, results, created_at')
    .eq('room_id', roomId)
    .eq('day', ACH_DAY_SENTINEL)
    .order('created_at', { ascending: true });

  if (error || !data) return [];
  // Дедупликация по achievementId (оставляем самую первую запись)
  const seen = new Set<string>();
  const list: ClaimedAchievement[] = [];
  for (const row of data) {
    const item = rowToClaimed(row);
    if (!item || seen.has(item.achievementId)) continue;
    seen.add(item.achievementId);
    list.push(item);
  }
  return list;
}

// Защита от повторного срабатывания в одной вкладке
const inFlightClaims = new Set<string>();

export async function claimAchievement(
  roomId: string,
  player: Pick<RoomPlayer, 'id' | 'username'>,
  def: AchievementDef,
): Promise<ClaimedAchievement | null> {
  const lockKey = `${roomId}:${def.id}`;
  if (inFlightClaims.has(lockKey)) return null;
  inFlightClaims.add(lockKey);

  try {
    const raceId = `ach-${def.id}`;
    // 1. Проверяем, не получено ли уже достижение кем-то в этой комнате
    const { data: existing } = await supabase
      .from('race_day_results')
      .select('id')
      .eq('room_id', roomId)
      .eq('day', ACH_DAY_SENTINEL)
      .eq('race_id', raceId)
      .limit(1);

    if (existing && existing.length > 0) return null;

    // 2. Вставляем запись о получении
    const payload = {
      achievementId: def.id,
      title: def.title,
      description: def.description,
      winnerId: player.id,
      winnerName: player.username,
      reward: ACHIEVEMENT_REWARD,
      claimedAt: new Date().toISOString(),
    };

    const { data: inserted, error: insErr } = await supabase
      .from('race_day_results')
      .insert({
        room_id: roomId,
        day: ACH_DAY_SENTINEL,
        race_id: raceId,
        race_name: `ACHIEVEMENT:${def.id}`,
        results: payload,
        weather: 'SUNNY',
      })
      .select('id, results, created_at')
      .single();

    if (insErr || !inserted) return null;

    // 3. Гонка-проверка: убеждаемся, что именно наша запись самая первая по времени
    const { data: allRows } = await supabase
      .from('race_day_results')
      .select('id, created_at')
      .eq('room_id', roomId)
      .eq('day', ACH_DAY_SENTINEL)
      .eq('race_id', raceId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    if (allRows && allRows.length > 0 && allRows[0].id !== inserted.id) {
      // Кто-то успел на миллисекунду раньше — удаляем наш дубль и не начисляем
      await supabase.from('race_day_results').delete().eq('id', inserted.id);
      return null;
    }

    // 4. Начисляем $10 000 по свежему балансу из БД
    const fresh = await fetchPlayer(player.id);
    if (fresh) {
      await updatePlayerState(player.id, { money: fresh.money + ACHIEVEMENT_REWARD });
    }

    await sendSystemMessage(
      roomId,
      `🏆 ДОСТИЖЕНИЕ! ${player.username} первым получил «${def.title}» (+$${ACHIEVEMENT_REWARD.toLocaleString()})!`,
    );

    return rowToClaimed(inserted);
  } finally {
    inFlightClaims.delete(lockKey);
  }
}

export async function checkAndClaimPlayerAchievements(
  roomId: string,
  player: RoomPlayer,
  alreadyClaimed: ClaimedAchievement[],
): Promise<ClaimedAchievement[]> {
  const claimedSet = new Set(alreadyClaimed.map(a => a.achievementId));
  const newlyClaimed: ClaimedAchievement[] = [];

  for (const def of ACHIEVEMENTS) {
    if (claimedSet.has(def.id) || !def.checkPlayer) continue;
    if (def.checkPlayer(player)) {
      const rec = await claimAchievement(roomId, player, def);
      if (rec) {
        newlyClaimed.push(rec);
        claimedSet.add(def.id);
      }
    }
  }
  return newlyClaimed;
}

// Вызывается хостом в конце каждого этапа (день 10): ведёт серию последних мест для «Опоздун» (3 подряд).
export async function recordLastPlaceAndCheckLatecomer(
  roomId: string,
  lastPlayer: Pick<RoomPlayer, 'id' | 'username'>,
): Promise<ClaimedAchievement | null> {
  const { data: rows } = await supabase
    .from('race_day_results')
    .select('id, results')
    .eq('room_id', roomId)
    .eq('day', LAST_PLACE_DAY_SENTINEL)
    .eq('race_id', 'last-place-streak')
    .limit(1);

  const prev = rows?.[0]?.results as { playerId?: string; streak?: number } | undefined;
  const nextStreak = prev?.playerId === lastPlayer.id ? (prev.streak || 0) + 1 : 1;
  const nextPayload = { playerId: lastPlayer.id, streak: nextStreak };

  if (rows && rows.length > 0) {
    await supabase
      .from('race_day_results')
      .update({ results: nextPayload })
      .eq('id', rows[0].id);
  } else {
    await supabase.from('race_day_results').insert({
      room_id: roomId,
      day: LAST_PLACE_DAY_SENTINEL,
      race_id: 'last-place-streak',
      race_name: 'LAST_PLACE_STREAK',
      results: nextPayload,
      weather: 'SUNNY',
    });
  }

  if (nextStreak >= 3) {
    const def = ACHIEVEMENTS.find(a => a.id === 'latecomer');
    if (def) {
      return claimAchievement(roomId, lastPlayer, def);
    }
  }
  return null;
}
