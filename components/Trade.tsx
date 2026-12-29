import React, { useState } from 'react';
import { Car, Part, PrizeDiscount, TradeOffer } from '../types';
import {
  buyTradeOffer,
  cancelTradeOffer,
  createTradeOffer,
  declineTradeOffer,
} from '../services/trade';
import { getEffectiveStats } from '../services/gameEngine';
import { playEffect } from '../services/sound';
import CarImage from './CarImage';
import AnimatedMoney from './AnimatedMoney';

export interface TradeSandboxHandlers {
  onCreateOffer: (args: {
    itemType: 'car' | 'part';
    car?: Car;
    part?: Part;
    price: number;
  }) => Promise<{ error?: string }> | { error?: string };
  onCancelOffer: (offer: TradeOffer) => Promise<{ error?: string }> | { error?: string };
  onDeclineOffer: (offer: TradeOffer) => Promise<{ error?: string }> | { error?: string };
  onBuyOffer: (offer: TradeOffer) => Promise<{ error?: string }> | { error?: string };
}

interface TradeProps {
  roomId: string;
  playerId: string;
  username: string;
  money: number;
  cars: Car[];
  storage: (Part | PrizeDiscount)[];
  offers: TradeOffer[];
  onRefreshOffers: () => Promise<void>;
  onRefreshPlayer: () => Promise<void>;
  onBack: () => void;
  sandbox?: TradeSandboxHandlers;
}

function formatPartBoosts(part: Part): string {
  const b = part.boosts || {};
  const chunks: string[] = [];
  if (b.power) chunks.push(`+${b.power} лс`);
  if (b.powerPct) chunks.push(`+${b.powerPct}% лс`);
  if (b.torque) chunks.push(`+${b.torque} Нм`);
  if (b.torquePct) chunks.push(`+${b.torquePct}% Нм`);
  if (b.topSpeed) chunks.push(`+${b.topSpeed} км/ч`);
  if (b.topSpeedPct) chunks.push(`+${b.topSpeedPct}% ск.`);
  if (b.accelerationPct) chunks.push(`-${b.accelerationPct}% разгон`);
  if (b.handling) chunks.push(`+${b.handling} упр.`);
  if (b.offroad) chunks.push(`+${b.offroad} прох.`);
  return chunks.join(' · ') || part.description || 'Тюнинг-деталь';
}

const Trade: React.FC<TradeProps> = ({
  roomId,
  playerId,
  username,
  money,
  cars,
  storage,
  offers,
  onRefreshOffers,
  onRefreshPlayer,
  onBack,
  sandbox,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'car' | 'part'>('car');
  const [selectedCar, setSelectedCar] = useState<Car | null>(null);
  const [selectedPart, setSelectedPart] = useState<Part | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [confirmOfferId, setConfirmOfferId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const incomingOffers = offers.filter(
    o => o.sellerId !== playerId && !o.declinedBy.includes(playerId),
  );
  const myOffers = offers.filter(o => o.sellerId === playerId);

  const listedCarIds = new Set(myOffers.filter(o => o.itemType === 'car' && o.car).map(o => o.car!.id));
  const listedPartIds = new Set(myOffers.filter(o => o.itemType === 'part' && o.part).map(o => o.part!.id));

  const sellableCars = cars.filter(c => !c.lockedForTournament && !listedCarIds.has(c.id));
  const sellableParts = storage.filter(
    (item): item is Part => !!item && !('type' in item) && !listedPartIds.has(item.id),
  );

  const handlePublish = async () => {
    setFeedback(null);
    const parsed = parseInt(priceInput.replace(/\s+/g, ''), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFeedback({ type: 'err', text: 'Введите корректную стоимость (больше $0)' });
      return;
    }
    if (!selectedCar && !selectedPart) {
      setFeedback({ type: 'err', text: 'Сначала выберите товар' });
      return;
    }

    setBusy(true);
    try {
      const res = sandbox
        ? await sandbox.onCreateOffer({
            itemType: selectedCar ? 'car' : 'part',
            car: selectedCar || undefined,
            part: selectedPart || undefined,
            price: parsed,
          })
        : await createTradeOffer({
            roomId,
            sellerId: playerId,
            sellerName: username,
            itemType: selectedCar ? 'car' : 'part',
            car: selectedCar || undefined,
            part: selectedPart || undefined,
            price: parsed,
          });
      if (res.error) {
        playEffect('buy-fail');
        setFeedback({ type: 'err', text: res.error });
      } else {
        playEffect('menu');
        setSelectedCar(null);
        setSelectedPart(null);
        setPriceInput('');
        setPickerOpen(false);
        setFeedback({ type: 'ok', text: 'Объявление опубликовано! У других игроков загорелась кнопка ТОРГОВЛЯ.' });
        await onRefreshOffers();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (offer: TradeOffer) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = sandbox ? await sandbox.onCancelOffer(offer) : await cancelTradeOffer(offer);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        playEffect('menu');
        setFeedback({ type: 'ok', text: 'Товар снят с продажи.' });
        await onRefreshOffers();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async (offer: TradeOffer) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = sandbox ? await sandbox.onDeclineOffer(offer) : await declineTradeOffer(offer, playerId);
      if (res.error) {
        setFeedback({ type: 'err', text: res.error });
      } else {
        playEffect('menu');
        setConfirmOfferId(null);
        await onRefreshOffers();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBuy = async (offer: TradeOffer) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = sandbox ? await sandbox.onBuyOffer(offer) : await buyTradeOffer(offer, playerId);
      if (res.error) {
        playEffect('buy-fail');
        setFeedback({ type: 'err', text: res.error });
      } else {
        playEffect(offer.itemType === 'car' ? 'buy-car' : 'buy-part');
        setConfirmOfferId(null);
        const dest = offer.itemType === 'car' ? 'в ваш гараж' : 'на ваш склад';
        const title = offer.itemType === 'car' ? offer.car?.name : offer.part?.name;
        setFeedback({ type: 'ok', text: `Покупка совершена! ${title} перенесён(а) ${dest}.` });
        await Promise.all([onRefreshOffers(), onRefreshPlayer()]);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3 max-w-4xl mx-auto text-[8px] space-y-3">
      <div className="pixel-card p-3 flex items-center justify-between">
        <div>
          <h2 className="text-[11px] text-[#ffdd00]">🤝 ТОРГОВЛЯ МЕЖДУ ИГРОКАМИ</h2>
          <p className="text-[7px] text-[#888] mt-1">
            Продавайте машины и детали со склада напрямую соперникам
          </p>
        </div>
        <button
          onClick={onBack}
          className="retro-btn text-[8px] py-1.5 px-3"
          style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}
        >
          ← НАЗАД
        </button>
      </div>

      {feedback && (
        <div
          className="pixel-card p-2 text-[8px]"
          style={{
            borderColor: feedback.type === 'ok' ? '#00ff88' : '#ff4444',
            color: feedback.type === 'ok' ? '#00ff88' : '#ff6666',
            backgroundColor: feedback.type === 'ok' ? '#0a2216' : '#260d0d',
          }}
        >
          {feedback.text}
        </div>
      )}

      {/* === ВХОДЯЩИЕ ПРЕДЛОЖЕНИЯ ОТ ДРУГИХ ИГРОКОВ === */}
      <div className="pixel-card p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[9px] text-[#00ffaa]">
            🔥 АКТИВНЫЕ ПРЕДЛОЖЕНИЯ ({incomingOffers.length})
          </h3>
          <span className="text-[#00ff00]">ВАШ БАЛАНС: <AnimatedMoney value={money} /></span>
        </div>

        {incomingOffers.length === 0 ? (
          <div className="text-[#666] py-3 text-center">
            Сейчас нет активных предложений от других игроков.
          </div>
        ) : (
          <div className="space-y-2.5">
            {incomingOffers.map(offer => {
              const isCar = offer.itemType === 'car' && !!offer.car;
              const itemName = isCar ? offer.car!.name : offer.part?.name || 'Товар';
              const canAfford = money >= offer.price;
              const isConfirming = confirmOfferId === offer.id;
              const stats = isCar && offer.car ? getEffectiveStats(offer.car) : null;

              return (
                <div
                  key={offer.id}
                  className="pixel-card p-3 bg-[#101028] space-y-2"
                  style={{ borderColor: '#ffdd00' }}
                >
                  <div className="text-[9px] text-[#fff] leading-relaxed">
                    Игрок <span className="text-[#00ddff] font-bold">{offer.sellerName}</span> предлагает купить{' '}
                    <span className="text-[#ffdd00] font-bold">
                      {isCar ? `🚗 ${itemName}` : `🔧 ${itemName}`}
                    </span>{' '}
                    по цене <span className="text-[#00ff00] font-bold">${offer.price.toLocaleString()}</span>
                  </div>

                  {isCar && offer.car && stats && (
                    <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center bg-[#0a0a1a] p-2 border border-[#26264a]">
                      <div className="w-full sm:w-44 aspect-[2/1] flex-shrink-0 overflow-hidden border border-[#333] bg-[#000]">
                        <CarImage car={offer.car} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 text-[7px] text-[#bbb] space-y-1">
                        <div>
                          Класс: <b className="text-[#fff]">{offer.car.carClass || '—'}</b> · Эпоха:{' '}
                          <b className="text-[#fff]">{offer.car.year || offer.car.epoch || '—'}</b> · Деталей:{' '}
                          <b className="text-[#00ffaa]">{offer.car.installedParts?.length || 0}</b>
                        </div>
                        <div className="text-[#99ccff]">
                          ЛС: {stats.power} · Момент: {stats.torque} · Скор: {stats.topSpeed} · 0-100: {stats.acceleration}с · Упр: {stats.handling} · Прох: {stats.offroad}
                        </div>
                      </div>
                    </div>
                  )}

                  {!isCar && offer.part && (
                    <div className="bg-[#0a0a1a] p-2 border border-[#26264a] text-[7px] text-[#bbb]">
                      <span className="text-[#ffdd00]">{offer.part.icon || '🔧'} {offer.part.name}</span>
                      {offer.part.brand && <span className="text-[#888]"> ({offer.part.brand})</span>}
                      <div className="text-[#88ffaa] mt-1">{formatPartBoosts(offer.part)}</div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!isConfirming ? (
                      <button
                        disabled={busy || !canAfford}
                        onClick={() => setConfirmOfferId(offer.id)}
                        className="retro-btn text-[8px] py-1.5 px-3"
                        style={{
                          backgroundColor: canAfford ? '#003818' : '#1a1a1a',
                          border: `2px solid ${canAfford ? '#00ff88' : '#444'}`,
                          color: canAfford ? '#00ff88' : '#666',
                        }}
                      >
                        {canAfford ? `✅ КУПИТЬ ($${offer.price.toLocaleString()})` : '💰 НЕ ХВАТАЕТ ДЕНЕГ'}
                      </button>
                    ) : (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => handleConfirmBuy(offer)}
                          className="retro-btn text-[8px] py-1.5 px-3"
                          style={{
                            backgroundColor: '#005522',
                            border: '2px solid #00ff88',
                            color: '#ffffff',
                          }}
                        >
                          ✅ ПОДТВЕРДИТЬ ПОКУПКУ (${offer.price.toLocaleString()})
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => setConfirmOfferId(null)}
                          className="retro-btn text-[8px] py-1.5 px-2.5"
                          style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#aaa' }}
                        >
                          ОТМЕНА
                        </button>
                      </>
                    )}

                    <button
                      disabled={busy}
                      onClick={() => handleDecline(offer)}
                      className="retro-btn text-[8px] py-1.5 px-3"
                      style={{ backgroundColor: '#2a0f12', border: '2px solid #ff5555', color: '#ff8888' }}
                    >
                      ❌ ОТКАЗАТЬСЯ
                    </button>

                    <button
                      disabled={busy}
                      onClick={onBack}
                      className="retro-btn text-[8px] py-1.5 px-3"
                      style={{ backgroundColor: '#1a1a2e', border: '2px solid #7788aa', color: '#bbccff' }}
                    >
                      ⏳ ПОКА НЕ ИНТЕРЕСНО
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* === ВЫСТАВИТЬ ТОВАР НА ПРОДАЖУ === */}
      <div className="pixel-card p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-[9px] text-[#00aaff]">📢 ВЫСТАВИТЬ ТОВАР НА ПРОДАЖУ</h3>
          <button
            disabled={busy}
            onClick={() => {
              setPickerOpen(v => !v);
              setFeedback(null);
            }}
            className="retro-btn text-[8px] py-1 px-3"
            style={{ backgroundColor: '#122240', border: '2px solid #00aaff', color: '#00ddff' }}
          >
            {pickerOpen ? '▲ СКРЫТЬ ВЫБОР' : '➕ ВЫБРАТЬ ТОВАР'}
          </button>
        </div>

        {pickerOpen && (
          <div className="bg-[#0b0b1c] border border-[#2c2c50] p-2.5 space-y-2">
            <div className="flex gap-2">
              <button
                onClick={() => setPickerTab('car')}
                className="retro-btn text-[8px] py-1 px-3"
                style={{
                  backgroundColor: pickerTab === 'car' ? '#1e2c55' : '#121226',
                  border: `2px solid ${pickerTab === 'car' ? '#00ddff' : '#333'}`,
                  color: pickerTab === 'car' ? '#fff' : '#888',
                }}
              >
                🚗 МАШИНЫ ({sellableCars.length})
              </button>
              <button
                onClick={() => setPickerTab('part')}
                className="retro-btn text-[8px] py-1 px-3"
                style={{
                  backgroundColor: pickerTab === 'part' ? '#1e2c55' : '#121226',
                  border: `2px solid ${pickerTab === 'part' ? '#00ddff' : '#333'}`,
                  color: pickerTab === 'part' ? '#fff' : '#888',
                }}
              >
                🔧 ДЕТАЛИ СО СКЛАДА ({sellableParts.length})
              </button>
            </div>

            {pickerTab === 'car' && (
              sellableCars.length === 0 ? (
                <div className="text-[#666] py-2">Нет доступных машин для продажи.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {sellableCars.map(car => {
                    const isSel = selectedCar?.id === car.id;
                    return (
                      <button
                        key={car.id}
                        type="button"
                        onClick={() => {
                          setSelectedCar(car);
                          setSelectedPart(null);
                          setPriceInput(String(car.price || 5000));
                        }}
                        className="text-left p-2 flex items-center gap-2 border transition-colors"
                        style={{
                          backgroundColor: isSel ? '#1a2e45' : '#101024',
                          borderColor: isSel ? '#00ffaa' : '#2a2a48',
                        }}
                      >
                        <div className="w-20 h-10 flex-shrink-0 overflow-hidden bg-black border border-[#333]">
                          <CarImage car={car} className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[#fff] truncate">{car.name}</div>
                          <div className="text-[7px] text-[#888]">
                            {car.year || car.epoch} · Деталей: {car.installedParts?.length || 0}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            )}

            {pickerTab === 'part' && (
              sellableParts.length === 0 ? (
                <div className="text-[#666] py-2">
                  На складе нет деталей (призовые детали можно выиграть в Бонусной гонке Мировой Серии).
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {sellableParts.map(part => {
                    const isSel = selectedPart?.id === part.id;
                    return (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => {
                          setSelectedPart(part);
                          setSelectedCar(null);
                          setPriceInput(String(part.price || 3000));
                        }}
                        className="text-left p-2 border transition-colors"
                        style={{
                          backgroundColor: isSel ? '#1a2e45' : '#101024',
                          borderColor: isSel ? '#00ffaa' : '#2a2a48',
                        }}
                      >
                        <div className="text-[#ffdd00]">{part.icon || '🔧'} {part.name}</div>
                        <div className="text-[7px] text-[#88ffaa] mt-0.5">{formatPartBoosts(part)}</div>
                      </button>
                    );
                  })}
                </div>
              )
            )}
          </div>
        )}

        {(selectedCar || selectedPart) && (
          <div className="bg-[#121830] border-2 border-[#00ffaa] p-2.5 space-y-2">
            <div className="text-[#fff]">
              Выбран товар:{' '}
              <b className="text-[#ffdd00]">
                {selectedCar ? `🚗 ${selectedCar.name}` : `🔧 ${selectedPart?.name}`}
              </b>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[#aaa]">Стоимость ($):</label>
              <input
                type="number"
                min={1}
                step={100}
                value={priceInput}
                onChange={e => setPriceInput(e.target.value)}
                placeholder="Введите цену"
                className="bg-[#0a0a1a] border border-[#444] px-2 py-1 text-[#00ff00] w-36"
              />
              <button
                disabled={busy}
                onClick={handlePublish}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#003818', border: '2px solid #00ff88', color: '#00ff88' }}
              >
                📢 ОБЪЯВИТЬ ПРОДАЖУ
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  setSelectedCar(null);
                  setSelectedPart(null);
                  setPriceInput('');
                }}
                className="retro-btn text-[8px] py-1.5 px-2.5"
                style={{ backgroundColor: '#1a1a2e', border: '2px solid #555', color: '#aaa' }}
              >
                ОТМЕНА
              </button>
            </div>
          </div>
        )}
      </div>

      {/* === МОИ АКТИВНЫЕ ОБЪЯВЛЕНИЯ === */}
      {myOffers.length > 0 && (
        <div className="pixel-card p-3 space-y-2">
          <h3 className="text-[9px] text-[#ffaa00]">📋 МОИ АКТИВНЫЕ ПРОДАЖИ ({myOffers.length})</h3>
          <div className="space-y-1.5">
            {myOffers.map(offer => {
              const title = offer.itemType === 'car' ? `🚗 ${offer.car?.name}` : `🔧 ${offer.part?.name}`;
              return (
                <div
                  key={offer.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-[#0e0e22] border border-[#333] p-2"
                >
                  <div>
                    <span className="text-[#fff]">{title}</span>
                    <span className="text-[#00ff00] ml-2 font-bold">${offer.price.toLocaleString()}</span>
                  </div>
                  <button
                    disabled={busy}
                    onClick={() => handleCancel(offer)}
                    className="retro-btn text-[8px] py-1 px-2.5"
                    style={{ backgroundColor: '#2c1010', border: '2px solid #ff5555', color: '#ff8888' }}
                  >
                    ❌ СНЯТЬ С ПРОДАЖИ
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default Trade;
