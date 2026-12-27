import React, { useEffect, useRef, useState } from 'react';

interface AnimatedMoneyProps {
  value: number;
  className?: string;
}

/**
 * Живой аркадный счётчик денег: при каждом списании или начислении
 * прокручивает цифры, моргает цветом и показывает плашку дельты (−$700 / +$5,000).
 */
const AnimatedMoney: React.FC<AnimatedMoneyProps> = ({ value, className = '' }) => {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const [delta, setDelta] = useState<number | null>(null);
  const [flash, setFlash] = useState<'spend' | 'gain' | null>(null);
  const prevValueRef = useRef<number>(value);

  useEffect(() => {
    const from = prevValueRef.current;
    const to = value;
    if (from === to) return;
    prevValueRef.current = to;

    const diff = to - from;
    setDelta(diff);
    setFlash(diff < 0 ? 'spend' : 'gain');

    const durationMs = 700;
    const start = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(Math.round(from + diff * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayValue(to);
      }
    };
    rafId = requestAnimationFrame(step);

    const flashTimer = setTimeout(() => setFlash(null), 1500);
    const deltaTimer = setTimeout(() => setDelta(null), 2600);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(flashTimer);
      clearTimeout(deltaTimer);
    };
  }, [value]);

  const colorStyle =
    flash === 'spend'
      ? { color: '#ff6677', textShadow: '0 0 10px rgba(255, 68, 102, 0.9)' }
      : flash === 'gain'
        ? { color: '#55ffaa', textShadow: '0 0 10px rgba(0, 255, 136, 0.9)' }
        : undefined;

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <span
        className={`tabular-nums transition-colors ${flash ? 'animate-pulse font-bold' : ''}`}
        style={colorStyle}
      >
        💰 ${displayValue.toLocaleString()}
      </span>
      {delta !== null && delta !== 0 && (
        <span
          className="px-1.5 py-0.5 text-[8px] font-bold tabular-nums animate-bounce"
          style={{
            backgroundColor: delta < 0 ? '#330812' : '#062b17',
            border: `1px solid ${delta < 0 ? '#ff4466' : '#00ff88'}`,
            color: delta < 0 ? '#ff7788' : '#44ffaa',
            boxShadow: '2px 2px 0 #000',
          }}
        >
          {delta < 0 ? `−$${Math.abs(delta).toLocaleString()}` : `+$${delta.toLocaleString()}`}
        </span>
      )}
    </span>
  );
};

export default AnimatedMoney;
