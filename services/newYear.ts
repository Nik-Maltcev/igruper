import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { isAdminUser } from './auth';
import { sendSystemMessage } from './multiplayer';

// 1. Новогодняя тема (ёлочки, шарики, гирлянда, снежок) — включена СРАЗУ ДЛЯ ВСЕХ!
export const NEW_YEAR_THEME_PUBLIC = true;

// 2. Мини-игра «Поймай Деда Мороза (+$500)» в Гараже:
// false — пока включено только для админов («Но ты сначала сам проверь в режиме админа»),
// true  — включено для всех игроков с реальным однократным начислением +$500 в БД.
export const SANTA_PUBLIC_LIVE = false;

export const SANTA_BONUS_AMOUNT = 500;
const SANTA_DAY_SENTINEL = -4;
const THEME_TOGGLE_KEY = 'igruper_ny_theme_enabled';

export function isNewYearThemeVisible(user: User | null): boolean {
  if (NEW_YEAR_THEME_PUBLIC) return true;
  return isAdminUser(user);
}

export function isSantaEventActiveForUser(user: User | null, playerUsername?: string | null): boolean {
  if (SANTA_PUBLIC_LIVE) return true;
  return isAdminUser(user, playerUsername);
}

export function isNewYearDecorEnabled(): boolean {
  try {
    return localStorage.getItem(THEME_TOGGLE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setNewYearDecorEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(THEME_TOGGLE_KEY, enabled ? '1' : '0');
  } catch {
    /* private mode */
  }
}

function santaRaceId(playerId: string): string {
  return `ny-santa:${playerId}`;
}

function adminPreviewCaughtKey(roomId: string, playerId: string): string {
  return `ny_santa_preview_caught_${roomId || 'local'}_${playerId || 'me'}`;
}

function missedDayKey(roomId: string, playerId: string): string {
  return `ny_santa_missed_day_${roomId || 'local'}_${playerId || 'me'}`;
}

export function wasSantaMissedOnDay(roomId: string, playerId: string, currentDay: number): boolean {
  try {
    return localStorage.getItem(missedDayKey(roomId, playerId)) === String(currentDay);
  } catch {
    return false;
  }
}

export function markSantaMissedOnDay(roomId: string, playerId: string, currentDay: number): void {
  try {
    localStorage.setItem(missedDayKey(roomId, playerId), String(currentDay));
  } catch {
    /* private mode */
  }
}

export function resetAdminSantaPreview(roomId: string, playerId: string): void {
  try {
    localStorage.removeItem(adminPreviewCaughtKey(roomId, playerId));
    localStorage.removeItem(missedDayKey(roomId, playerId));
  } catch {
    /* private mode */
  }
}

export async function hasCaughtSanta(roomId: string, playerId: string): Promise<boolean> {
  if (!SANTA_PUBLIC_LIVE) {
    try {
      return localStorage.getItem(adminPreviewCaughtKey(roomId, playerId)) === '1';
    } catch {
      return false;
    }
  }
  if (!roomId || !playerId) return true;
  const { data } = await supabase
    .from('race_day_results')
    .select('id')
    .eq('room_id', roomId)
    .eq('day', SANTA_DAY_SENTINEL)
    .eq('race_id', santaRaceId(playerId))
    .limit(1);
  return Array.isArray(data) && data.length > 0;
}

export async function claimSantaCatch(
  roomId: string,
  playerId: string,
  username: string,
): Promise<{ awarded: boolean; testMode: boolean }> {
  if (!SANTA_PUBLIC_LIVE || roomId === 'tutorial-room') {
    try {
      localStorage.setItem(adminPreviewCaughtKey(roomId, playerId), '1');
    } catch {
      /* private mode */
    }
    return { awarded: true, testMode: true };
  }

  if (!roomId || !playerId) return { awarded: false, testMode: false };

  const already = await hasCaughtSanta(roomId, playerId);
  if (already) return { awarded: false, testMode: false };

  const { error: insErr } = await supabase.from('race_day_results').insert({
    room_id: roomId,
    day: SANTA_DAY_SENTINEL,
    race_id: santaRaceId(playerId),
    race_name: 'Новогодний Дед Мороз',
    results: [{ playerId, username, bonus: SANTA_BONUS_AMOUNT, caughtAt: new Date().toISOString() }],
    weather: 'SUNNY',
  });
  if (insErr) return { awarded: false, testMode: false };

  const { data: freshPlayer } = await supabase
    .from('room_players')
    .select('money')
    .eq('id', playerId)
    .single();
  if (freshPlayer) {
    await supabase
      .from('room_players')
      .update({ money: (freshPlayer.money || 0) + SANTA_BONUS_AMOUNT })
      .eq('id', playerId);
  }

  await sendSystemMessage(
    roomId,
    `🎅 ${username} поймал Деда Мороза в гараже и получил новогодний бонус +$${SANTA_BONUS_AMOUNT}!`,
  ).catch(() => {});

  return { awarded: true, testMode: false };
}
