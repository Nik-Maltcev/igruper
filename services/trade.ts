import { supabase } from './supabase';
import { Car, Part, TradeOffer } from '../types';
import { fetchPlayer, sendSystemMessage, updatePlayerState } from './multiplayer';

// Храним активные предложения торговли в существующей таблице race_day_results
// с day = -1 (гоночные дни всегда >= 1), чтобы не требовались ручные SQL-миграции.
const TRADE_DAY_SENTINEL = -1;
const TRADE_RACE_NAME = 'TRADE_OFFER';

function rowToOffer(row: any): TradeOffer | null {
  const payload = row?.results;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    sellerId: payload.sellerId,
    sellerName: payload.sellerName || 'Игрок',
    itemType: payload.itemType === 'part' ? 'part' : 'car',
    car: payload.car,
    part: payload.part,
    price: Number(payload.price) || 0,
    declinedBy: Array.isArray(payload.declinedBy) ? payload.declinedBy : [],
    createdAt: row.created_at || payload.createdAt || new Date().toISOString(),
  };
}

export async function fetchTradeOffers(roomId: string): Promise<TradeOffer[]> {
  const { data, error } = await supabase
    .from('race_day_results')
    .select('id, room_id, results, created_at')
    .eq('room_id', roomId)
    .eq('day', TRADE_DAY_SENTINEL)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data.map(rowToOffer).filter((o): o is TradeOffer => o !== null);
}

export async function createTradeOffer(params: {
  roomId: string;
  sellerId: string;
  sellerName: string;
  itemType: 'car' | 'part';
  car?: Car;
  part?: Part;
  price: number;
}): Promise<{ offer?: TradeOffer; error?: string }> {
  const price = Math.floor(Number(params.price));
  if (!Number.isFinite(price) || price <= 0) {
    return { error: 'Укажите корректную цену больше 0' };
  }

  // Проверяем, не выставлен ли уже этот же товар
  const existing = await fetchTradeOffers(params.roomId);
  if (params.itemType === 'car' && params.car) {
    if (params.car.lockedForTournament) {
      return { error: 'Машина на турнире — её нельзя выставить на продажу' };
    }
    if (existing.some(o => o.sellerId === params.sellerId && o.itemType === 'car' && o.car?.id === params.car?.id)) {
      return { error: 'Эта машина уже выставлена на продажу' };
    }
  }
  if (params.itemType === 'part' && params.part) {
    if (existing.some(o => o.sellerId === params.sellerId && o.itemType === 'part' && o.part?.id === params.part?.id)) {
      return { error: 'Эта деталь уже выставлена на продажу' };
    }
  }

  const payload = {
    sellerId: params.sellerId,
    sellerName: params.sellerName,
    itemType: params.itemType,
    car: params.itemType === 'car' ? params.car : undefined,
    part: params.itemType === 'part' ? params.part : undefined,
    price,
    declinedBy: [],
    createdAt: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('race_day_results')
    .insert({
      room_id: params.roomId,
      day: TRADE_DAY_SENTINEL,
      race_id: `trade-${crypto.randomUUID()}`,
      race_name: TRADE_RACE_NAME,
      results: payload,
      weather: 'SUNNY',
    })
    .select('id, room_id, results, created_at')
    .single();

  if (error || !data) {
    return { error: error?.message || 'Не удалось создать объявление' };
  }

  const itemLabel = params.itemType === 'car' ? `🚗 ${params.car?.name}` : `🔧 ${params.part?.name}`;
  await sendSystemMessage(
    params.roomId,
    `🤝 ${params.sellerName} выставил на продажу ${itemLabel} за $${price.toLocaleString()}!`,
  );

  return { offer: rowToOffer(data) || undefined };
}

export async function cancelTradeOffer(offer: TradeOffer): Promise<{ error?: string }> {
  const { error } = await supabase
    .from('race_day_results')
    .delete()
    .eq('id', offer.id);

  if (error) return { error: error.message };

  const itemLabel = offer.itemType === 'car' ? offer.car?.name : offer.part?.name;
  await sendSystemMessage(offer.roomId, `❌ ${offer.sellerName} снял с продажи: ${itemLabel}`);
  return {};
}

export async function declineTradeOffer(offer: TradeOffer, playerId: string): Promise<{ error?: string }> {
  if (offer.declinedBy.includes(playerId)) return {};
  const nextDeclined = [...offer.declinedBy, playerId];
  const nextPayload = {
    sellerId: offer.sellerId,
    sellerName: offer.sellerName,
    itemType: offer.itemType,
    car: offer.car,
    part: offer.part,
    price: offer.price,
    declinedBy: nextDeclined,
    createdAt: offer.createdAt,
  };

  const { error } = await supabase
    .from('race_day_results')
    .update({ results: nextPayload })
    .eq('id', offer.id);

  if (error) return { error: error.message };
  return {};
}

export async function buyTradeOffer(
  offer: TradeOffer,
  buyerId: string,
): Promise<{ error?: string }> {
  if (offer.sellerId === buyerId) {
    return { error: 'Нельзя купить собственный товар' };
  }

  const [buyer, seller] = await Promise.all([
    fetchPlayer(buyerId),
    fetchPlayer(offer.sellerId),
  ]);

  if (!buyer) return { error: 'Покупатель не найден' };
  if (!seller) return { error: 'Продавец уже покинул комнату' };
  if (buyer.money < offer.price) {
    return { error: `Недостаточно денег (нужно $${offer.price.toLocaleString()}, у вас $${buyer.money.toLocaleString()})` };
  }

  // Проверяем, что товар всё ещё у продавца
  let sellerNewGarage = seller.garage;
  let sellerNewStorage = seller.storage || [];
  let transferredCar: Car | null = null;
  let transferredPart: Part | null = null;

  if (offer.itemType === 'car' && offer.car) {
    const idx = seller.garage.findIndex(c => c.id === offer.car!.id);
    if (idx === -1) {
      await supabase.from('race_day_results').delete().eq('id', offer.id);
      return { error: 'Эта машина уже продана или снята с продажи' };
    }
    if (seller.garage[idx].lockedForTournament) {
      return { error: 'Машина участвует в турнире — покупка невозможна' };
    }
    transferredCar = { ...seller.garage[idx], lockedForTournament: false };
    sellerNewGarage = seller.garage.filter((_, i) => i !== idx);
  } else if (offer.itemType === 'part' && offer.part) {
    const idx = (seller.storage || []).findIndex(
      (item: any) => item && !('type' in item) && item.id === offer.part!.id,
    );
    if (idx === -1) {
      await supabase.from('race_day_results').delete().eq('id', offer.id);
      return { error: 'Эта деталь уже продана или установлена продавцом' };
    }
    transferredPart = seller.storage[idx] as Part;
    sellerNewStorage = (seller.storage || []).filter((_, i) => i !== idx);
  } else {
    return { error: 'Некорректное объявление' };
  }

  // Атомарно забираем объявление: только первый покупатель получит удалённую строку
  const { data: claimed, error: claimErr } = await supabase
    .from('race_day_results')
    .delete()
    .eq('id', offer.id)
    .select('id');

  if (claimErr || !claimed || claimed.length === 0) {
    return { error: 'Товар уже успел купить другой игрок или продавец снял объявление' };
  }

  // Переводим деньги и переносим товар
  if (transferredCar) {
    await Promise.all([
      updatePlayerState(seller.id, {
        garage: sellerNewGarage,
        money: seller.money + offer.price,
      }),
      updatePlayerState(buyer.id, {
        garage: [...buyer.garage, transferredCar],
        money: buyer.money - offer.price,
      }),
    ]);
    await sendSystemMessage(
      offer.roomId,
      `🤝 ${buyer.username} купил у ${seller.username} 🚗 ${transferredCar.name} за $${offer.price.toLocaleString()}!`,
    );
  } else if (transferredPart) {
    await Promise.all([
      updatePlayerState(seller.id, {
        storage: sellerNewStorage,
        money: seller.money + offer.price,
      }),
      updatePlayerState(buyer.id, {
        storage: [...(buyer.storage || []), transferredPart],
        money: buyer.money - offer.price,
      }),
    ]);
    await sendSystemMessage(
      offer.roomId,
      `🤝 ${buyer.username} купил у ${seller.username} 🔧 ${transferredPart.name} за $${offer.price.toLocaleString()}!`,
    );
  }

  return {};
}
