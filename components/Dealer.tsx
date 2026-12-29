import React, { useState, useMemo, useEffect } from 'react';
import { AVAILABLE_CARS } from '../constants';
import { Car, RoomPlayer, PrizeDiscount } from '../types';
import { fetchPlayers, getAllowedDealersCount } from '../services/multiplayer';
import { supabase } from '../services/supabase';
import CarTags from './CarTags';
import PowerBadge from './PowerBadge';
import CarImage from './CarImage';
import ConfirmModal from './ConfirmModal';
import AnimatedMoney from './AnimatedMoney';

interface DealerProps {
  money: number;
  gameYear: number;
  purchaseCounts: Record<string, number>;
  ownedCars?: Car[];
  onBuyCar: (car: Car) => Promise<boolean | void> | void;
  onBack: () => void;
  roomId: string;
  playerId: string;
  shopVisits: Record<string, string>;
  playerStorage: (any)[];
  onUseDiscount: (dealerId: string, count?: number) => Promise<void> | void;
  mockPlayers?: RoomPlayer[];
}

const DEALERS = [
  { id: 'АЛЬФА', label: 'АЛЬФА', icon: '🅰️', color: '#ff4444' },
  { id: 'БЕТА', label: 'БЕТА', icon: '🅱️', color: '#4488ff' },
  { id: 'ГАММА', label: 'ГАММА', icon: '🔶', color: '#ffaa00' },
  { id: 'ДЕЛЬТА', label: 'ДЕЛЬТА', icon: '🔷', color: '#44ff44' },
];

const STAT_HEADERS = ['Мощность', 'Крут.момент', 'Скорость', 'Разгон', 'Управляемость', 'Проходимость'];
const STAT_HEADERS_SHORT = ['Мощн', 'Мом', 'Скор', 'Разг', 'Упр', 'Прох'];
const STAT_KEYS = ['power', 'torque', 'topSpeed', 'acceleration', 'handling', 'offroad'] as const;
const STAT_UNITS = ['лс', 'Нм', '', 'с', '', ''];

function coeffColor(v: number) {
  if (v > 1) return '#44ff44';
  if (v < 1) return '#ff4444';
  return '#888';
}

const CLASS_COLORS: Record<string, string> = {
  A: '#888888', B: '#ffdd00', C: '#4488ff', D: '#44ff44', E: '#ff8800', R: '#aa44ff', S: '#ff4444',
};

const Dealer: React.FC<DealerProps> = ({ money, gameYear, purchaseCounts, ownedCars = [], onBuyCar, onBack, roomId, playerId, shopVisits, playerStorage, onUseDiscount, mockPlayers }) => {
  const [selectedDealer, setSelectedDealer] = useState<string | null>(null);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [buyingCarId, setBuyingCarId] = useState<string | null>(null);
  const [boughtToast, setBoughtToast] = useState<string | null>(null);
  const [pendingBuyCar, setPendingBuyCar] = useState<{
    car: Car;
    discountCount: number;
    totalDiscountPct: number;
    discountedPrice: number;
    ownedCount: number;
  } | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [selectedDealer]);

  useEffect(() => {
    if (mockPlayers) {
      setPlayers(mockPlayers);
      return;
    }
    if (!roomId) return;
    const refresh = () => { fetchPlayers(roomId).then(setPlayers); };
    refresh();
    const ch = supabase
      .channel(`dealer-players:${roomId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'room_players',
        filter: `room_id=eq.${roomId}`,
      }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [roomId, mockPlayers]);

  const activePlayers = mockPlayers || players;
  const allowedDealersCount = useMemo(
    () => getAllowedDealersCount(activePlayers, playerId),
    [activePlayers, playerId],
  );

  const visitedDealers = useMemo(() => {
    return Object.keys(shopVisits).filter(k => k.startsWith('DEALER_') && shopVisits[k] === 'visited').map(k => k.replace('DEALER_', ''));
  }, [shopVisits]);

  const handleDealerClick = (dlrId: string) => {
    if (!visitedDealers.includes(dlrId) && visitedDealers.length >= allowedDealersCount) {
      alert(`Вам доступно только ${allowedDealersCount} автосалона(ов) на этом этапе, согласно вашему рейтингу!`);
      return;
    }
    setSelectedDealer(dlrId);
  };

  const availableCars = useMemo(() => {
    // Показываем только машины текущей эпохи (gameYear и gameYear-1)
    return AVAILABLE_CARS.filter((car: any) => car.year && car.year >= gameYear - 1 && car.year <= gameYear);
  }, [gameYear]);

  const dealerCars = useMemo(() => {
    if (!selectedDealer) return [];
    return availableCars
      .filter((car: any) => car.dealer === selectedDealer)
      .sort((a: any, b: any) => a.price - b.price);
  }, [availableCars, selectedDealer]);

  // Экран выбора салона
  if (!selectedDealer) {
    return (
      <div className="p-4 max-w-4xl mx-auto">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h2 className="text-lg retro-title">🏪 АВТОСАЛОНЫ</h2>
            <div className="text-[10px] text-[#00ff00] mt-2">
              <AnimatedMoney value={money} />
            </div>
          </div>
          <button onClick={onBack} className="retro-btn text-[8px] py-1.5 px-3" style={{backgroundColor:'#1a1a2e', border:'2px solid #88aaff', color:'#bbddff'}}>← НАЗАД</button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {DEALERS.map(d => {
            const count = availableCars.filter((c: any) => c.dealer === d.id).length;
            const isVisited = visitedDealers.includes(d.id);
            const isLocked = !isVisited && visitedDealers.length >= allowedDealersCount;
            return (
              <button key={d.id} onClick={() => handleDealerClick(d.id)}
                className={`pixel-card p-6 text-center transition-colors cursor-pointer ${isLocked ? 'opacity-40 grayscale' : 'hover:border-[#00ff00]'}`}
                style={{borderColor: d.color + '66'}}>
                <div className="text-3xl mb-3">{d.icon}</div>
                <div className="text-[12px] mb-2" style={{color: d.color, fontFamily:"'Press Start 2P', monospace"}}>{d.label}</div>
                <div className="text-[8px] text-[#555]">{count} машин {isVisited ? ' (Посещен)' : isLocked ? ' (Недоступен)' : ''}</div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const dealer = DEALERS.find(d => d.id === selectedDealer)!;

  return (
    <div className="p-3 max-w-6xl mx-auto">
      <div className="flex justify-between items-center mb-3">
        <div>
          <h2 className="text-lg retro-title">{dealer.icon} {dealer.label}</h2>
          <div className="text-[10px] text-[#00ff00] mt-1">
            <AnimatedMoney value={money} />
            <span className="text-[#555] ml-2">{dealerCars.length} машин</span>
          </div>
        </div>
        <button onClick={() => setSelectedDealer(null)} className="retro-btn text-[8px] py-1.5 px-3" style={{backgroundColor:'#1a1a2e', border:'2px solid #88aaff', color:'#bbddff'}}>← НАЗАД</button>
      </div>

      {boughtToast && (
        <div
          className="mb-3 pixel-card p-2.5 text-[8px] sm:text-[9px] font-bold flex items-center justify-between gap-2 animate-pulse"
          style={{ backgroundColor: '#072917', borderColor: '#00ff88', borderWidth: '2px', color: '#55ffaa' }}
        >
          <span>{boughtToast}</span>
          <button type="button" onClick={() => setBoughtToast(null)} className="text-[#aaa] px-1">✕</button>
        </div>
      )}

      <div className="flex flex-col gap-3 pb-20">
        {dealerCars.map((car: any, idx: number) => {
          const co = car.coefficients || {};
          const remaining = (car.quantity || 1) - (purchaseCounts[car.id] || 0);
          const soldOut = remaining <= 0;
          const ownedCount = ownedCars.filter(
            (c) => c.originalId === car.id || c.name === car.name || c.name.startsWith(`${car.name} #`),
          ).length;
          const isBuying = buyingCarId === car.id;
          // Скидки именно этого салона: каждая даёт −15%, суммируются (максимум 100%).
          // По расчётной цене проверяется и доступность покупки, и вид кнопки,
          // и фактическая цена при покупке — иначе машина «не по карману» в салоне,
          // хотя по скидке денег хватает
          const discountCount = playerStorage.filter((item: any) => item?.type === 'discount' && item.dealer === selectedDealer).length;
          const totalDiscountPct = Math.min(discountCount * 15, 100);
          const discountedPrice = Math.round(car.price * (1 - totalDiscountPct / 100));
          const effectivePrice = discountCount > 0 ? discountedPrice : car.price;
          const canAfford = money >= effectivePrice;
          return (
            <div key={`${car.id}-${idx}`} style={{ position: 'relative' }}>
            <div
              className={`pixel-card p-0 flex flex-col overflow-hidden ${soldOut ? 'opacity-40' : ''}`}
              style={{borderColor: CLASS_COLORS[car.carClass] || '#333', borderWidth: '3px'}}>

              <div className="flex flex-col md:flex-row items-stretch md:min-h-[168px]">
              {/* Левая часть: имя + теги */}
              <div className="flex flex-col justify-center px-3 py-2 pr-12 md:pr-3 w-full md:w-auto md:min-w-[140px] md:max-w-[160px] border-b md:border-b-0 md:border-r border-[#222]">
                <div className="text-[10px] text-white leading-tight mb-1" style={{textShadow:'1px 1px 0 #000'}}>{car.name}</div>
                <div className="text-[7px] text-white leading-relaxed">
                  <CarTags car={car} />
                  <div style={{color: '#ffdd00', fontWeight: 'bold'}}>шины: {car.roadType || 'У'}</div>
                  {ownedCount > 0 && (
                    <div className="mt-1 px-1.5 py-0.5 bg-[#062916] border border-[#00cc66] text-[#44ffaa] font-bold inline-block">
                      ✔ В ГАРАЖЕ: {ownedCount} ШТ.
                    </div>
                  )}
                </div>
              </div>

              {/* Картинка */}
              <div className="w-full aspect-[2/1] md:aspect-auto md:w-[336px] md:min-w-[336px] bg-[#111] border-b md:border-b-0 md:border-r border-[#222] relative overflow-hidden">
                <CarImage car={car} className="w-full h-full object-cover" />
                {/* Количество */}
                <div className="absolute bottom-0 right-0 bg-[#000]/80 px-2 py-0.5 text-[8px]" style={{color: soldOut ? '#ff4444' : '#ffaa00'}}>наличие {remaining}</div>
              </div>

              {/* Таблица характеристик + коэффициенты */}
              <div className="flex-grow flex flex-col justify-center overflow-x-auto">
                <table className="w-full text-center" style={{borderCollapse:'collapse'}}>
                  {/* Заголовки */}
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
                    {/* Значения */}
                    <tr>
                      {STAT_KEYS.map((k, ki) => (
                        <td key={ki} className="text-[8px] md:text-[10px] px-1 md:px-2 py-1 border-b border-[#1a1a2e] whitespace-nowrap" style={{color: '#fff'}}>
                          {k === 'acceleration' ? car.stats[k].toFixed(1) : car.stats[k]}
                          {STAT_UNITS[ki] && <span className="text-[6px] md:text-[7px] text-[#999] ml-0.5">{STAT_UNITS[ki]}</span>}
                        </td>
                      ))}
                    </tr>
                    {/* Коэффициенты */}
                    <tr>
                      {STAT_KEYS.map((k, ki) => (
                        <td key={ki} className="text-[8px] md:text-[9px] px-1 md:px-2 py-1" style={{color: coeffColor(co[k] || 1)}}>
                          {(co[k] || 1).toFixed(1)}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              </div>

              {/* Нижняя часть: цена + кнопка */}
              <div className="border-t border-[#333] px-4 py-1.5 flex items-center justify-between">
                <div>
                  {discountCount > 0 ? (
                    <>
                      <span className="text-[8px] text-[#888] line-through mr-1">${car.price.toLocaleString()}</span>
                      <span className="text-[11px] text-[#00ff00]">${discountedPrice.toLocaleString()}</span>
                      <span className="text-[7px] text-[#ffaa00] ml-1">−{totalDiscountPct}% ({discountCount} шт)</span>
                    </>
                  ) : (
                    <span className="text-[11px] text-[#00ff00]">${car.price.toLocaleString()}</span>
                  )}
                </div>
                <button onClick={() => {
                  setPendingBuyCar({
                    car,
                    discountCount,
                    totalDiscountPct,
                    discountedPrice,
                    ownedCount,
                  });
                }}
                  disabled={!canAfford || soldOut || isBuying}
                  className="retro-btn text-[8px] py-1 px-3"
                  style={{
                    backgroundColor: soldOut
                      ? '#1a1a1a'
                      : !canAfford
                        ? '#1a1a1a'
                        : ownedCount > 0
                          ? '#261a00'
                          : '#003300',
                    border: `2px solid ${
                      soldOut ? '#ff4444' : !canAfford ? '#333' : ownedCount > 0 ? '#ffaa00' : '#00ff00'
                    }`,
                    color: soldOut ? '#ff4444' : !canAfford ? '#555' : ownedCount > 0 ? '#ffcc44' : '#00ff00',
                  }}>
                  {isBuying
                    ? 'ПОКУПКА...'
                    : soldOut
                      ? 'РАСКУПЛЕНО'
                      : !canAfford
                        ? 'НЕ ХВАТАЕТ $'
                        : ownedCount > 0
                          ? `КУПИТЬ ЕЩЁ (+1)`
                          : 'КУПИТЬ'}
                </button>
              </div>
            </div>
            <PowerBadge power={car.stats.power} />
            </div>
          );
        })}
      </div>

      {pendingBuyCar && selectedDealer && (
        <ConfirmModal
          title="🚗 ПОДТВЕРЖДЕНИЕ ПОКУПКИ АВТОМОБИЛЯ"
          confirmColor={pendingBuyCar.ownedCount > 0 ? '#ffbb33' : '#00ff88'}
          lines={[
            `Автомобиль: ${pendingBuyCar.car.name} (класс ${pendingBuyCar.car.carClass || 'A'})`,
            `Автосалон: ${dealer.label}`,
            pendingBuyCar.discountCount > 0
              ? `Цена со скидкой −${pendingBuyCar.totalDiscountPct}% (${pendingBuyCar.discountCount} шт.): $${pendingBuyCar.discountedPrice.toLocaleString()} (останется $${Math.max(0, money - pendingBuyCar.discountedPrice).toLocaleString()})`
              : `Стоимость: $${pendingBuyCar.car.price.toLocaleString()} (останется $${Math.max(0, money - pendingBuyCar.car.price).toLocaleString()})`,
          ]}
          warning={
            [
              pendingBuyCar.ownedCount > 0
                ? `⚠ ВНИМАНИЕ: У вас в гараже УЖЕ ЕСТЬ ${pendingBuyCar.ownedCount} шт. «${pendingBuyCar.car.name}»! Вы точно хотите купить ещё одну такую же машину?`
                : null,
              !visitedDealers.includes(selectedDealer)
                ? `Покупка засчитает визит в салон ${dealer.label} (${visitedDealers.length + 1} из ${allowedDealersCount} доступных вам сегодня).`
                : null,
            ]
              .filter(Boolean)
              .join('\n\n') || undefined
          }
          confirmLabel={
            pendingBuyCar.discountCount > 0
              ? `✔ КУПИТЬ СО СКИДКОЙ ($${pendingBuyCar.discountedPrice.toLocaleString()})`
              : `✔ КУПИТЬ ЗА $${pendingBuyCar.car.price.toLocaleString()}`
          }
          secondaryAction={
            pendingBuyCar.discountCount > 0 && money >= pendingBuyCar.car.price
              ? {
                  label: `БЕЗ СКИДКИ ($${pendingBuyCar.car.price.toLocaleString()})`,
                  onClick: async () => {
                    const target = pendingBuyCar.car;
                    setPendingBuyCar(null);
                    setBuyingCarId(target.id);
                    try {
                      const ok = await onBuyCar(target);
                      if (ok !== false) {
                        setBoughtToast(`🎉 КУПЛЕНО: ${target.name} (−$${target.price.toLocaleString()}) — машина уже в вашем Гараже!`);
                        setTimeout(() => setBoughtToast(null), 4500);
                      }
                    } finally {
                      setBuyingCarId(null);
                    }
                  },
                }
              : undefined
          }
          onCancel={() => setPendingBuyCar(null)}
          onConfirm={async () => {
            const { car: target, discountCount: dCount, discountedPrice: dPrice } = pendingBuyCar;
            const paid = dCount > 0 ? dPrice : target.price;
            setPendingBuyCar(null);
            setBuyingCarId(target.id);
            try {
              if (dCount > 0) {
                await onUseDiscount(selectedDealer, dCount);
              }
              const ok = await onBuyCar(dCount > 0 ? { ...target, price: dPrice } : target);
              if (ok !== false) {
                setBoughtToast(`🎉 КУПЛЕНО: ${target.name} (−$${paid.toLocaleString()}) — машина уже в вашем Гараже!`);
                setTimeout(() => setBoughtToast(null), 4500);
              }
            } finally {
              setBuyingCarId(null);
            }
          }}
        />
      )}
    </div>
  );
};

export default Dealer;
