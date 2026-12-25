import React from 'react';
import { DailyStatusSummary } from '../services/dailyStatus';
import { View } from '../types';

interface DailyActionStatusProps {
  status: DailyStatusSummary;
  onNavigate?: (view: View) => void;
}

const DailyActionStatus: React.FC<DailyActionStatusProps> = ({ status, onNavigate }) => {
  const borderColor = status.allDone ? '#00cc66' : '#ffbb33';
  const bgColor = status.allDone ? '#0a2216' : '#211a08';
  const titleColor = status.allDone ? '#00ff88' : '#ffdd55';

  return (
    <div
      className="pixel-card p-2.5 space-y-1.5"
      style={{
        backgroundColor: bgColor,
        borderColor,
        borderWidth: '2px',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[8px] sm:text-[9px] font-bold" style={{ color: titleColor }}>
          {status.headline}
        </div>
        {status.suggestedAction && onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate(status.suggestedAction!.view)}
            className="retro-btn text-[7px] py-1 px-2.5"
            style={{
              backgroundColor: '#14142b',
              border: `1px solid ${borderColor}`,
              color: titleColor,
            }}
          >
            {status.suggestedAction.label}
          </button>
        )}
      </div>

      <div className="space-y-1 text-[7px] sm:text-[8px] text-[#ddd] leading-relaxed">
        {status.lines.map((line, idx) => (
          <div key={idx}>• {line}</div>
        ))}
      </div>
    </div>
  );
};

export default DailyActionStatus;
