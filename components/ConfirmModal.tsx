import React, { useEffect } from 'react';

export interface ConfirmModalProps {
  title: string;
  lines: string[];
  warning?: string;
  confirmLabel?: string;
  confirmColor?: string;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  lines,
  warning,
  confirmLabel = '✔ ПОДТВЕРДИТЬ',
  confirmColor = '#00ff88',
  secondaryAction,
  cancelLabel = '← ОТМЕНА',
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onConfirm, onCancel]);

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center p-4"
      style={{ zIndex: 150 }}
      onClick={onCancel}
    >
      <div
        className="pixel-card p-4 w-full max-w-md space-y-3 text-[8px] sm:text-[9px]"
        style={{
          backgroundColor: '#0e0e24',
          borderColor: confirmColor,
          borderWidth: '2px',
          boxShadow: '0 0 24px rgba(0, 0, 0, 0.85)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-[10px] sm:text-[11px] font-bold" style={{ color: confirmColor }}>
          {title}
        </div>

        <div className="space-y-1.5 text-[#ddd] leading-relaxed">
          {lines.map((line, idx) => (
            <div key={idx}>{line}</div>
          ))}
        </div>

        {warning && (
          <div className="p-2 bg-[#261800] border border-[#ffaa00] text-[7px] sm:text-[8px] text-[#ffdd66] leading-relaxed">
            {warning}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="retro-btn text-[8px] py-1.5 px-3"
            style={{
              backgroundColor: '#1a1a2e',
              border: '2px solid #777',
              color: '#ddd',
            }}
          >
            {cancelLabel}
          </button>

          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{
                backgroundColor: '#141a33',
                border: '2px solid #6699ff',
                color: '#99ccff',
              }}
            >
              {secondaryAction.label}
            </button>
          )}

          <button
            type="button"
            onClick={onConfirm}
            className="retro-btn text-[8px] py-1.5 px-3"
            style={{
              backgroundColor: '#002b18',
              border: `2px solid ${confirmColor}`,
              color: confirmColor,
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
