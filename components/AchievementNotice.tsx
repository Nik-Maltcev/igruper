import React, { useEffect } from 'react';
import { ClaimedAchievement } from '../types';
import { ACHIEVEMENTS } from '../services/achievements';
import { playEffect } from '../services/sound';

interface AchievementNoticeProps {
  achievement: ClaimedAchievement;
  isCurrentPlayer: boolean;
  onClose: () => void;
}

/**
 * Всплывающее оповещение о получении достижения кем-либо в комнате.
 * Показывается всем игрокам (в том числе тем, кто был оффлайн — сразу при заходе в игру).
 */
const AchievementNotice: React.FC<AchievementNoticeProps> = ({
  achievement,
  isCurrentPlayer,
  onClose,
}) => {
  const def = ACHIEVEMENTS.find(a => a.id === achievement.achievementId);

  useEffect(() => {
    playEffect('rewards');
  }, [achievement.achievementId]);

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[110] p-4">
      <div
        className="pixel-card p-5 max-w-md w-full text-center space-y-3"
        style={{
          borderColor: isCurrentPlayer ? '#00ffaa' : '#ffdd00',
          borderWidth: '3px',
          boxShadow: isCurrentPlayer
            ? '0 0 24px rgba(0, 255, 170, 0.35)'
            : '0 0 24px rgba(255, 221, 0, 0.35)',
        }}
      >
        <div className="text-3xl">{def?.icon || '🏆'}</div>
        <h3
          className="text-sm retro-title"
          style={{ color: isCurrentPlayer ? '#00ffaa' : '#ffdd00' }}
        >
          🏆 ДОСТИЖЕНИЕ ПОЛУЧЕНО!
        </h3>

        <div className="bg-[#111128] border border-[#333] p-3 space-y-2">
          <div className="text-[11px] text-[#fff] font-bold">
            «{achievement.title}»
          </div>
          <div className="text-[8px] text-[#aaa] leading-relaxed">
            {achievement.description}
          </div>
        </div>

        <div className="text-[9px] text-white leading-relaxed">
          {isCurrentPlayer ? (
            <>
              Вы первыми выполнили условия и получили награду{' '}
              <span className="text-[#00ff00] font-bold">
                +${achievement.reward.toLocaleString('ru-RU')}
              </span>
              !
            </>
          ) : (
            <>
              Игрок{' '}
              <span className="text-[#00ddff] font-bold">{achievement.winnerName}</span>{' '}
              первым выполнил условия и получил награду{' '}
              <span className="text-[#00ff00] font-bold">
                +${achievement.reward.toLocaleString('ru-RU')}
              </span>
              !
              <div className="text-[7px] text-[#ff6666] mt-1.5">
                Это достижение больше нельзя получить другим игрокам.
              </div>
            </>
          )}
        </div>

        <button onClick={onClose} className="mt-2 w-full retro-btn py-2 text-[10px]">
          ПОНЯТНО
        </button>
      </div>
    </div>
  );
};

export default AchievementNotice;
