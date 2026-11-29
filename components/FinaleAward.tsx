import React, { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { FinalStanding } from '../types';
import { awardTrophy, getUserTrophies } from '../services/auth';
import { playEffect } from '../services/sound';

interface FinaleAwardProps {
  roomId: string;
  standings: FinalStanding[];
  playerId?: string;
  authUser?: User | null;
  onTrophyAwarded?: (user: User) => void;
  onExitGame: () => Promise<void> | void;
}

const FinaleAward: React.FC<FinaleAwardProps> = ({
  roomId,
  standings,
  playerId,
  authUser,
  onTrophyAwarded,
  onExitGame,
}) => {
  const [exiting, setExiting] = useState(false);
  const [trophyCount, setTrophyCount] = useState<number>(() => getUserTrophies(authUser));
  const awardedRef = useRef(false);

  const firstPlace = standings.filter((s) => s.place === 1);
  const secondPlace = standings.filter((s) => s.place === 2);
  const thirdPlace = standings.filter((s) => s.place === 3);
  const others = standings.filter((s) => s.place > 3);

  const isMeChampion = firstPlace.some(
    (s) => (playerId && s.playerId === playerId) || (authUser && s.authUid === authUser.id),
  );

  useEffect(() => {
    playEffect('rewards');
  }, []);

  // Присуждаем кубок победителю (1-е место) — идемпотентно по roomId
  useEffect(() => {
    if (!isMeChampion || !authUser || !roomId || awardedRef.current) return;
    awardedRef.current = true;
    awardTrophy(authUser, roomId).then((res) => {
      setTrophyCount(res.trophies);
      if (res.awarded && onTrophyAwarded) {
        onTrophyAwarded(res.user);
      }
    });
  }, [isMeChampion, authUser, roomId, onTrophyAwarded]);

  const handleExit = async () => {
    if (exiting) return;
    setExiting(true);
    try {
      await onExitGame();
    } finally {
      setExiting(false);
    }
  };

  const renderPodiumNames = (entries: FinalStanding[], accentColor: string) => {
    if (entries.length === 0) {
      return <div className="text-[8px] text-[#555]">—</div>;
    }
    return (
      <div className="flex flex-col items-center gap-1">
        {entries.map((entry) => {
          const isMe =
            (playerId && entry.playerId === playerId) ||
            (authUser && entry.authUid === authUser.id);
          return (
            <div key={entry.playerId} className="text-center">
              <div
                className="text-[10px] sm:text-[12px] font-bold break-words px-1"
                style={{
                  color: isMe ? '#00ffaa' : accentColor,
                  textShadow: '0 2px 6px rgba(0,0,0,0.95)',
                }}
              >
                {entry.username}
              </div>
              <div
                className="text-[8px] text-[#ddd]"
                style={{ textShadow: '0 1px 4px rgba(0,0,0,0.95)' }}
              >
                {entry.points} очк.
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="p-4 max-w-4xl mx-auto text-white">
      <div
        className="pixel-card p-0 overflow-hidden relative"
        style={{ borderColor: '#ffdd00', borderWidth: '3px' }}
      >
        {/* Фоновая картинка награждения */}
        <div
          className="relative px-4 pt-6 pb-8"
          style={{
            backgroundImage:
              'linear-gradient(to bottom, rgba(10,10,26,0.65) 0%, rgba(10,10,26,0.45) 45%, rgba(10,10,26,0.92) 100%), url(/finale-podium.jpg)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            minHeight: '420px',
          }}
        >
          {/* Заголовок */}
          <div className="text-center mb-6">
            <div className="text-[9px] text-[#ffaa00] tracking-widest mb-1">
              ЧЕМПИОНАТ ЗАВЕРШЁН
            </div>
            <h2
              className="text-lg sm:text-2xl retro-title text-[#ffdd00]"
              style={{ textShadow: '0 0 12px rgba(255,221,0,0.6), 2px 2px 0 #000' }}
            >
              🏆 НАГРАЖДЕНИЕ 🏆
            </h2>
          </div>

          {/* Пьедестал: 2 — 1 — 3 */}
          <div className="flex items-end justify-center gap-2 sm:gap-4 max-w-2xl mx-auto mt-6">
            {/* 2 место */}
            <div className="flex-1 flex flex-col items-center">
              <div className="mb-2 min-h-[44px] flex flex-col justify-end">
                {renderPodiumNames(secondPlace, '#e0e0e0')}
              </div>
              <div
                className="w-full flex flex-col items-center justify-center border-2 border-[#cccccc]"
                style={{
                  height: '115px',
                  background:
                    'linear-gradient(180deg, rgba(180,180,195,0.35) 0%, rgba(45,45,60,0.92) 100%)',
                  boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.35), 0 4px 12px rgba(0,0,0,0.7)',
                }}
              >
                <div className="text-2xl sm:text-3xl font-bold text-[#e0e0e0]">2</div>
                <div className="text-[7px] text-[#bbb] mt-1">СЕРЕБРО</div>
              </div>
            </div>

            {/* 1 место */}
            <div className="flex-1 flex flex-col items-center">
              <div
                className="text-3xl sm:text-4xl mb-1 animate-bounce"
                style={{ filter: 'drop-shadow(0 0 10px rgba(255,221,0,0.85))' }}
              >
                🏆
              </div>
              <div className="mb-2 min-h-[48px] flex flex-col justify-end">
                {renderPodiumNames(firstPlace, '#ffdd00')}
              </div>
              <div
                className="w-full flex flex-col items-center justify-center border-2 border-[#ffdd00]"
                style={{
                  height: '155px',
                  background:
                    'linear-gradient(180deg, rgba(255,215,0,0.4) 0%, rgba(80,55,0,0.92) 100%)',
                  boxShadow: 'inset 0 2px 0 rgba(255,255,200,0.5), 0 0 20px rgba(255,215,0,0.35)',
                }}
              >
                <div className="text-3xl sm:text-4xl font-bold text-[#ffdd00]">1</div>
                <div className="text-[7px] text-[#ffdd00] mt-1">ЧЕМПИОН</div>
              </div>
            </div>

            {/* 3 место */}
            <div className="flex-1 flex flex-col items-center">
              <div className="mb-2 min-h-[44px] flex flex-col justify-end">
                {renderPodiumNames(thirdPlace, '#e59a54')}
              </div>
              <div
                className="w-full flex flex-col items-center justify-center border-2 border-[#cd7f32]"
                style={{
                  height: '85px',
                  background:
                    'linear-gradient(180deg, rgba(205,127,50,0.35) 0%, rgba(55,30,10,0.92) 100%)',
                  boxShadow: 'inset 0 2px 0 rgba(255,200,140,0.3), 0 4px 12px rgba(0,0,0,0.7)',
                }}
              >
                <div className="text-2xl sm:text-3xl font-bold text-[#e59a54]">3</div>
                <div className="text-[7px] text-[#cd7f32] mt-1">БРОНЗА</div>
              </div>
            </div>
          </div>

          {/* Баннер о присуждении кубка победителю */}
          {isMeChampion && (
            <div
              className="mt-6 max-w-lg mx-auto px-4 py-2.5 text-center border-2 border-[#ffdd00]"
              style={{ backgroundColor: 'rgba(51, 34, 0, 0.92)' }}
            >
              <div className="text-[10px] text-[#ffdd00] font-bold">
                🏆 ПОЗДРАВЛЯЕМ! ВАМ ПРИСУЖДЁН КУБОК ЧЕМПИОНА!
              </div>
              <div className="text-[8px] text-[#ddd] mt-1">
                Значок кубка ({trophyCount > 0 ? trophyCount : 1}) закреплён за вашим аккаунтом и сохранится в следующих играх.
              </div>
            </div>
          )}
        </div>

        {/* Остальные участники (4+ места), если игроков больше 3 */}
        {others.length > 0 && (
          <div className="px-4 py-3 bg-[#0a0a14] border-t border-[#333]">
            <div className="text-[8px] text-[#888] mb-2 text-center">ОСТАЛЬНЫЕ УЧАСТНИКИ</div>
            <div className="flex flex-col gap-1 max-w-lg mx-auto">
              {others.map((s) => (
                <div
                  key={s.playerId}
                  className="flex justify-between items-center text-[9px] px-2 py-1 border border-[#222] bg-[#111]"
                >
                  <span>
                    <span className="text-[#888] mr-2">#{s.place}</span>
                    <span className="text-white">{s.username}</span>
                  </span>
                  <span className="text-[#aaa]">
                    {s.points} очк. · ${s.money.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Кнопка выхода из игры */}
        <div className="p-4 bg-[#0d0d1c] border-t border-[#333]">
          <button
            onClick={handleExit}
            disabled={exiting}
            className="w-full retro-btn py-3 text-[12px]"
            style={{
              backgroundColor: '#331111',
              border: '2px solid #ffaa00',
              color: '#ffdd00',
            }}
          >
            {exiting ? 'ВЫХОД...' : '🚪 ВЫЙТИ ИЗ ИГРЫ'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default FinaleAward;
