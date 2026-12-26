import { supabase } from './supabase';
import { Room, RoomPlayer, RoomPhase, ChatMessage, Car, Part, RaceEntry, PrizeDiscount, PendingRewards, FinalStanding } from '../types';
import { AVAILABLE_CARS, FINAL_YEAR, LAST_RACE_YEAR, getEffectivePlayerCount } from '../constants';
import { getPartBaseName } from './prizeService';

// --- Генерация кода комнаты ---
export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без O,0,1,I для читаемости
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// --- Стартовые машины (3 дешёвых из эпохи 1960) ---
export function getStarterCars(): Car[] {
  const pool = AVAILABLE_CARS
    .filter((c: any) => c.year && c.year <= 1960)
    .sort((a: any, b: any) => a.price - b.price);
  // Берём 3 самых дешёвых из разных дилеров если возможно
  const picked: Car[] = [];
  const usedDealers = new Set<string>();
  for (const car of pool) {
    if (picked.length >= 3) break;
    if (!usedDealers.has(car.dealer || '')) {
      picked.push({ ...car, id: `starter-${Date.now()}-${picked.length}`, originalId: car.id, installedParts: [], purchaseDay: 1 });
      usedDealers.add(car.dealer || '');
    }
  }
  // Если не хватило из разных дилеров — добираем
  for (const car of pool) {
    if (picked.length >= 3) break;
    if (!picked.find(p => p.originalId === car.id)) {
      picked.push({ ...car, id: `starter-${Date.now()}-${picked.length}`, originalId: car.id, installedParts: [], purchaseDay: 1 });
    }
  }
  return picked;
}

// --- CRUD комнат ---
export async function createRoom(username: string, authUid?: string): Promise<{ room: Room; playerId: string } | { error: string }> {
  const code = generateRoomCode();
  const playerId = crypto.randomUUID();
  const starterCars = getStarterCars();

  const { data: room, error: roomErr } = await supabase
    .from('rooms')
    .insert({ code, status: 'WAITING', host_id: playerId, max_players: 8 })
    .select()
    .single();

  if (roomErr || !room) return { error: roomErr?.message || 'Ошибка создания комнаты' };

  const playerRow: any = {
    id: playerId,
    room_id: room.id,
    username,
    is_host: true,
    money: 15000,
    garage: starterCars,
    storage: [],
    shop_visits: {},
  };
  if (authUid) playerRow.auth_uid = authUid;

  const { error: playerErr } = await supabase
    .from('room_players')
    .insert(playerRow);

  if (playerErr) return { error: playerErr.message };

  // Системное сообщение
  await sendSystemMessage(room.id, `${username} создал комнату`);

  return { room: room as Room, playerId };
}

export async function joinRoom(code: string, username: string, authUid?: string): Promise<{ room: Room; playerId: string } | { error: string }> {
  const upperCode = code.toUpperCase();
  let room: any = null;
  let currentPlayers: any[] | null = null;

  // Безопасный поиск комнаты по коду через RPC (работает при включённом строгом RLS на rooms,
  // где обычный SELECT * скрывает чужие комнаты). Если SQL-миграция ещё не применена — фоллбэк на прямой запрос.
  if (typeof (supabase as any).rpc === 'function') {
    try {
      const rpcRes = await (supabase as any).rpc('find_room_by_code', { p_code: upperCode });
      if (rpcRes && !rpcRes.error && rpcRes.data) {
        if (rpcRes.data.not_found) {
          return { error: 'Комната не найдена' };
        }
        if (rpcRes.data.room) {
          room = rpcRes.data.room;
          currentPlayers = Array.isArray(rpcRes.data.players) ? rpcRes.data.players : [];
        }
      }
    } catch {
      // Фоллбэк ниже
    }
  }

  if (!room) {
    const { data: directRoom, error: findErr } = await supabase
      .from('rooms')
      .select('*')
      .eq('code', upperCode)
      .single();

    if (findErr || !directRoom) return { error: 'Комната не найдена' };
    room = directRoom;
  }

  if (currentPlayers === null) {
    // Один запрос вместо 3 последовательных: получаем всех игроков комнаты (макс. 8 строк)
    const { data: roomPlayers } = await supabase
      .from('room_players')
      .select('id, username, auth_uid')
      .eq('room_id', room.id);

    currentPlayers = roomPlayers || [];
  }

  // Если игрок с таким auth_uid уже в этой комнате (и в WAITING, и в PLAYING) — просто переподключаем без дубля
  if (authUid) {
    const existingByAuth = currentPlayers.find((p: any) => p.auth_uid === authUid);
    if (existingByAuth) {
      return { room: room as Room, playerId: existingByAuth.id };
    }
  }

  // Если игра уже началась — проверяем фоллбэк по нику (переподключение)
  if (room.status !== 'WAITING') {
    const existing = currentPlayers.find((p: any) => p.username === username);
    if (existing) {
      // Привязываем auth_uid если его не было
      if (authUid && !existing.auth_uid) {
        supabase.from('room_players').update({ auth_uid: authUid }).eq('id', existing.id).then(() => {});
      }
      return { room: room as Room, playerId: existing.id };
    }
    return { error: 'Игра уже началась. Новые игроки не принимаются.' };
  }

  // Проверяем количество игроков
  if (currentPlayers.length >= room.max_players) {
    return { error: `Комната полна (${currentPlayers.length}/${room.max_players})` };
  }

  // Проверяем уникальность никнейма
  if (currentPlayers.some((p: any) => p.username === username)) {
    return { error: 'Никнейм уже занят в этой комнате' };
  }

  const playerId = crypto.randomUUID();
  const starterCars = getStarterCars();

  const playerRow: any = {
    id: playerId,
    room_id: room.id,
    username,
    is_host: false,
    money: 15000,
    garage: starterCars,
    storage: [],
    shop_visits: {},
  };
  if (authUid) playerRow.auth_uid = authUid;

  const { error: joinErr } = await supabase
    .from('room_players')
    .insert(playerRow);

  if (joinErr) return { error: joinErr.message };

  // Фоновая страховка от дубля при гонке и системное сообщение — не тормозят вход игрока
  if (authUid) {
    supabase
      .from('room_players')
      .select('id')
      .eq('room_id', room.id)
      .eq('auth_uid', authUid)
      .then(({ data: sameAuthRows }) => {
        if (sameAuthRows && sameAuthRows.length > 1) {
          for (const row of sameAuthRows.slice(1)) {
            if (row.id !== playerId) {
              supabase.from('room_players').delete().eq('id', row.id).then(() => {});
            }
          }
        }
      });
  }

  sendSystemMessage(room.id, `${username} присоединился`).catch(() => {});

  return { room: room as Room, playerId };
}

// --- Получение игроков ---
export async function fetchPlayers(roomId: string): Promise<RoomPlayer[]> {
  const { data } = await supabase
    .from('room_players')
    .select('*')
    .eq('room_id', roomId)
  return (data || []) as RoomPlayer[];
}

// --- Выход из комнаты ---
export async function leaveRoom(roomId: string, playerId: string) {
  // 1. Отправляем сообщение в чат
  const { data: player } = await supabase.from('room_players').select('username, is_host').eq('id', playerId).single();
  if (player) {
    await sendSystemMessage(roomId, `${player.username} покинул игру`);
  }
  // 2. Удаляем игрока
  await supabase.from('room_players').delete().eq('id', playerId);

  // 3. Если вышел хост: если ещё остались игроки — передаём права хоста следующему;
  // если никого не осталось — удаляем осиротевшую пустую комнату.
  if (player?.is_host) {
    // ВАЖНО: при включённом RLS после удаления своей строки из room_players мы остаёмся
    // видимы для rooms только если являемся creator_auth_uid; удаляем пустую комнату чисто.
    const remaining = await fetchPlayers(roomId);
    if (remaining.length > 0) {
      const nextHost = remaining[0];
      await supabase.from('room_players').update({ is_host: true }).eq('id', nextHost.id);
      await supabase.from('rooms').update({ host_id: nextHost.id }).eq('id', roomId);
      await sendSystemMessage(roomId, `👑 Новым хостом комнаты стал ${nextHost.username}`);
    } else {
      await supabase.from('chat_messages').delete().eq('room_id', roomId);
      await supabase.from('rooms').delete().eq('id', roomId);
    }
  }
}

// Сколько автосалонов доступно игроку на текущем этапе по его рейтингу и актуальному числу игроков.
// Если игроков стало меньше 3 (например, 3 → 2), действуют правила для 3 игроков.
export function getAllowedDealersCount(
  players: (Pick<RoomPlayer, 'id' | 'points'> & { pending_rewards?: { points?: number } | null })[],
  playerId: string,
): number {
  if (players.length === 0) return 4;
  const effPoints = (p: Pick<RoomPlayer, 'points'> & { pending_rewards?: { points?: number } | null }) =>
    (p.points || 0) + (p.pending_rewards?.points || 0);
  // Первый автосалон 1960 года после квалификации: баллов ещё ни у кого нет,
  // поэтому всем игрокам доступны все 4 автосалона (АЛЬФА, БЕТА, ГАММА, ДЕЛЬТА).
  if (players.every(p => effPoints(p) === 0)) return 4;
  const sorted = [...players].sort((a, b) => effPoints(b) - effPoints(a));
  const myRank = sorted.findIndex(p => p.id === playerId) + 1;
  if (myRank === 0) return 4;
  const total = getEffectivePlayerCount(players.length);

  if (total === 3) {
    if (myRank === 1) return 1;
    if (myRank === 2) return 2;
    return 3;
  }
  if (total === 4 || total === 5) {
    if (myRank === 1) return 1;
    if (myRank === 2) return 2;
    if (myRank === 3) return 3;
    return 4;
  }
  if (total === 6) {
    if (myRank <= 2) return 1;
    if (myRank === 3) return 2;
    if (myRank === 4) return 3;
    return 4;
  }
  if (total === 7) {
    if (myRank <= 2) return 1;
    if (myRank <= 4) return 2;
    if (myRank === 5) return 3;
    return 4;
  }
  // total >= 8
  if (myRank <= 2) return 1;
  if (myRank <= 4) return 2;
  if (myRank <= 6) return 3;
  return 4;
}

// --- Обновление гаража игрока ---
export async function updatePlayerGarage(playerId: string, garage: Car[], money: number) {
  await supabase
    .from('room_players')
    .update({ garage, money })
    .eq('id', playerId);
}

// --- Обновление полного состояния игрока ---
export async function updatePlayerState(playerId: string, updates: {
  garage?: Car[];
  storage?: (Part | PrizeDiscount)[];
  money?: number;
  shop_visits?: Record<string, string>;
  points?: number;
  pending_rewards?: PendingRewards | null;
}) {
  await supabase
    .from('room_players')
    .update(updates)
    .eq('id', playerId);
}

// --- Покупка детали (магазин → машина) ---
export async function buyPart(player: RoomPlayer, carId: string, part: Part): Promise<{ error?: string }> {
  if (player.money < part.price) return { error: 'Недостаточно денег' };
  const garage = [...player.garage];
  const carIdx = garage.findIndex(c => c.id === carId);
  if (carIdx === -1) return { error: 'Машина не найдена' };

  const partBase = getPartBaseName(part.name);
  if (garage[carIdx].installedParts.some(p => getPartBaseName(p.name) === partBase)) {
    return { error: 'Такая деталь уже установлена на эту машину' };
  }

  const car = { ...garage[carIdx], installedParts: [...garage[carIdx].installedParts, part] };
  garage[carIdx] = car;

  const shopVisits = { ...player.shop_visits };
  if (part.brand) shopVisits[carId] = part.brand;

  await updatePlayerState(player.id, {
    garage,
    money: player.money - part.price,
    shop_visits: shopVisits,
  });
  return {};
}

// --- Покупка машины (автосалон) ---
export async function buyCar(player: RoomPlayer, car: Car, roomId: string, currentDay?: number): Promise<{ error?: string }> {
  if (player.money < car.price) return { error: 'Недостаточно денег' };

  // Остаток в салоне: покупок этой модели в комнате не может быть больше наличия.
  // Наличие задаётся редкостью (см. QUANTITY_BY_RARITY в constants.ts)
  const { count: boughtCount } = await supabase
    .from('purchase_log')
    .select('*', { count: 'exact', head: true })
    .eq('room_id', roomId)
    .eq('car_original_id', car.id);
  if ((boughtCount || 0) >= (car.quantity || 1)) {
    return { error: 'Этих машинок больше нет в салоне' };
  }

  const newCar: Car = { ...car, id: `my-${Date.now()}`, originalId: car.id, installedParts: [], ...(currentDay ? { purchaseDay: currentDay } : {}) };
  const garage = [...player.garage, newCar];

  await updatePlayerState(player.id, {
    garage,
    money: player.money - car.price,
  });

  await logCarPurchase(roomId, player.id, car.id);
  // Record dealer visit
  if (car.dealer) {
    const sv = { ...player.shop_visits, [`DEALER_${car.dealer}`]: 'visited' };
    await supabase.from('room_players').update({ shop_visits: sv }).eq('id', player.id);
  }
  return {};
}

// --- Турниры ---
export async function joinTournament(player: RoomPlayer, carId: string, room: Room): Promise<{ error?: string }> {
  // Запись только во вторник (день первого участка): машина обязана пройти все 3 участка,
  // в четверг и субботу составы турнира уже не меняются
  if (!room.current_day || getScheduleDay(room.current_day).dayNum !== 5) {
    return { error: 'Запись на турнир доступна только во вторник' };
  }

  const carIndex = player.garage.findIndex(c => c.id === carId);
  if (carIndex === -1) return { error: 'Машина не найдена' };

  const car = player.garage[carIndex];
  if (!car.tags?.some(t => t.toLowerCase() === 'автоспорт')) return { error: 'Для турнира нужна машина с меткой АВТОСПОРТ' };
  if (car.lockedForTournament) return { error: 'Машина уже отправлена на турнир' };

  // 1. Блокируем машину в гараже
  const newGarage = [...player.garage];
  newGarage[carIndex] = { ...car, lockedForTournament: true };
  await updatePlayerState(player.id, { garage: newGarage });

  // 2. Добавляем в стейт комнаты
  const currentState = room.tournament_state || {
    tournamentName: 'Неизвестный Турнир',
    entries: [],
    completedSections: 0
  };

  const newEntries = [...currentState.entries];
  const existingIdx = newEntries.findIndex(e => e.playerId === player.id);
  if (existingIdx >= 0) {
    newEntries[existingIdx] = { playerId: player.id, carId, sectionTimes: [], totalTime: 0 };
  } else {
    newEntries.push({ playerId: player.id, carId, sectionTimes: [], totalTime: 0 });
  }

  const newState = { ...currentState, entries: newEntries };
  // Используем raw supabase update, потому что updateRoomPhase только для простых полей
  await updateRoomState(room.id, { tournament_state: newState });

  return {};
}

// --- Снять деталь с машины (удалить) ---
export async function removePart(player: RoomPlayer, carId: string, partIndex: number): Promise<void> {
  const garage = [...player.garage];
  const carIdx = garage.findIndex(c => c.id === carId);
  if (carIdx === -1) return;

  const car = { ...garage[carIdx] };
  car.installedParts = car.installedParts.filter((_: any, i: number) => i !== partIndex);
  garage[carIdx] = car;

  await updatePlayerState(player.id, { garage });
}

// --- Снять деталь с машины → на склад ---
export async function removePartToStorage(player: RoomPlayer, carId: string, partIndex: number): Promise<void> {
  const garage = [...player.garage];
  const carIdx = garage.findIndex(c => c.id === carId);
  if (carIdx === -1) return;

  const car = { ...garage[carIdx] };
  const part = car.installedParts[partIndex];
  car.installedParts = car.installedParts.filter((_: any, i: number) => i !== partIndex);
  garage[carIdx] = car;

  const storage = [...(player.storage || []), part];

  await updatePlayerState(player.id, { garage, storage });
}

// --- Установить деталь со склада на машину ---
export async function installFromStorage(player: RoomPlayer, carId: string, storageIndex: number): Promise<void> {
  const storage = [...(player.storage || [])];
  const part = storage[storageIndex];
  if (!part) return;
  // На машину устанавливаются только детали: скидки тратятся в автосалоне,
  // денежные призы на склад не попадают
  if ('type' in part) return;

  const garage = [...player.garage];
  const carIdx = garage.findIndex(c => c.id === carId);
  if (carIdx === -1) return;

  const partBase = getPartBaseName(part.name);
  if (garage[carIdx].installedParts.some(p => getPartBaseName(p.name) === partBase)) return;
  // Пререквизит и занятость слота — те же правила, что в магазине:
  // турбина/компрессор ставятся только при наличии интеркулера.
  // Призовые детали попадают на склад в обход магазинной проверки,
  // поэтому ограничение дублируется здесь
  if (part.slot && garage[carIdx].installedParts.some(p => p.slot === part.slot)) return;
  if (part.requires && !garage[carIdx].installedParts.some(p => p.slot === part.requires)) return;

  storage.splice(storageIndex, 1);

  const car = { ...garage[carIdx], installedParts: [...garage[carIdx].installedParts, part] };
  garage[carIdx] = car;

  await updatePlayerState(player.id, { garage, storage });
}

// --- Списание скидок автосалона после покупки ---
// Покупка применяет ВСЕ скидки этого салона (шт × 15%, до 100%) — значит,
// и списаться должны все применённые. Возвращает новый склад, исходный не меняет.
export function consumeDiscounts(player: RoomPlayer, dealerId: string, count: number): (Part | PrizeDiscount)[] {
  const storage = [...(player.storage || [])];
  let left = Math.max(0, count);
  // Идём с конца, чтобы splice не сбивал индексы
  for (let i = storage.length - 1; i >= 0 && left > 0; i--) {
    const item = storage[i] as any;
    if (item && item.type === 'discount' && item.dealer === dealerId) {
      storage.splice(i, 1);
      left--;
    }
  }
  return storage;
}

// Списывает применённые скидки по СВЕЖИМ данным из БД (read-modify-write):
// снапшот игрока в интерфейсе может отставать от базы (realtime-задержка),
// и тогда часть применённых скидок осталась бы на складе
export async function consumeDiscountsForPlayer(playerId: string, dealerId: string, count: number): Promise<boolean> {
  const fresh = await fetchPlayer(playerId);
  if (!fresh) return false;
  const storage = consumeDiscounts(fresh, dealerId, count);
  if (storage.length === (fresh.storage || []).length) return false;
  await updatePlayerState(playerId, { storage });
  return true;
}

// --- Сброс визитов в магазины (при смене дня) ---
export async function resetShopVisits(playerId: string): Promise<void> {
  await updatePlayerState(playerId, { shop_visits: {} });
}

// --- Получить данные текущего игрока ---
export async function fetchPlayer(playerId: string): Promise<RoomPlayer | null> {
  const { data } = await supabase
    .from('room_players')
    .select('*')
    .eq('id', playerId)
    .single();
  return data as RoomPlayer | null;
}

// --- Обновление полей комнаты (без сброса таймера) ---
export async function updateRoomState(roomId: string, updates: Partial<Room>) {
  await supabase.from('rooms').update(updates).eq('id', roomId);
}

// --- Смена фазы ---
export async function updateRoomPhase(roomId: string, phase: RoomPhase, extras?: Partial<Room>) {
  await supabase
    .from('rooms')
    .update({ phase, day_started_at: new Date().toISOString(), ...extras })
    .eq('id', roomId);
}

// --- Старт игры (хост) ---
export async function startGame(roomId: string) {
  await supabase
    .from('rooms')
    .update({
      status: 'PLAYING',
      phase: 'TUNING',
      current_day: 1,
      current_year: 1960,
      day_started_at: new Date().toISOString(),
      week_started_at: new Date().toISOString(),
    })
    .eq('id', roomId);

  await sendSystemMessage(roomId, 'Игра началась! Эпоха 1960. Тюнинг до 22:00.');
}

// --- Чат ---
export async function sendChatMessage(roomId: string, playerId: string, username: string, message: string) {
  await supabase
    .from('chat_messages')
    .insert({ room_id: roomId, player_id: playerId, username, message, type: 'user' });
}

export async function sendSystemMessage(roomId: string, message: string) {
  await supabase
    .from('chat_messages')
    .insert({ room_id: roomId, player_id: null, username: 'СИСТЕМА', message, type: 'system' });
}

export interface FetchChatOptions {
  /** Загрузить только новые сообщения начиная с указанного created_at */
  after?: string;
  /** Загрузить более старую историю строго раньше указанного created_at */
  before?: string;
  limit?: number;
}

export async function fetchChatMessages(
  roomId: string,
  limitOrOpts: number | FetchChatOptions = 100,
): Promise<ChatMessage[]> {
  const opts: FetchChatOptions =
    typeof limitOrOpts === 'number' ? { limit: limitOrOpts } : limitOrOpts;
  const limit = opts.limit ?? 100;

  let q: any = supabase
    .from('chat_messages')
    .select('*')
    .eq('room_id', roomId);

  if (opts.after) {
    const { data, error } = await q
      .gte('created_at', opts.after)
      .order('created_at', { ascending: true })
      .limit(limit);
    if (error) throw error;
    return (data || []) as ChatMessage[];
  }

  if (opts.before) {
    q = q.lt('created_at', opts.before);
  }

  const { data, error } = await q
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    throw error;
  }
  return ((data || []) as ChatMessage[]).slice().reverse();
}

// --- Race entries ---
export async function submitRaceEntry(roomId: string, playerId: string, raceId: string, carId: string, day: number) {
  // Удаляем старую заявку на эту гонку если есть
  await supabase
    .from('race_entries')
    .delete()
    .eq('room_id', roomId)
    .eq('player_id', playerId)
    .eq('race_id', raceId)
    .eq('day', day);

  const { error } = await supabase
    .from('race_entries')
    .insert({ room_id: roomId, player_id: playerId, race_id: raceId, car_id: carId, day });

  if (error) {
    console.error('Supabase insert error in submitRaceEntry:', error);
    throw new Error(error.message);
  }
}

export async function fetchRaceEntries(roomId: string, day: number): Promise<RaceEntry[]> {
  const { data, error } = await supabase
    .from('race_entries')
    .select('*')
    .eq('room_id', roomId)
    .eq('day', day);
    
  if (error) {
    console.error('Supabase fetch error in fetchRaceEntries:', error);
  }
  return (data || []) as RaceEntry[];
}

// --- Результаты гоночного дня ---
export async function saveRaceDayResults(roomId: string, day: number, raceId: string, raceName: string, results: any, weather: string) {
  await supabase
    .from('race_day_results')
    .insert({ room_id: roomId, day, race_id: raceId, race_name: raceName, results, weather });
}

export async function fetchRaceDayResults(roomId: string, day: number): Promise<any[]> {
  const { data } = await supabase
    .from('race_day_results')
    .select('*')
    .eq('room_id', roomId)
    .eq('day', day)
    .order('created_at', { ascending: true });
  return data || [];
}

// --- Покупка машин (синхронизация наличия) ---
export async function logCarPurchase(roomId: string, playerId: string, carOriginalId: string) {
  await supabase
    .from('purchase_log')
    .insert({ room_id: roomId, player_id: playerId, car_original_id: carOriginalId });
}

export async function fetchPurchaseCounts(roomId: string): Promise<Record<string, number>> {
  const { data } = await supabase
    .from('purchase_log')
    .select('car_original_id')
    .eq('room_id', roomId);

  const counts: Record<string, number> = {};
  (data || []).forEach((row: any) => {
    counts[row.car_original_id] = (counts[row.car_original_id] || 0) + 1;
  });
  return counts;
}

// --- Недельный цикл ---
export const WEEK_SCHEDULE = [
  { dayOfWeek: 'FRIDAY', dayNum: 1, label: 'Пятница', activity: 'TUNING', raceType: null },
  { dayOfWeek: 'SATURDAY', dayNum: 2, label: 'Суббота', activity: 'RACE', raceType: 'QUALIFICATION' },
  { dayOfWeek: 'SUNDAY', dayNum: 3, label: 'Воскресенье', activity: 'DEALER', raceType: null },
  { dayOfWeek: 'MONDAY', dayNum: 4, label: 'Понедельник', activity: 'TUNING', raceType: null },
  { dayOfWeek: 'TUESDAY', dayNum: 5, label: 'Вторник', activity: 'RACE', raceType: 'CITY' },
  { dayOfWeek: 'WEDNESDAY', dayNum: 6, label: 'Среда', activity: 'TUNING', raceType: null },
  { dayOfWeek: 'THURSDAY', dayNum: 7, label: 'Четверг', activity: 'RACE', raceType: 'NATIONAL' },
  { dayOfWeek: 'FRIDAY_2', dayNum: 8, label: 'Пятница', activity: 'TUNING', raceType: null },
  { dayOfWeek: 'SATURDAY_2', dayNum: 9, label: 'Суббота', activity: 'RACE', raceType: 'WORLD' },
  { dayOfWeek: 'SUNDAY_2', dayNum: 10, label: 'Воскресенье', activity: 'DEALER', raceType: null },
] as const;

// Категории мощности для Мировой Серии
export const POWER_CATEGORIES = [
  { label: '0-120 лс', min: 0, max: 120 },
  { label: '121-200 лс', min: 121, max: 200 },
  { label: '201-300 лс', min: 201, max: 300 },
  { label: '301-450 лс', min: 301, max: 450 },
  { label: '451-650 лс', min: 451, max: 650 },
  { label: '651-900 лс', min: 651, max: 900 },
  { label: '900+ лс', min: 901, max: Infinity },
];

// Римские номера категорий мощности (I..VII) — для монетки на карточке машины
export const POWER_CATEGORY_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'] as const;

// Индекс категории мощности по ЭФФЕКТИВНОЙ мощности (с установленными деталями):
// при смене деталей машина может переходить между категориями главной гонки
export function getPowerCategoryIndex(power: number): number {
  for (let i = 0; i < POWER_CATEGORIES.length; i++) {
    const c = POWER_CATEGORIES[i];
    if (power >= c.min && power <= c.max) return i;
  }
  return POWER_CATEGORIES.length - 1;
}

// Получить текущий день расписания по номеру дня (и текущему году для «Последнего заезда»)
export function getScheduleDay(dayNum: number, currentYear?: number) {
  // Первая неделя: дни 1-3 (пт-вс, квалификация)
  if (dayNum <= 3) return WEEK_SCHEDULE[dayNum - 1];
  // Последующие недели: цикл дней 4-10
  const cycleDay = ((dayNum - 4) % 7) + 4;
  // Особый этап «Последний заезд» (после сезона 2022):
  // в воскресенье (dayNum=10) — день закупок и открыто расписание,
  // в понедельник (dayNum=4) — 14 финальных гонок с последующим финалом чемпионата
  // (и любой гоночный день на случай старых комнат).
  if (currentYear !== undefined && currentYear >= LAST_RACE_YEAR) {
    const base = WEEK_SCHEDULE.find(s => s.dayNum === cycleDay) || WEEK_SCHEDULE[3];
    if (base.dayNum === 4 || base.activity === 'RACE') {
      return {
        dayOfWeek: base.dayOfWeek,
        dayNum: base.dayNum,
        label: `${base.label} (Последний заезд)`,
        activity: 'RACE',
        raceType: 'LAST_RACE',
      } as const;
    }
    return {
      dayOfWeek: base.dayOfWeek,
      dayNum: base.dayNum,
      label: `${base.label} (Последний заезд)`,
      activity: 'TUNING',
      raceType: null,
    } as const;
  }
  return WEEK_SCHEDULE.find(s => s.dayNum === cycleDay) || WEEK_SCHEDULE[3];
}

// Авто-переход дня в 22:00 (хост). Разрешаем только если текущая фаза началась ДО 22:00.
// Защита от перескока дня: после перевода (автоматом, второй вкладкой/устройством хоста
// или кнопкой "+12 часов") day_started_at становится >= 22:00, и повторный перевод
// не сработает — иначе гонки посчитаются с пустыми заявками, а игроки не успеют
// расставить машины.
export function shouldAutoAdvanceDay(dayStartedAt: string | null | undefined, now: Date): boolean {
  if (!dayStartedAt) return true;
  const deadline = new Date(now);
  deadline.setHours(22, 0, 0, 0);
  return new Date(dayStartedAt) < deadline;
}

// Москва круглый год UTC+3 (без перехода на летнее время): 22:00 МСК = 19:00 UTC.
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

// Возвращает ближайший момент 22:00 МСК строго ПОСЛЕ ref (в миллисекундах UTC).
export function getNextMoscow22Ms(ref: Date): number {
  const msk = new Date(ref.getTime() + MSK_OFFSET_MS);
  const deadlineMsk = Date.UTC(
    msk.getUTCFullYear(),
    msk.getUTCMonth(),
    msk.getUTCDate(),
    22, 0, 0, 0,
  );
  let deadlineUtc = deadlineMsk - MSK_OFFSET_MS;
  if (ref.getTime() >= deadlineUtc) {
    deadlineUtc += 24 * 60 * 60 * 1000;
  }
  return deadlineUtc;
}

// Проверяет, прошёл ли дедлайн 22:00 МСК для текущей фазы (в т.ч. если все игроки были оффлайн в 22:00
// и кто-то зашёл позже вечером или на следующий день).
// Работает строго по московскому времени (UTC+3), независимо от часового пояса устройства игрока!
export function isPastAutoAdvanceDeadline(dayStartedAt: string | null | undefined, now: Date): boolean {
  if (!dayStartedAt) {
    const mskHour = new Date(now.getTime() + MSK_OFFSET_MS).getUTCHours();
    return mskHour >= 22;
  }
  const started = new Date(dayStartedAt);
  if (Number.isNaN(started.getTime())) {
    const mskHour = new Date(now.getTime() + MSK_OFFSET_MS).getUTCHours();
    return mskHour >= 22;
  }
  // Защита от мгновенного перескока из-за рассинхрона часов на устройстве:
  // фаза должна проработать минимум 60 секунд прежде чем сработает авто-переход.
  if (now.getTime() - started.getTime() < 60_000) return false;
  return now.getTime() >= getNextMoscow22Ms(started);
}

// Атомарная блокировка авто-перехода дня в 22:00 через optimistic concurrency на rooms.day_started_at:
// если несколько игроков онлайн одновременно, замок получит ровно один клиент.
export async function tryClaimAutoAdvanceLock(
  roomId: string,
  expectedDay: number,
  expectedPhase: RoomPhase,
  expectedStartedAt: string | null | undefined,
): Promise<boolean> {
  const lockIso = new Date().toISOString();
  let q = supabase
    .from('rooms')
    .update({ day_started_at: lockIso })
    .eq('id', roomId)
    .eq('current_day', expectedDay)
    .eq('phase', expectedPhase);

  if (expectedStartedAt) {
    q = q.eq('day_started_at', expectedStartedAt);
  } else {
    q = q.is('day_started_at', null);
  }

  const { data, error } = await q.select('id');
  return !error && Array.isArray(data) && data.length > 0;
}

// Находит номер последнего завершённого гоночного дня в комнате (с реальными результатами гонок).
// Нужен, чтобы игрок, зашедший после 22:00 или на следующий день, сразу увидел прошедшие гонки и призы.
export async function fetchLatestCompletedRaceDay(roomId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('race_day_results')
    .select('day, race_id, results')
    .eq('room_id', roomId)
    .gt('day', 0)
    .order('day', { ascending: false })
    .limit(40);

  if (error || !data) return null;
  for (const row of data) {
    const rid = String(row.race_id || '');
    if (rid === 'catchup-support' || rid === 'game-finale') continue;
    if (Array.isArray(row.results) && row.results.length > 0) {
      return Number(row.day);
    }
  }
  return null;
}

// Финальный гоночный день чемпионата: понедельник этапа «Последний заезд» (после сезона 2022)
export function isFinalRaceDay(currentDay: number, currentYear: number): boolean {
  if (!currentDay || currentDay <= 0) return false;
  return currentYear >= LAST_RACE_YEAR && getScheduleDay(currentDay, currentYear).raceType === 'LAST_RACE';
}

// Итоговая таблица финала чемпионата: учитывает очки/деньги, заработанные в последний день
export function buildFinalStandings(
  players: RoomPlayer[],
  pointsAccum: Record<string, number> = {},
  moneyAccum: Record<string, number> = {},
): FinalStanding[] {
  const rows = players.map((p) => ({
    playerId: p.id,
    authUid: p.auth_uid,
    username: p.username,
    points: (p.points || 0) + (pointsAccum[p.id] || 0),
    money: (p.money || 0) + (moneyAccum[p.id] || 0),
    place: 1,
  }));

  rows.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.money !== a.money) return b.money - a.money;
    return a.username.localeCompare(b.username);
  });

  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i].points === rows[i - 1].points && rows[i].money === rows[i - 1].money) {
      rows[i].place = rows[i - 1].place;
    } else {
      rows[i].place = i + 1;
    }
  }

  return rows;
}
