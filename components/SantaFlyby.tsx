import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { playEffect } from '../services/sound';
import {
  SANTA_BONUS_AMOUNT,
  claimSantaCatch,
  hasCaughtSanta,
  markSantaMissedOnDay,
  resetAdminSantaPreview,
  wasSantaMissedOnDay,
} from '../services/newYear';

interface SantaFlybyProps {
  roomId: string;
  playerId: string;
  username: string;
  currentDay: number;
  isAdmin: boolean;
  onBonusClaimed?: (amount: number, testMode: boolean) => void;
}

const FLIGHT_DURATION_MS = 6200; // 6.2 секунды («секунд пять-семь помельтешил по экрану»)

// Пиксельная упряжка Деда Мороза: олень с красным носом + сани с Дедом Морозом и мешком подарков
const PixelSantaSleigh: React.FC<{ facingLeft: boolean }> = ({ facingLeft }) => (
  <svg
    width="124"
    height="54"
    viewBox="0 0 62 27"
    shapeRendering="crispEdges"
    style={{
      transform: facingLeft ? 'scaleX(-1)' : undefined,
      filter: 'drop-shadow(0 0 8px rgba(255, 220, 80, 0.75))',
    }}
  >
    {/* Волшебные золотые искры позади саней */}
    <rect x="1" y="15" width="2" height="2" fill="#ffee66" />
    <rect x="4" y="11" width="1" height="1" fill="#ffffff" />
    <rect x="3" y="19" width="2" height="1" fill="#ffbb33" />

    {/* Полозья саней (золотые) */}
    <rect x="6" y="22" width="22" height="2" fill="#ffcc33" />
    <rect x="28" y="20" width="2" height="2" fill="#ffcc33" />
    <rect x="10" y="19" width="2" height="3" fill="#ddaa22" />
    <rect x="22" y="19" width="2" height="3" fill="#ddaa22" />

    {/* Кузов красных саней */}
    <rect x="7" y="14" width="20" height="5" fill="#cc1122" />
    <rect x="6" y="12" width="4" height="3" fill="#aa0d1b" />
    <rect x="8" y="14" width="18" height="1" fill="#ffcc33" />

    {/* Мешок с подарками и коробка с лентой */}
    <rect x="8" y="9" width="6" height="5" fill="#33aa55" />
    <rect x="10" y="9" width="2" height="5" fill="#ffdd33" />
    <rect x="8" y="11" width="6" height="1" fill="#ffdd33" />

    {/* Дед Мороз / Санта в красной шапке и белой бороде */}
    <rect x="16" y="10" width="7" height="4" fill="#e01b2d" />
    <rect x="17" y="6" width="5" height="4" fill="#ffdfc4" />
    {/* Белая борода */}
    <rect x="18" y="9" width="5" height="3" fill="#ffffff" />
    <rect x="19" y="12" width="3" height="2" fill="#ffffff" />
    {/* Шапка с помпоном */}
    <rect x="16" y="4" width="6" height="2" fill="#e01b2d" />
    <rect x="16" y="5" width="6" height="1" fill="#ffffff" />
    <rect x="14" y="3" width="2" height="2" fill="#ffffff" />
    {/* Глаз */}
    <rect x="20" y="7" width="1" height="1" fill="#111111" />

    {/* Золотая упряжь к оленю */}
    <rect x="27" y="15" width="14" height="1" fill="#ffdd55" />

    {/* Олень (бегущий в прыжке) */}
    {/* Туловище и ноги */}
    <rect x="41" y="13" width="12" height="5" fill="#9c6234" />
    <rect x="42" y="14" width="9" height="2" fill="#b87844" />
    <rect x="38" y="18" width="3" height="2" fill="#7c4b24" />
    <rect x="36" y="20" width="2" height="2" fill="#5c3618" />
    <rect x="51" y="18" width="3" height="2" fill="#7c4b24" />
    <rect x="54" y="19" width="3" height="2" fill="#5c3618" />
    {/* Хвостик */}
    <rect x="39" y="12" width="2" height="2" fill="#f5e6d3" />
    {/* Шея и голова */}
    <rect x="51" y="9" width="4" height="5" fill="#9c6234" />
    <rect x="53" y="8" width="6" height="4" fill="#b87844" />
    {/* Ветвистые рога */}
    <rect x="52" y="4" width="1" height="4" fill="#e8cfa6" />
    <rect x="50" y="3" width="2" height="2" fill="#e8cfa6" />
    <rect x="54" y="3" width="2" height="3" fill="#e8cfa6" />
    <rect x="56" y="2" width="1" height="2" fill="#e8cfa6" />
    {/* Глаз и светящийся красный нос Рудольфа */}
    <rect x="56" y="9" width="1" height="1" fill="#111111" />
    <rect x="59" y="9" width="2" height="2" fill="#ff2233" />
  </svg>
);

const SantaFlyby: React.FC<SantaFlybyProps> = ({
  roomId,
  playerId,
  username,
  currentDay,
  isAdmin,
  onBonusClaimed,
}) => {
  const [phase, setPhase] = useState<'IDLE' | 'FLYING' | 'CAUGHT' | 'MISSED'>('IDLE');
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 12, y: 28 });
  const [facingLeft, setFacingLeft] = useState(false);
  const [progressPct, setProgressPct] = useState(100);
  const [caughtNote, setCaughtNote] = useState<string>('');
  const [runNonce, setRunNonce] = useState(0);

  const claimingRef = useRef(false);
  const prevXRef = useRef(12);

  // Проверяем при входе в Гараж: если игрок ещё НЕ ловил однократного Деда Мороза (и не упустил его сегодня), запускаем вылет!
  useEffect(() => {
    let cancelled = false;
    claimingRef.current = false;

    (async () => {
      const alreadyCaught = await hasCaughtSanta(roomId, playerId);
      if (cancelled) return;
      if (alreadyCaught) {
        setPhase('IDLE');
        return;
      }
      if (wasSantaMissedOnDay(roomId, playerId, currentDay)) {
        setPhase('IDLE');
        return;
      }
      // Небольшая пауза 350 мс после открытия Гаража, чтобы игрок увидел экран и тут же вылетел Дед Мороз!
      setTimeout(() => {
        if (!cancelled) {
          const startX = Math.random() < 0.5 ? 6 : 70;
          const startY = 18 + Math.random() * 54;
          prevXRef.current = startX;
          setPos({ x: startX, y: startY });
          setFacingLeft(startX > 50);
          setProgressPct(100);
          setPhase('FLYING');
        }
      }, 350);
    })();

    return () => {
      cancelled = true;
    };
  }, [roomId, playerId, currentDay, runNonce]);

  // Хаотичное быстрое движение «как муха» в течение ~6.2 секунд
  useEffect(() => {
    if (phase !== 'FLYING') return;

    const startedAt = Date.now();

    const pickNextHop = () => {
      // Мечется зигзагами по всему экрану (в пределах 5%..72% ширины и 15%..75% высоты)
      setPos((prev) => {
        let nx = 5 + Math.random() * 67;
        // Гарантируем ощутимый рывок в сторону, как у мухи
        if (Math.abs(nx - prev.x) < 20) {
          nx = prev.x < 40 ? Math.min(72, prev.x + 25 + Math.random() * 22) : Math.max(5, prev.x - 25 - Math.random() * 22);
        }
        const ny = 15 + Math.random() * 60;
        setFacingLeft(nx < prevXRef.current);
        prevXRef.current = nx;
        return { x: nx, y: ny };
      });
    };

    // Первый рывок сразу через 60 мс
    const firstHop = setTimeout(pickNextHop, 60);
    // Каждые 430 мс меняет траекторию
    const hopInterval = setInterval(pickNextHop, 430);

    const progressTimer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const left = Math.max(0, 100 - (elapsed / FLIGHT_DURATION_MS) * 100);
      setProgressPct(left);
      if (elapsed >= FLIGHT_DURATION_MS) {
        clearInterval(progressTimer);
        clearInterval(hopInterval);
        if (!claimingRef.current) {
          markSantaMissedOnDay(roomId, playerId, currentDay);
          setPhase('MISSED');
          setTimeout(() => setPhase('IDLE'), 2200);
        }
      }
    }, 60);

    return () => {
      clearTimeout(firstHop);
      clearInterval(hopInterval);
      clearInterval(progressTimer);
    };
  }, [phase, roomId, playerId, currentDay]);

  const handleCatch = useCallback(
    async (e: React.MouseEvent | React.TouchEvent) => {
      e.stopPropagation();
      e.preventDefault();
      if (phase !== 'FLYING' || claimingRef.current) return;
      claimingRef.current = true;
      playEffect('rewards');

      const res = await claimSantaCatch(roomId, playerId, username);
      if (res.awarded) {
        setCaughtNote(
          res.testMode
            ? `🎅 ПОЙМАЛ ДЕДА МОРОЗА! +$${SANTA_BONUS_AMOUNT} (ТЕСТ АДМИНА)`
            : `🎅 ПОЙМАЛ ДЕДА МОРОЗА! +$${SANTA_BONUS_AMOUNT} 🎁`,
        );
        setPhase('CAUGHT');
        onBonusClaimed?.(SANTA_BONUS_AMOUNT, res.testMode);
        setTimeout(() => setPhase('IDLE'), 3200);
      } else {
        setPhase('IDLE');
      }
    },
    [phase, roomId, playerId, username, onBonusClaimed],
  );

  const handleAdminReplay = () => {
    resetAdminSantaPreview(roomId, playerId);
    setRunNonce((n) => n + 1);
  };

  return (
    <>
      {/* Админ-кнопка для повторной проверки вылета Деда Мороза прямо в Гараже */}
      {isAdmin && (
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            onClick={handleAdminReplay}
            className="retro-btn text-[7px] py-1 px-2.5"
            style={{
              backgroundColor: '#2a0f18',
              border: '1px solid #ff5577',
              color: '#ffbbcc',
            }}
            title="Сбросить однократный флаг в админ-превью и запустить упряжку Санты заново"
          >
            🎅 ТЕСТ САНТЫ ЗАНОВО (ADMIN)
          </button>
        </div>
      )}

      {phase !== 'IDLE' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 pointer-events-none select-none overflow-hidden"
            style={{ zIndex: 170 }}
          >
            {/* Плашка сверху «ПОЙМАЙ ДЕДА МОРОЗА!» */}
            {phase === 'FLYING' && (
              <div className="flex justify-center pt-10 sm:pt-12 px-3">
                <div
                  className="pixel-card px-4 py-2 text-center space-y-1.5"
                  style={{
                    backgroundColor: '#240b14',
                    borderColor: '#ffcc33',
                    borderWidth: '2px',
                    boxShadow: '0 0 18px rgba(255, 204, 51, 0.55)',
                  }}
                >
                  <div className="text-[9px] sm:text-[11px] text-[#ffee66] font-bold animate-pulse">
                    🎅 ПОЙМАЙ ДЕДА МОРОЗА! (+${SANTA_BONUS_AMOUNT})
                  </div>
                  <div className="w-48 sm:w-64 h-1.5 bg-[#12060a] border border-[#663322] mx-auto overflow-hidden">
                    <div
                      className="h-full bg-[#00ff88] transition-all duration-75"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Сама летающая упряжка Санта-Клауса («как муха») */}
            {phase === 'FLYING' && (
              <button
                type="button"
                onMouseDown={handleCatch}
                onTouchStart={handleCatch}
                onClick={handleCatch}
                className="pointer-events-auto cursor-pointer p-2 bg-transparent border-0 focus:outline-none active:scale-90"
                style={{
                  position: 'absolute',
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  transition: 'left 410ms cubic-bezier(0.35, 0.85, 0.45, 1.05), top 410ms cubic-bezier(0.35, 0.85, 0.45, 1.05)',
                  touchAction: 'manipulation',
                }}
                title="Жми скорее! +$500"
              >
                <PixelSantaSleigh facingLeft={facingLeft} />
              </button>
            )}

            {/* Победный салют при поимке */}
            {phase === 'CAUGHT' && (
              <div className="flex justify-center pt-14 px-4">
                <div
                  className="pixel-card px-5 py-3 text-center space-y-1 animate-bounce"
                  style={{
                    backgroundColor: '#092b1a',
                    borderColor: '#00ff88',
                    borderWidth: '3px',
                    boxShadow: '0 0 24px rgba(0, 255, 136, 0.65)',
                  }}
                >
                  <div className="text-lg">🎄🎁🎅</div>
                  <div className="text-[10px] sm:text-[12px] text-[#00ffaa] font-bold">{caughtNote}</div>
                </div>
              </div>
            )}

            {/* Если не успел поймать за 6 секунд */}
            {phase === 'MISSED' && (
              <div className="flex justify-center pt-14 px-4">
                <div
                  className="pixel-card px-4 py-2 text-center"
                  style={{
                    backgroundColor: '#1e1424',
                    borderColor: '#ff8866',
                    borderWidth: '2px',
                  }}
                >
                  <div className="text-[9px] sm:text-[10px] text-[#ffbb99]">
                    🎅 Хо-хо-хо! Дед Мороз улетел!
                  </div>
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};

export default SantaFlyby;
