import { supabase } from './supabase';
import type { User } from '@supabase/supabase-js';

export function formatAuthError(message: string | undefined | null): string {
  const raw = (message || '').trim();
  const low = raw.toLowerCase();
  if (!raw) return 'Неизвестная ошибка авторизации';
  if (low.includes('invalid login credentials')) {
    return 'Неверный email или пароль. Проверьте раскладку, Caps Lock или нажмите «Забыли пароль?».';
  }
  if (low.includes('user already registered')) {
    return 'Этот email уже зарегистрирован. Нажмите «Войти» или «Забыли пароль?».';
  }
  if (low.includes('email not confirmed')) {
    return 'Email не подтверждён. Проверьте почту и папку «Спам».';
  }
  if (low.includes('password should be at least') || low.includes('weak password')) {
    return 'Пароль должен содержать минимум 6 символов.';
  }
  if (low.includes('unable to validate email') || low.includes('invalid email')) {
    return 'Некорректный формат email.';
  }
  if (low.includes('rate limit') || low.includes('too many requests') || low.includes('for security purposes')) {
    return 'Слишком много попыток. Подождите минуту и попробуйте снова.';
  }
  if (low.includes('same password') || low.includes('different from the old password')) {
    return 'Новый пароль должен отличаться от старого.';
  }
  return raw;
}

export async function signUp(email: string, password: string, username: string): Promise<{ user?: User; error?: string }> {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username } },
  });
  if (error) return { error: formatAuthError(error.message) };
  if (data.user && !data.session) {
    const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      return { error: 'Регистрация прошла, но нужно подтвердить email.' };
    }
    return { user: signInData.user ?? undefined };
  }
  return { user: data.user ?? undefined };
}

export async function signIn(email: string, password: string): Promise<{ user?: User; error?: string }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: formatAuthError(error.message) };
  return { user: data.user ?? undefined };
}

export async function resetPassword(email: string): Promise<{ error?: string }> {
  const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) return { error: formatAuthError(error.message) };
  return {};
}

export async function updateAccountPassword(newPassword: string): Promise<{ error?: string }> {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return { error: formatAuthError(error.message) };
  return {};
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

export function getUserName(user: User): string {
  return user.user_metadata?.username || user.email?.split('@')[0] || 'Player';
}

export function getUserTrophies(user: User | null | undefined): number {
  const n = Number(user?.user_metadata?.trophies);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function getUserRoomsCreated(user: User | null | undefined): number {
  const n = Number(user?.user_metadata?.rooms_created);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export const ADMIN_EMAILS = new Set([
  'lexeialexei@yandex.ru',
  'nikmaltcev98@gmail.com',
]);

export const ADMIN_USERNAMES = new Set([
  'ne_kit_kat',
  'kupava',
]);

export const ADMIN_BASE_ROOM_LIMIT = 10;

export function isAdminUser(user: User | null | undefined, playerUsername?: string | null): boolean {
  if (!user && !playerUsername) return false;
  const email = (user?.email || '').trim().toLowerCase();
  if (email.length > 0 && ADMIN_EMAILS.has(email)) return true;
  const metaName = (user?.user_metadata?.username || '').trim().toLowerCase();
  if (metaName.length > 0 && ADMIN_USERNAMES.has(metaName)) return true;
  const pName = (playerUsername || '').trim().toLowerCase();
  return pName.length > 0 && ADMIN_USERNAMES.has(pName);
}

// Обычным игрокам: 1 базовая возможность создать комнату + 1 за каждый кубок 🏆.
// Админам (по email): 10 базовых возможностей + 1 за каждый кубок 🏆.
export function getRemainingRoomCreations(user: User | null | undefined): number {
  if (!user) return 0;
  const base = isAdminUser(user) ? ADMIN_BASE_ROOM_LIMIT : 1;
  const allowed = base + getUserTrophies(user);
  const used = getUserRoomsCreated(user);
  return Math.max(0, allowed - used);
}

// Фиксирует создание комнаты в user_metadata (идемпотентно по roomId).
export async function consumeRoomCreationSlot(
  user: User,
  roomId: string,
): Promise<{ user: User; remaining: number }> {
  const existingIds: string[] = Array.isArray(user.user_metadata?.created_room_ids)
    ? user.user_metadata.created_room_ids.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  if (existingIds.includes(roomId)) {
    return { user, remaining: getRemainingRoomCreations(user) };
  }

  const nextUsed = getUserRoomsCreated(user) + 1;
  const nextIds = [...existingIds, roomId];

  const { data, error } = await supabase.auth.updateUser({
    data: {
      rooms_created: nextUsed,
      created_room_ids: nextIds,
    },
  });

  if (error || !data?.user) {
    const base = isAdminUser(user) ? ADMIN_BASE_ROOM_LIMIT : 1;
    return { user, remaining: Math.max(0, base + getUserTrophies(user) - nextUsed) };
  }

  return { user: data.user, remaining: getRemainingRoomCreations(data.user) };
}

// Возвращает потраченный слот создания комнаты, если игрок создал комнату случайно
// и закрыл её ещё на этапе лобби ожидания (WAITING) до старта партии.
export async function refundRoomCreationSlot(
  user: User,
  roomId: string,
): Promise<{ user: User; remaining: number }> {
  const existingIds: string[] = Array.isArray(user.user_metadata?.created_room_ids)
    ? user.user_metadata.created_room_ids.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  if (!existingIds.includes(roomId)) {
    return { user, remaining: getRemainingRoomCreations(user) };
  }

  const nextIds = existingIds.filter((id) => id !== roomId);
  const nextUsed = Math.max(0, getUserRoomsCreated(user) - 1);

  const { data, error } = await supabase.auth.updateUser({
    data: {
      rooms_created: nextUsed,
      created_room_ids: nextIds,
    },
  });

  if (error || !data?.user) {
    return { user, remaining: getRemainingRoomCreations(user) };
  }

  return { user: data.user, remaining: getRemainingRoomCreations(data.user) };
}

// Присуждение кубка за 1-е место в финале чемпионата.
// Хранится в user_metadata аккаунта (сохраняется между комнатами и новыми играми).
// Идемпотентно по roomId — повторный просмотр экрана финала не накрутит кубки.
export async function awardTrophy(
  user: User,
  roomId: string,
): Promise<{ user: User; awarded: boolean; trophies: number }> {
  const current = getUserTrophies(user);
  const existingIds: string[] = Array.isArray(user.user_metadata?.trophy_room_ids)
    ? user.user_metadata.trophy_room_ids.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  if (existingIds.includes(roomId)) {
    return { user, awarded: false, trophies: current };
  }

  const nextTrophies = current + 1;
  const nextIds = [...existingIds, roomId];

  const { data, error } = await supabase.auth.updateUser({
    data: {
      trophies: nextTrophies,
      trophy_room_ids: nextIds,
    },
  });

  if (error || !data?.user) {
    return { user, awarded: false, trophies: current };
  }

  return { user: data.user, awarded: true, trophies: nextTrophies };
}

export interface ActiveRoomSession {
  playerId: string;
  roomId: string;
  roomCode: string;
  status: 'WAITING' | 'PLAYING' | 'FINISHED';
  currentDay: number;
  currentYear: number;
  phase: string;
  isHost: boolean;
  money: number;
  points: number;
}

export async function findActiveSessions(authUid: string): Promise<ActiveRoomSession[]> {
  try {
    const { data: playerRows } = await supabase
      .from('room_players')
      .select('id, room_id, is_host, money, points')
      .eq('auth_uid', authUid);
    if (!playerRows || playerRows.length === 0) return [];

    const roomIds = Array.from(new Set(playerRows.map((p: any) => p.room_id).filter(Boolean)));
    if (roomIds.length === 0) return [];

    const { data: roomRows } = await supabase
      .from('rooms')
      .select('id, code, status, current_day, current_year, phase, created_at')
      .in('id', roomIds)
      .order('created_at', { ascending: false });
    if (!roomRows || roomRows.length === 0) return [];

    const byRoomId = new Map<string, any>();
    for (const p of playerRows) {
      if (!byRoomId.has(p.room_id)) byRoomId.set(p.room_id, p);
    }

    const sessions: ActiveRoomSession[] = [];
    for (const r of roomRows) {
      const p = byRoomId.get(r.id);
      if (!p) continue;
      sessions.push({
        playerId: p.id,
        roomId: r.id,
        roomCode: r.code || '????',
        status: (r.status || 'WAITING') as ActiveRoomSession['status'],
        currentDay: Number(r.current_day) || 1,
        currentYear: Number(r.current_year) || 1960,
        phase: r.phase || 'LOBBY',
        isHost: !!p.is_host,
        money: Number(p.money) || 0,
        points: Number(p.points) || 0,
      });
    }
    return sessions;
  } catch {
    return [];
  }
}

export async function findActiveSession(authUid: string): Promise<{ playerId: string; roomId: string } | null> {
  try {
    const { data } = await supabase
      .from('room_players')
      .select('id, room_id')
      .eq('auth_uid', authUid)
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const { data: room } = await supabase
      .from('rooms')
      .select('id, status')
      .eq('id', data.room_id)
      .maybeSingle();
    if (!room) return null;
    return { playerId: data.id, roomId: data.room_id };
  } catch {
    return null;
  }
}
