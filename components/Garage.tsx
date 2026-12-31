import React, { useState } from 'react';
import { AVAILABLE_CARS } from '../constants';
import { Car, CarStats, Part, PrizeDiscount } from '../types';
import { getEffectiveStats } from '../services/gameEngine';
import { getPartBaseName } from '../services/prizeService';
import PowerBadge from './PowerBadge';
import CarTags from './CarTags';
import CarImage from './CarImage';
import ConfirmModal from './ConfirmModal';
import SantaFlyby from './SantaFlyby';


function getCarClass(car) {
  if (car.carClass) return car.carClass;
  if (car.originalId) {
    const orig = AVAILABLE_CARS.find(c => c.id === car.originalId);
    if (orig?.carClass) return orig.carClass;
  }
  // Try to find by name
  const byName = AVAILABLE_CARS.find(c => c.name === car.name);
  if (byName?.carClass) return byName.carClass;
  return 'A';
}
export interface GarageSantaConfig {
  roomId: string;
  playerId: string;
  username: string;
  isAdmin: boolean;
  onBonusClaimed?: (amount: number, testMode: boolean) => void;
}

interface GarageProps {
  cars: Car[];
  storage: Part[];
  gameStage?: number; // Номер этапа (0 = начало)
  onBack: () => void;
  onRemovePart: (carId: string, partIndex: number) => void;
  onRemovePartToStorage: (carId: string, partIndex: number) => void;
  onInstallFromStorage: (carId: string, storageIndex: number) => void;
  onSellCar: (carId: string, price: number) => void;
  currentDay?: number;
  santaConfig?: GarageSantaConfig;
}

const STAT_HEADERS = ['Мощность', 'Крут.момент', 'Скорость', 'Разгон', 'Управляемость', 'Проходимость'];
const STAT_HEADERS_SHORT = ['Мощн', 'Мом', 'Скор', 'Разг', 'Упр', 'Прох'];
const STAT_KEYS = ['power', 'torque', 'topSpeed', 'acceleration', 'handling', 'offroad'] as const;
const STAT_UNITS = ['лс', 'Нм', '', 'с', '', ''];
const CLASS_PART_LIMITS: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };

// Номер этапа (2-летнего цикла) по номеру игрового дня:
// дни 1..3 — квалификация (1960, этап 0), дни 4..9 — первая неделя (1960, этап 0),
// далее каждое воскресенье (день 10, 17, 24, 31, 38...) при переходе +2 игровых года этап растёт на +1.
export function dayToStage(day: number): number {
  if (!day || day < 10) return 0;
  return 1 + Math.floor((day - 10) / 7);
}

// Task 11: Расчёт цены продажи в гараже. По правилам цена меняется каждое воскресенье
// (каждые 2 игровых года), вне зависимости от установленных деталей.
// Машина, только что поступившая из автосалона, стоит как в салоне.
// Без purchaseDay (старые сейвы) цену считаем неизменной.
export function getCurrentPrice(car: Car, currentStage: number): number {
  const base = car.price;
  const rarity = car.rarity ?? 3;
  const purchaseStage = car.purchaseDay !== undefined ? dayToStage(car.purchaseDay) : currentStage;
  const stagesOwned = Math.max(0, currentStage - purchaseStage);
  let price = base;
  if (rarity === 1) {
    price = Math.max(base * 0.5, base - 600 * stagesOwned);
  } else if (rarity === 2) {
    price = Math.max(base * 0.5, base - 300 * stagesOwned);
  } else if (rarity === 4) {
    price = base + 500 * stagesOwned;
  } else if (rarity === 5) {
    price = base + 1000 * stagesOwned;
  }
  return Math.round(price);
}

function coeffColor(v: number) {
  if (v > 1) return '#44ff44';
  if (v < 1) return '#ff4444';
  return '#888';
}

const CLASS_COLORS: Record<string, string> = {
  A: '#888888', B: '#ffdd00', C: '#4488ff', D: '#44ff44', E: '#ff8800', R: '#aa44ff', S: '#ff4444',
};

type GarageTab = 'cars' | 'storage';

const boostBadges = (part: Part) => {
  const b = part.boosts;
  const items: { text: string; positive: boolean }[] = [];
  if (b.power) items.push({ text: `${b.power > 0 ? '+' : ''}${b.power} лс`, positive: b.power > 0 });
  if (b.powerPct) items.push({ text: `${b.powerPct}% лс`, positive: b.powerPct > 0 });
  if (b.torque) items.push({ text: `${b.torque > 0 ? '+' : ''}${b.torque} Нм`, positive: b.torque > 0 });
  if (b.torquePct) items.push({ text: `${b.torquePct}% Нм`, positive: b.torquePct > 0 });
  if (b.topSpeed) items.push({ text: `${b.topSpeed > 0 ? '+' : ''}${b.topSpeed} км/ч`, positive: b.topSpeed > 0 });
  if (b.topSpeedPct) items.push({ text: `${b.topSpeedPct}% скор`, positive: b.topSpeedPct > 0 });
  if (b.accelerationPct) items.push({ text: `+${b.accelerationPct}% разг`, positive: true });
  if (b.handling) items.push({ text: `${b.handling > 0 ? '+' : ''}${b.handling} У`, positive: b.handling > 0 });
  if (b.offroad) items.push({ text: `${b.offroad > 0 ? '+' : ''}${b.offroad} П`, positive: b.offroad > 0 });
  return items;
};

const Garage: React.FC<GarageProps> = ({ cars, storage, gameStage = 0, onBack, onRemovePart, onRemovePartToStorage, onInstallFromStorage, onSellCar, currentDay = 0, santaConfig }) => {
  const [tab, setTab] = useState<GarageTab>('cars');
  const [installCarId, setInstallCarId] = useState<string | null>(null);
  const [pendingStorageInstall, setPendingStorageInstall] = useState<{ car: Car; part: Part; storageIdx: number } | null>(null);

  const visibleCars = cars.filter(c => !c.lockedForTournament);
  const onTournamentCount = cars.length - visibleCars.length;

  return (
    <div className="p-3 max-w-6xl mx-auto">
      <div className="flex justify-between items-center mb-3">
        <h2 className="text-lg retro-title">{santaConfig ? '🎄 МОЙ ГАРАЖ' : '🏎️ МОЙ ГАРАЖ'}</h2>
        <button onClick={onBack} className="retro-btn text-[8px] py-1.5 px-3" style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>
          ← НАЗАД
        </button>
      </div>

      {santaConfig && (
        <SantaFlyby
          roomId={santaConfig.roomId}
          playerId={santaConfig.playerId}
          username={santaConfig.username}
          currentDay={currentDay}
          isAdmin={santaConfig.isAdmin}
          onBonusClaimed={santaConfig.onBonusClaimed}
        />
      )}

      {/* Вкладки */}
      <div className="flex gap-2 mb-3">
        <button onClick={() => setTab('cars')}
          className="retro-btn text-[9px] py-1 px-4"
          style={{
            backgroundColor: tab === 'cars' ? '#1a1a4e' : '#0d0d20',
            border: `2px solid ${tab === 'cars' ? '#5555ff' : '#333'}`,
            color: tab === 'cars' ? '#fff' : '#666',
          }}>
          🚗 МАШИНЫ ({visibleCars.length})
        </button>
        <button onClick={() => { setTab('storage'); setInstallCarId(null); }}
          className="retro-btn text-[9px] py-1 px-4"
          style={{
            backgroundColor: tab === 'storage' ? '#1a1a4e' : '#0d0d20',
            border: `2px solid ${tab === 'storage' ? '#ffaa00' : '#333'}`,
            color: tab === 'storage' ? '#fff' : '#666',
          }}>
          📦 СКЛАД ({storage.length})
        </button>
      </div>

      {onTournamentCount > 0 && (
        <div className="mb-3 px-3 py-1.5 bg-[#1a0033] border border-[#aa44ff] text-[8px] text-[#aa44ff]">
          🏁 {onTournamentCount} авто уехали на турнир — недоступны до субботы
        </div>
      )}

      {/* === ВКЛАДКА: МАШИНЫ === */}
      {tab === 'cars' && (
        <>
          {visibleCars.length === 0 ? (
            <div className="text-center py-16 pixel-card p-8">
              <p className="text-[10px] text-[#666] mb-2">{cars.length > 0 ? 'ВСЕ МАШИНЫ НА ТУРНИРЕ' : 'ГАРАЖ ПУСТ'}</p>
              <p className="text-[8px] text-[#444]">{cars.length > 0 ? 'ВЕРНУТСЯ В СУББОТУ ВЕЧЕРОМ' : 'КУПИТЕ АВТО В САЛОНЕ'}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 pb-20">
              {visibleCars.map((car, idx) => {
                const effective = getEffectiveStats(car);
                const co = car.coefficients || {} as Partial<CarStats>;
                const partLimit = CLASS_PART_LIMITS[getCarClass(car)] || 16;
                return (
                  <div key={`${car.id}-${idx}`} style={{ position: 'relative' }}>
                    <div className="pixel-card p-0 flex flex-col overflow-hidden"
                      style={{ borderColor: CLASS_COLORS[getCarClass(car) || ''] || '#333', borderWidth: '4px' }}>

                    {/* Верхняя часть: имя+теги | картинка | статы */}
                    <div className="flex flex-col md:flex-row items-stretch md:min-h-[168px]">
                      <div className="flex flex-col justify-center px-3 py-2 pr-12 md:pr-3 w-full md:w-auto md:min-w-[140px] md:max-w-[160px] border-b md:border-b-0 md:border-r border-[#222]">
                        <div className="text-[10px] text-white leading-tight mb-1" style={{ textShadow: '1px 1px 0 #000' }}>{car.name}</div>
                        <div className="text-[7px] text-white leading-relaxed">
                          <CarTags car={car} />
                          {(() => {
                            const tiresPart = car.installedParts?.find(p => p.slot === 'tires');
                            let letter = null;
                            if (tiresPart) {
                              const n = tiresPart.name.toLowerCase();
                              letter = n.includes('слик') ? 'С' : n.includes('гоночн') ? 'Г' : n.includes('внедор') ? 'В' : n.includes('универс') ? 'У' : null;
                            }
                            if (!letter) {
                              letter = car.roadType || 'У'; // fallback to default
                            }
                            return <div style={{ color: '#ffdd00', fontWeight: 'bold' }}>шины: {letter}</div>;
                          })()}
                        </div>
                      </div>

                      <div className="w-full aspect-[2/1] md:aspect-auto md:w-[336px] md:min-w-[336px] bg-[#111] border-b md:border-b-0 md:border-r border-[#222] relative overflow-hidden">
                        <CarImage car={car} className="w-full h-full object-cover" />
                      </div>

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
                              {STAT_KEYS.map((k, ki) => {
                                const base = car.stats[k];
                                const eff = effective[k];
                                const boosted = eff !== base;
                                return (
                                  <td key={ki} className="text-[8px] md:text-[10px] px-1 md:px-2 py-1 border-b border-[#1a1a2e] whitespace-nowrap" style={{ color: boosted ? '#ffff00' : '#fff' }}>
                                    {k === 'acceleration' ? eff.toFixed(2) : eff}
                                    {STAT_UNITS[ki] && <span className="text-[6px] md:text-[7px] text-[#999] ml-0.5">{STAT_UNITS[ki]}</span>}
                                    {boosted && <span className="text-[#ffff00] ml-0.5">★</span>}
                                  </td>
                                );
                              })}
                            </tr>
                            <tr>
                              {STAT_KEYS.map((k, ki) => (
                                <td key={ki} className="text-[8px] md:text-[9px] px-1 md:px-2 py-1" style={{ color: coeffColor((co as any)[k] || 1) }}>
                                  {((co as any)[k] || 1).toFixed(1)}
                                </td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Task 11: Цена + кнопка ПРОДАТЬ */}
                    <div className="border-t border-[#333] px-4 py-1.5 flex items-center justify-between">
                      <div className="text-[8px] text-[#888]">
                        Цена: <span className="text-[#00ff00]">${getCurrentPrice(car, gameStage).toLocaleString()}</span>
                      </div>
                      <button
                        onClick={() => {
                          const price = getCurrentPrice(car, gameStage);
                          if (car.purchaseDay && car.purchaseDay === currentDay) { alert('Нельзя продать машину в день покупки!'); return; }
                          if (window.confirm(`Продать ${car.name} в банк за $${price.toLocaleString()}?`)) {
                            onSellCar(car.id, price);
                          }
                        }}
                        className="retro-btn text-[7px] py-0.5 px-2"
                        style={{ backgroundColor: '#001a00', border: '1px solid #00aa00', color: '#00aa00' }}
                      >
                        ПРОДАТЬ
                      </button>
                    </div>

                    {/* Разделитель + Детали */}
                    <div className="border-t-2 border-[#333] px-4 py-2">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-[8px]" style={{ color: car.installedParts.length >= partLimit ? '#ff4444' : '#555' }}>ДЕТАЛИ ({car.installedParts.length}/{partLimit}):</span>
                        {car.installedParts.length > 0 ? (
                          car.installedParts.map((part, pIdx) => (
                            <div key={pIdx} className="flex items-center gap-1 bg-[#111] px-2 py-0.5 border border-[#333]" style={{ borderRadius: '2px' }}>
                              <span className="text-[8px] text-[#4488ff]">🔧 {part.name}</span>
                              
                              
                            </div>
                          ))
                        ) : (
                          <span className="text-[8px] text-[#444]">СТОК</span>
                        )}
                      </div>
                    </div>
                    </div>
                    <PowerBadge power={effective.power} />
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* === ВКЛАДКА: СКЛАД === */}
      {tab === 'storage' && (
        <div className="pb-20">
          {(() => {
            const parts = storage.filter(item => !('type' in item && (item as any).type === 'discount'));
            const discounts = storage.filter(item => 'type' in item && (item as any).type === 'discount') as unknown as PrizeDiscount[];
            // Group discounts by dealer
            const discountsByDealer: Record<string, number> = {};
            for (const d of discounts) { discountsByDealer[d.dealer] = (discountsByDealer[d.dealer] || 0) + 1; }
            return (<>
              {/* Discounts section */}
              {discounts.length > 0 && (
                <div className="mb-3 pixel-card p-3 border-[#ffaa00]">
                  <div className="text-[9px] text-[#ffaa00] mb-2">🏷️ СКИДКИ НА АВТОСАЛОНЫ</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(discountsByDealer).map(([dealer, count]) => (
                      <div key={dealer} className="px-3 py-1 bg-[#1a1a00] border border-[#ffaa00] text-[9px]">
                        <span className="text-[#ffaa00]">{dealer}</span>
                        <span className="text-[#fff] ml-2">-{15 * count}%</span>
                        {count > 1 && <span className="text-[#888] ml-1">({count}x15%)</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>);
          })()}
          {storage.length === 0 ? (
            <div className="text-center py-16 pixel-card p-8">
              <p className="text-[10px] text-[#666] mb-2">📦 СКЛАД ПУСТ</p>
              <p className="text-[8px] text-[#444]">ТРОФЕЙНЫЕ ДЕТАЛИ ПОЯВЯТСЯ ЗДЕСЬ</p>
            </div>
          ) : (
            <>
              {/* Выбор машины для установки */}
              {visibleCars.length > 0 && (
                <div className="mb-3 pixel-card p-2">
                  <div className="text-[8px] text-[#555] mb-1">УСТАНОВИТЬ НА:</div>
                  <div className="flex flex-wrap gap-2">
                    {visibleCars.map(car => (
                      <button key={car.id} onClick={() => setInstallCarId(installCarId === car.id ? null : car.id)}
                        className="text-[8px] px-2 py-1 border"
                        style={{
                          backgroundColor: installCarId === car.id ? '#1a1a4e' : '#111',
                          borderColor: installCarId === car.id ? '#5555ff' : '#333',
                          color: installCarId === car.id ? '#fff' : '#888',
                        }}>
                        {car.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {storage.map((item, origIdx) => ({ item, origIdx })).filter(({ item }) => !('type' in item && (item as any).type === 'discount')).map(({ item: part, origIdx: si }) => {
                  const badges = boostBadges(part);
                  const targetCar = cars.find(c => c.id === installCarId);
                  const partLimit = targetCar ? (CLASS_PART_LIMITS[targetCar.carClass || 'A'] || 16) : 0;
                  // Турбина/компрессор требуют интеркулер (part.requires) — как в магазине
                  const needsIntercooler = !!targetCar && !!part.requires && !targetCar.installedParts.some(p => p.slot === part.requires);
                  const canInstall = targetCar && targetCar.installedParts.length < partLimit
                    && !needsIntercooler
                    && (!part.slot || !targetCar.installedParts.some(p => p.slot === part.slot))
                    && !targetCar.installedParts.some(p => getPartBaseName(p.name) === getPartBaseName(part.name));

                  return (
                    <div key={si} className="pixel-card p-0 flex flex-col sm:flex-row items-stretch overflow-hidden" style={{ borderWidth: '2px' }}>
                      <div className="flex-grow px-3 py-2 border-b sm:border-b-0 sm:border-r border-[#222]">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] text-white">{part.name}</span>
                          {part.slot && <span className="text-[7px] px-1.5 py-0.5 bg-[#1a1a2e] text-[#888] border border-[#333]">{part.slot}</span>}
                          {part.brand && <span className="text-[7px] text-[#555]">{part.brand}</span>}
                        </div>
                        {part.description && (
                          <div className="text-[8px] text-[#777] mb-1">{part.description}</div>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {badges.map((badge, bi) => (
                            <span key={bi} className="text-[9px] px-1.5 py-0.5 font-bold"
                              style={{
                                backgroundColor: badge.positive ? '#002200' : '#220000',
                                border: `1px solid ${badge.positive ? '#00ff00' : '#ff4444'}`,
                                color: badge.positive ? '#00ff00' : '#ff4444',
                              }}>
                              {badge.text}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 px-3 py-2 sm:min-w-[160px]">
                        {installCarId && canInstall && targetCar && (
                          <button onClick={() => setPendingStorageInstall({ car: targetCar, part, storageIdx: si })}
                            className="retro-btn text-[8px] py-1 px-3"
                            style={{ backgroundColor: '#002200', border: '2px solid #00ff00', color: '#00ff00' }}>
                            УСТАНОВИТЬ
                          </button>
                        )}
                        {installCarId && !canInstall && targetCar && (
                          <span className="text-[7px] text-[#ff4444]">
                            {targetCar.installedParts.length >= partLimit ? 'Лимит' : targetCar.installedParts.some(p => getPartBaseName(p.name) === getPartBaseName(part.name)) ? 'Уже есть' : needsIntercooler ? 'Нужен интеркулер' : 'Слот занят'}
                          </span>
                        )}
                        
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {pendingStorageInstall && (
        <ConfirmModal
          title="📦 УСТАНОВКА ДЕТАЛИ СО СКЛАДА"
          lines={[
            `Деталь: ${pendingStorageInstall.part.name}`,
            `Машина: ${pendingStorageInstall.car.name}`,
          ]}
          warning="После установки на машину вернуть деталь обратно на склад нельзя (снять её сможет только Jam Shoot в день тюнинга)."
          confirmLabel="✔ УСТАНОВИТЬ"
          onCancel={() => setPendingStorageInstall(null)}
          onConfirm={() => {
            const { car: c, storageIdx } = pendingStorageInstall;
            setPendingStorageInstall(null);
            onInstallFromStorage(c.id, storageIdx);
          }}
        />
      )}
    </div>
  );
};

export default Garage;
