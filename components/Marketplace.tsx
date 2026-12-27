import React, { useEffect, useMemo, useState } from 'react';
import { SHOPS, AVAILABLE_CARS } from '../constants';
import { Car, CarStats, Part } from '../types';
import { getEffectiveStats } from '../services/gameEngine';
import { getPartBaseName } from '../services/prizeService';
import { getPowerCategoryIndex, POWER_CATEGORY_ROMAN } from '../services/multiplayer';
import CarImage from './CarImage';
import ConfirmModal from './ConfirmModal';
import AnimatedMoney from './AnimatedMoney';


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
interface MarketplaceProps {
  money: number;
  gameYear: number;
  cars: Car[];
  shopVisits: Record<string, string>;
  onBuyPart: (carId: string, part: Part) => Promise<boolean | void> | void;
  onRemovePart: (carId: string, partIndex: number) => void;
  onBack: () => void;
}

const CLASS_PART_LIMITS: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };

const JAMSHUT_BRAND = 'Jam Shoot';
// Старые сейвы помечают визит как «Джамшут» — считаем тем же брендом
const JAMSHUT_LEGACY = 'Джамшут';

// Панель характеристик выбранной машины (видна сбоку во всех экранах магазина).
// При наведении на деталь previewStats содержит статы с этой деталью (или без неё — для снятия),
// и рядом с изменившимися показателями появляется цветная дельта: зелёная — стало лучше, красная — хуже.
const STAT_ROWS: { key: keyof CarStats; label: string; unit: string; lowerBetter?: boolean }[] = [
  { key: 'power', label: 'Мощность', unit: ' лс' },
  { key: 'torque', label: 'Момент', unit: ' Нм' },
  { key: 'topSpeed', label: 'Скорость', unit: ' км/ч' },
  { key: 'acceleration', label: 'Разгон', unit: ' с', lowerBetter: true },
  { key: 'handling', label: 'Управляемость', unit: '' },
  { key: 'offroad', label: 'Проходимость', unit: '' },
];

const fmtStat = (v: number) => String(Math.round(v * 100) / 100);

const CarStatsPanel: React.FC<{ car: Car | null; previewStats: CarStats | null; previewLabel: string | null }> = ({ car, previewStats, previewLabel }) => {
  if (!car) return null;
  const cur = getEffectiveStats(car);
  return (
    <aside className="w-full md:w-[170px] flex-shrink-0">
      <div className="pixel-card p-2" style={{ borderWidth: '2px', borderColor: previewStats ? '#ffaa00' : '#333' }}>
        <div className="w-full aspect-[2/1] bg-[#111] overflow-hidden mb-2">
          <CarImage car={car} className="w-full h-full object-cover" />
        </div>
        <div className="text-[8px] text-white mb-1" style={{ textShadow: '1px 1px 0 #000' }}>{car.name}</div>
        <div className="text-[6px] text-[#555] mb-2">
          КЛАСС {getCarClass(car)} · {car.installedParts.length}/{CLASS_PART_LIMITS[getCarClass(car)] || 16} ДЕТ.
        </div>
        <div className="text-[6px] text-[#555] uppercase tracking-wider border-b border-[#222] pb-1 mb-1">Характеристики</div>
        {STAT_ROWS.map(row => {
          const before = cur[row.key];
          const after = previewStats ? previewStats[row.key] : before;
          const diff = after - before;
          const isAccel = row.key === 'acceleration';
          const changed = previewStats !== null && Math.abs(diff) >= (isAccel ? 0.01 : 1);
          const better = row.lowerBetter ? diff < 0 : diff > 0;
          return (
            <div key={row.key} className="flex items-center justify-between gap-1 py-[2px]">
              <span className="text-[7px] text-[#777]">{row.label}</span>
              <span className="flex items-baseline gap-1">
                <span className="text-[8px] text-white tabular-nums">{fmtStat(before)}{row.unit}</span>
                {changed && (
                  <span className="text-[8px] font-bold tabular-nums" style={{ color: better ? '#00ff00' : '#ff4444' }}>
                    {diff > 0 ? '+' : '−'}{fmtStat(Math.abs(isAccel ? diff : Math.round(diff)))}
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {/* Категория мощности главной гонки: деталь может перевести машину в другую категорию */}
        {(() => {
          const curCat = getPowerCategoryIndex(cur.power);
          const newCat = previewStats ? getPowerCategoryIndex(previewStats.power) : null;
          if (newCat === null || newCat === curCat) return null;
          const up = newCat > curCat;
          return (
            <div className="text-[8px] mt-2 pt-1 border-t border-[#222] font-bold" style={{ color: up ? '#00ff00' : '#ff4444' }}>
              КАТЕГОРИЯ: {POWER_CATEGORY_ROMAN[curCat]} → {POWER_CATEGORY_ROMAN[newCat]}
            </div>
          );
        })()}
        {previewLabel && (
          <div className="text-[6px] text-[#ffaa00] mt-2 border-t border-[#222] pt-1 leading-tight">
            ПРЕДПРОСМОТР:<br />{previewLabel}
          </div>
        )}
      </div>
    </aside>
  );
};

const Marketplace: React.FC<MarketplaceProps> = ({ money, gameYear, cars, shopVisits, onBuyPart, onRemovePart, onBack }) => {
  const [selectedCarId, setSelectedCarId] = useState<string | null>(null);
  const [selectedShopIdx, setSelectedShopIdx] = useState<number | null>(null);
  const [showJamshut, setShowJamshut] = useState(false);
  // Живой предпросмотр: buy — деталь наведена в магазине, remove — деталь наведена у Jam Shoot
  const [preview, setPreview] = useState<{ kind: 'buy'; part: Part } | { kind: 'remove'; index: number } | null>(null);
  const [pendingBuyPart, setPendingBuyPart] = useState<Part | null>(null);
  const [buyingPartId, setBuyingPartId] = useState<string | null>(null);
  const [boughtPartToast, setBoughtPartToast] = useState<string | null>(null);

  // При смене экрана/машины предпросмотр и прокрутка сбрасываются наверх
  useEffect(() => {
    setPreview(null);
    setPendingBuyPart(null);
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [selectedCarId, selectedShopIdx, showJamshut]);

  const unlockedShops = useMemo(() => SHOPS.filter(s => s.unlockYear <= gameYear), [gameYear]);
  const lockedShops = useMemo(() => SHOPS.filter(s => s.unlockYear > gameYear).sort((a, b) => a.unlockYear - b.unlockYear), [gameYear]);

  const availableCars = useMemo(() => cars.filter(c => !c.lockedForTournament), [cars]);
  const selectedCar = useMemo(() => availableCars.find(c => c.id === selectedCarId) || null, [availableCars, selectedCarId]);
  const ownedPartIds = useMemo(() => {
    if (!selectedCar) return new Set<string>();
    return new Set(selectedCar.installedParts.map(p => p.id));
  }, [selectedCar]);

  // Проверка по базовому имени (без тира) — ловит призовые детали и другие тиры
  const ownedPartNames = useMemo(() => {
    if (!selectedCar) return new Set<string>();
    return new Set(selectedCar.installedParts.map(p => getPartBaseName(p.name)));
  }, [selectedCar]);

  const visitedBrandRaw = selectedCarId ? shopVisits[selectedCarId] : undefined;
  // Прошлые визиты в «Джамшут» засчитываются как визит в Jam Shoot
  const visitedBrand = visitedBrandRaw === JAMSHUT_LEGACY ? JAMSHUT_BRAND : visitedBrandRaw;

  const getPartLimit = () => {
    if (!selectedCar) return 16;
    return CLASS_PART_LIMITS[selectedCar.carClass || 'A'] || 16;
  };

  const hasPrerequisite = (requiredSlot: string): boolean => {
    if (!selectedCar) return false;
    return selectedCar.installedParts.some(p => p.slot === requiredSlot);
  };

  const getPartStatus = (part: Part): { blocked: boolean; reason?: string } => {
    if (part.requires && !hasPrerequisite(part.requires)) {
      return { blocked: true, reason: 'Нужен интеркулер' };
    }
    if (selectedCar && selectedCar.installedParts.length >= getPartLimit()) {
      return { blocked: true, reason: `Лимит ${getPartLimit()}` };
    }
    if (part.slot && selectedCar?.installedParts.some(p => p.slot === part.slot)) {
      return { blocked: true, reason: 'Слот занят' };
    }
    return { blocked: false };
  };

  // Статы с учётом наведённой детали: buy — деталь добавляется, remove — снимается.
  // Для уже установленной или заблокированной детали предпросмотр не показываем.
  const previewStats = useMemo(() => {
    if (!selectedCar || !preview) return null;
    if (preview.kind === 'remove') {
      return getEffectiveStats({ ...selectedCar, installedParts: selectedCar.installedParts.filter((_, i) => i !== preview.index) });
    }
    const part = preview.part;
    if (ownedPartIds.has(part.id) || ownedPartNames.has(getPartBaseName(part.name))) return null;
    if (getPartStatus(part).blocked) return null;
    return getEffectiveStats({ ...selectedCar, installedParts: [...selectedCar.installedParts, part] });
  }, [selectedCar, preview, ownedPartIds, ownedPartNames]);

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

  // ШАГ 1: Выбор машины
  if (!selectedCarId || !selectedCar) {
    return (
      <div className="p-3 max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-4">
          <div>
            <h2 className="text-lg retro-title">🔧 МАГАЗИН ЗАПЧАСТЕЙ</h2>
            <div className="text-[10px] text-[#00ff00] mt-1"><AnimatedMoney value={money} /></div>
          </div>
          <button onClick={onBack} className="retro-btn text-[#ddd] text-[8px] py-1.5 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
        </div>

        <div className="text-[8px] text-[#555] mb-3">ВЫБЕРИТЕ МАШИНУ ДЛЯ ЗАКУПКИ:</div>

        {availableCars.length === 0 ? (
          <div className="pixel-card p-8 text-center">
            <div className="text-[10px] text-[#666]">{cars.length > 0 ? 'ВСЕ МАШИНЫ НА ТУРНИРЕ' : 'НЕТ МАШИН'}</div>
            <div className="text-[8px] text-[#444] mt-1">{cars.length > 0 ? 'ВЕРНУТСЯ В СУББОТУ ВЕЧЕРОМ' : 'КУПИТЕ АВТО В САЛОНЕ'}</div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {availableCars.map(car => {
              const stats = getEffectiveStats(car);
              const visited = shopVisits[car.id];
              return (
                <button key={car.id} onClick={() => setSelectedCarId(car.id)}
                  className="pixel-card p-3 flex flex-wrap sm:flex-nowrap items-center gap-3 hover:border-[#5555ff] transition-colors text-left">
                  <div className="w-24 h-12 bg-[#111] overflow-hidden flex-shrink-0">
                    <CarImage car={car} className="w-full h-full object-cover" />
                  </div>
                  <div className="min-w-[120px]">
                    <div className="text-[9px] text-white">{car.name}</div>
                    <div className="text-[7px] text-[#555]">
                      {stats.power} лс · {stats.topSpeed} км/ч · {car.installedParts.length}/{CLASS_PART_LIMITS[getCarClass(car)] || 16} дет.
                    </div>
                    {visited && <div className="text-[7px] text-[#ffaa00]">Сегодня: {visited}</div>}
                  </div>
                  <div className="flex-grow flex flex-wrap gap-1">
                    {car.installedParts.length > 0 ? car.installedParts.map((p: any, pi: number) => (
                      <span key={pi} className="text-[6px] px-1 py-0.5 bg-[#111] border border-[#222] text-[#888]">{p.name}</span>
                    )) : (
                      <span className="text-[6px] text-[#333]">сток</span>
                    )}
                  </div>
                  <div className="text-[8px] text-[#555]">▶</div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ШАГ 2.5: Jam Shoot — снятие деталей. Проверка стоит ДО списка магазинов:
  // клик по карточке Jam Shoot сразу открывает список деталей на снятие,
  // даже если магазин ещё не выбран
  if (showJamshut && selectedCar) {
    return (
      <div className="p-3 max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-3">
          <div>
            <h2 className="text-lg retro-title" style={{color:'#ff8800'}}>🔨 JAM SHOOT</h2>
            <div className="text-[10px] mt-1">
              <span className="text-white">{selectedCar.name}</span>
              <span className="text-[#555] ml-3">{selectedCar.installedParts.length}/{getPartLimit()} дет.</span>
            </div>
            <div className="text-[8px] text-[#888] mt-1">Jam Shoot снимет деталь бесплатно, но заберёт её себе навсегда</div>
          </div>
          <button onClick={() => setShowJamshut(false)} className="retro-btn text-[8px] py-1.5 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
        </div>

        {selectedCar.installedParts.length === 0 ? (
          <div className="pixel-card p-8 text-center">
            <div className="text-[10px] text-[#666]">НЕТ ДЕТАЛЕЙ</div>
            <div className="text-[8px] text-[#444] mt-1">МАШИНА В СТОКЕ</div>
          </div>
        ) : (
          <div className="flex flex-col-reverse md:flex-row gap-3 items-stretch md:items-start">
          <div className="flex-grow min-w-0 flex flex-col gap-2 pb-20">
            {(() => {
              // Интеркулер охлаждает турбину и компрессор: пока они стоят — не снимается
              const hasForcedInduction = selectedCar.installedParts.some(p => p.slot === 'turbo' || p.slot === 'compressor');
              return selectedCar.installedParts.map((part, pIdx) => {
              const badges = boostBadges(part);
              const isBore = part.name.toLowerCase().includes('расточк') || part.slot === 'bore';
              const intercoolerHeld = part.slot === 'intercooler' && hasForcedInduction;
              const removable = !isBore && !intercoolerHeld;
              return (
                <div key={pIdx} className="pixel-card p-0 flex flex-col sm:flex-row items-stretch overflow-hidden"
                  onMouseEnter={() => { if (removable) setPreview({ kind: 'remove', index: pIdx }); }}
                  onMouseLeave={() => setPreview(null)}
                  style={{ borderWidth: '2px', borderColor: '#553300' }}>
                  <div className="flex-grow px-3 py-2 border-b sm:border-b-0 sm:border-r border-[#222]">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] text-white">{part.name}</span>
                      {part.slot && <span className="text-[7px] px-1.5 py-0.5 bg-[#1a1a2e] text-[#888] border border-[#333]">{part.slot}</span>}
                    </div>
                    {/* Бейджи — показываем что потеряете */}
                    <div className="flex flex-wrap gap-1">
                      {badges.map((badge, bi) => (
                        <span key={bi} className="text-[9px] px-1.5 py-0.5 font-bold"
                          style={{
                            backgroundColor: '#220000',
                            border: '1px solid #ff4444',
                            color: '#ff4444',
                          }}>
                          {badge.text.replace('+', '−')}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center px-3 py-2 sm:min-w-[140px]">
                    {isBore ? (
                      <span className="text-[7px] text-[#ff4444]">🔒 НЕ СНИМАЕТСЯ</span>
                    ) : intercoolerHeld ? (
                      <span className="text-[7px] text-[#ff4444] leading-relaxed">Турбина и Компрессор должны охлаждаться интеркулером</span>
                    ) : (
                    <button
                      onClick={() => {
                        if (window.confirm(`Jam Shoot снимет "${part.name}" и заберёт себе. Продолжить?`)) {
                          onRemovePart(selectedCarId!, pIdx);
                        }
                      }}
                      className="retro-btn text-[8px] py-1 px-3"
                      style={{ backgroundColor: '#330000', border: '2px solid #ff8800', color: '#ff8800' }}>
                      🔨 СНЯТЬ
                    </button>
                    )}
                  </div>
                </div>
              );
              });
            })()}
          </div>
          <CarStatsPanel car={selectedCar} previewStats={previewStats} previewLabel={preview?.kind === 'remove' ? `СНЯТИЕ: ${selectedCar.installedParts[preview.index]?.name}` : null} />
          </div>
        )}
      </div>
    );
  }

  // ШАГ 2: Магазины — карточки
  const currentShop = selectedShopIdx !== null ? unlockedShops[selectedShopIdx] : null;

  if (!currentShop) {
    return (
      <div className="p-3 max-w-6xl mx-auto">
        <div className="flex justify-between items-center mb-3">
          <div>
            <h2 className="text-lg retro-title">🔧 МАГАЗИНЫ</h2>
            <div className="text-[10px] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-white">{selectedCar?.name}</span>
              <AnimatedMoney value={money} className="text-[#00ff00]" />
              <span className="text-[#555]">{selectedCar?.installedParts.length}/{getPartLimit()} дет.</span>
            </div>
            {visitedBrand && (
              <div className="text-[8px] text-[#ffaa00] mt-1">Машина сегодня в «{visitedBrand}». Только там можно покупать.</div>
            )}
          </div>
          <button onClick={() => setSelectedCarId(null)} className="retro-btn text-[8px] py-1.5 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
        </div>

        <div className="flex flex-col-reverse md:flex-row gap-3 items-stretch md:items-start">
        <div className="flex-grow min-w-0 flex flex-col gap-3 pb-10">
          {unlockedShops.map((shop, idx) => {
            const locked = visitedBrand !== undefined && visitedBrand !== shop.brand;
            return (
              <button key={shop.brand} onClick={() => !locked && setSelectedShopIdx(idx)}
                disabled={locked}
                className={`pixel-card p-0 flex flex-col sm:flex-row items-stretch overflow-hidden transition-colors text-left ${locked ? 'opacity-30' : 'hover:border-[#5555ff]'}`}
                style={{ borderWidth: '3px', borderColor: locked ? '#222' : visitedBrand === shop.brand ? '#ffaa00' : '#333' }}>
                {/* Левая часть: название + год */}
                <div className="flex flex-col justify-center px-4 py-3 w-full sm:w-auto sm:min-w-[160px] border-b sm:border-b-0 sm:border-r border-[#222]">
                  <div className="text-[11px] text-white" style={{ textShadow: '1px 1px 0 #000' }}>{shop.brand}</div>
                  <div className="text-[7px] text-[#555] mt-1">с {shop.unlockYear} года</div>
                  {visitedBrand === shop.brand && <div className="text-[7px] text-[#ffaa00] mt-1">← СЕГОДНЯ ТУТ</div>}
                </div>
                {/* Детали превью */}
                <div className="flex-grow px-3 py-2 flex flex-wrap gap-1 items-center">
                  {shop.parts.slice(0, 6).map((p, pi) => (
                    <span key={pi} className="text-[7px] px-1.5 py-0.5 bg-[#111] border border-[#222] text-[#888]">
                      {p.name}
                    </span>
                  ))}
                  {shop.parts.length > 6 && (
                    <span className="text-[7px] text-[#555]">+{shop.parts.length - 6}</span>
                  )}
                </div>
                {/* Количество + стрелка */}
                <div className="flex flex-row sm:flex-col justify-between sm:justify-center items-center px-4 py-2 sm:py-0 border-t sm:border-t-0 border-[#222] sm:min-w-[80px]">
                  <div className="text-[10px] text-[#4488ff]">{shop.parts.length}</div>
                  <div className="text-[7px] text-[#555]">деталей</div>
                  {!locked && <div className="text-[8px] text-[#555] sm:mt-1">▶</div>}
                </div>
              </button>
            );
          })}

          {/* Заблокированные магазины */}
          {lockedShops.length > 0 && (
            <div className="mt-2">
              <div className="text-[7px] text-[#555] mb-2">🔒 ОТКРОЮТСЯ ПОЗЖЕ:</div>
              <div className="flex flex-wrap gap-2">
                {lockedShops.map(shop => (
                  <div key={shop.brand} className="px-2 py-1 bg-[#111] border border-[#222] text-[7px] text-[#444]">
                    {shop.brand} ({shop.unlockYear})
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Jam Shoot — мастерская по снятию деталей */}
          {(() => {
            const jamshutLocked = visitedBrand !== undefined && visitedBrand !== JAMSHUT_BRAND;
            return (
              <button onClick={() => {
                if (jamshutLocked) { alert(`Сегодня машина уже в «${visitedBrand}». Завтра можете зайти в Jam Shoot.`); return; }
                setShowJamshut(true);
              }}
                disabled={jamshutLocked}
                className={`pixel-card p-0 flex flex-col sm:flex-row items-stretch overflow-hidden transition-colors text-left ${jamshutLocked ? 'opacity-30' : 'hover:border-[#ff8800]'}`}
                style={{ borderWidth: '3px', borderColor: jamshutLocked ? '#222' : visitedBrand === JAMSHUT_BRAND ? '#ff8800' : '#553300' }}>
                <div className="flex flex-col justify-center px-4 py-3 w-full sm:w-auto sm:min-w-[160px] border-b sm:border-b-0 sm:border-r border-[#222]">
                  <div className="text-[11px] text-[#ff8800]" style={{ textShadow: '1px 1px 0 #000' }}>🔨 Jam Shoot</div>
                  <div className="text-[7px] text-[#888] mt-1">Снятие деталей</div>
                  {visitedBrand === JAMSHUT_BRAND && <div className="text-[7px] text-[#ff8800] mt-1">← СЕГОДНЯ ТУТ</div>}
                </div>
                <div className="flex-grow px-3 py-2 flex items-center">
                  <span className="text-[8px] text-[#888]">Jam Shoot снимет деталь бесплатно, но заберёт её себе</span>
                </div>
                <div className="hidden sm:flex flex-col justify-center items-center px-4 min-w-[80px]">
                  {!jamshutLocked && <div className="text-[8px] text-[#555]">▶</div>}
                </div>
              </button>
            );
          })()}
        </div>
        <CarStatsPanel car={selectedCar} previewStats={null} previewLabel={null} />
        </div>
      </div>
    );
  }

  // ШАГ 3: Детали выбранного магазина
  return (
    <div className="p-3 max-w-6xl mx-auto">
      <div className="flex justify-between items-center mb-3">
        <div>
          <h2 className="text-lg retro-title">🏪 {currentShop.brand}</h2>
          <div className="text-[10px] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-white">{selectedCar?.name}</span>
            <AnimatedMoney value={money} className="text-[#00ff00]" />
            <span className="text-[#555]">{selectedCar?.installedParts.length}/{getPartLimit()} дет.</span>
          </div>
        </div>
        <button onClick={() => setSelectedShopIdx(null)} className="retro-btn text-[8px] py-1.5 px-3"
          style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
      </div>

      {boughtPartToast && (
        <div
          className="mb-3 pixel-card p-2.5 text-[8px] sm:text-[9px] font-bold flex items-center justify-between gap-2 animate-pulse"
          style={{ backgroundColor: '#072917', borderColor: '#00ff88', borderWidth: '2px', color: '#55ffaa' }}
        >
          <span>{boughtPartToast}</span>
          <button type="button" onClick={() => setBoughtPartToast(null)} className="text-[#aaa] px-1">✕</button>
        </div>
      )}

      <div className="flex flex-col-reverse md:flex-row gap-3 items-stretch md:items-start">
      <div className="flex-grow min-w-0 flex flex-col gap-2 pb-20">
        {currentShop.parts.map((part) => {
          const owned = ownedPartIds.has(part.id) || ownedPartNames.has(getPartBaseName(part.name));
          const canAfford = money >= part.price;
          const { blocked, reason } = getPartStatus(part);
          const disabled = owned || blocked || !canAfford;

          return (
            <div key={part.id}
              className={`pixel-card p-0 flex flex-col sm:flex-row items-stretch overflow-hidden ${owned ? 'opacity-40' : blocked ? 'opacity-50' : ''}`}
              onMouseEnter={() => setPreview({ kind: 'buy', part })}
              onMouseLeave={() => setPreview(null)}
              style={{ borderWidth: '2px', borderColor: owned ? '#44ff44' : blocked ? '#ff4444' : '#333' }}>

              {/* Название + описание + характеристики */}
              <div className="flex-grow px-3 py-2 border-b sm:border-b-0 sm:border-r border-[#222]">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] text-white">{part.name}</span>
                  {part.slot && <span className="text-[7px] px-1.5 py-0.5 bg-[#1a1a2e] text-[#888] border border-[#333]">{part.slot}</span>}
                </div>
                {part.description && (
                  <div className="text-[8px] text-[#777] mb-1.5 leading-relaxed">{part.description}</div>
                )}
                {/* Бейджи характеристик */}
                <div className="flex flex-wrap gap-1">
                  {boostBadges(part).map((badge, bi) => (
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

              {/* Цена + кнопка */}
              <div className="flex items-center justify-between sm:justify-start gap-3 px-3 py-2 sm:min-w-[160px]">
                <div className="text-[10px] text-[#00ff00]">${part.price.toLocaleString()}</div>
                {owned ? (
                  <span className="text-[8px] text-[#44ff44]">✓</span>
                ) : blocked ? (
                  <span className="text-[7px] text-[#ff4444]">{reason}</span>
                ) : (
                  <button
                    onClick={() => selectedCarId && setPendingBuyPart(part)}
                    disabled={disabled || buyingPartId === part.id}
                    className="retro-btn text-[8px] py-1 px-3"
                    style={{
                      backgroundColor: canAfford ? '#003300' : '#1a1a1a',
                      border: `2px solid ${canAfford ? '#00ff00' : '#333'}`,
                      color: canAfford ? '#00ff00' : '#555',
                    }}>
                    {buyingPartId === part.id ? 'ПОКУПКА...' : canAfford ? 'КУПИТЬ' : '—'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <CarStatsPanel car={selectedCar} previewStats={previewStats} previewLabel={preview?.kind === 'buy' ? preview.part.name : null} />
      </div>

      {pendingBuyPart && selectedCar && selectedCarId && (
        <ConfirmModal
          title="🔧 ПОДТВЕРЖДЕНИЕ ПОКУПКИ ЗАПЧАСТИ"
          lines={[
            `Деталь: ${pendingBuyPart.name} (${currentShop.brand})`,
            `Машина: ${selectedCar.name}`,
            `Стоимость: $${pendingBuyPart.price.toLocaleString()} (останется $${Math.max(0, money - pendingBuyPart.price).toLocaleString()})`,
            ...boostBadges(pendingBuyPart).length > 0
              ? [`Эффект: ${boostBadges(pendingBuyPart).map(b => b.text).join(', ')}`]
              : [],
          ]}
          warning={
            !visitedBrand
              ? `⚠ По правилам «1 машина = 1 магазин в день» после покупки ${selectedCar.name} сегодня сможет докупать детали только в «${currentShop.brand}».`
              : undefined
          }
          confirmLabel="✔ КУПИТЬ И УСТАНОВИТЬ"
          onCancel={() => setPendingBuyPart(null)}
          onConfirm={async () => {
            const p = pendingBuyPart;
            const carName = selectedCar.name;
            setPendingBuyPart(null);
            setBuyingPartId(p.id);
            try {
              const ok = await onBuyPart(selectedCarId, p);
              if (ok !== false) {
                setBoughtPartToast(`🎉 КУПЛЕНО И УСТАНОВЛЕНО: ${p.name} (−$${p.price.toLocaleString()}) на ${carName}!`);
                setTimeout(() => setBoughtPartToast(null), 4000);
              }
            } finally {
              setBuyingPartId(null);
            }
          }}
        />
      )}
    </div>
  );
};

export default Marketplace;
