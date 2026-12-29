import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Car } from '../types';

// Особые метки — единственные, что выделяются цветом
const SPECIAL_TAGS = ['muscle car', 'комфорт', 'коллекция', 'автоспорт', 'widow maker', 'hot hatch'];
const COUNTRIES = ['сша', 'германия', 'франция', 'италия', 'япония', 'ссср'];
const BODY_TYPES = ['хэтчбек', 'купе', 'седан', 'внедорожник'];
// Тег вида «класс B» / «классb» дублирует поле carClass — в списке меток не показывается
const CLASS_TAG_RE = /^класс\s*([a-z])$/i;

/**
 * Метки машины в каноническом порядке:
 *   класс, эпоха, кузов, редкость, страна — без выделения,
 *   далее особые метки — оранжевым (а «автоспорт» — кликабельная плашка с подсказкой),
 *   прочие неизвестные теги — серыми.
 * Класс/эпоха/редкость берутся из полей машины, кузов/страна/особые — из тегов,
 * поэтому теги «класс B» и «00» (эпоха 2000-х у машин с epoch = 0) не дублируют поля.
 */
const CarTags: React.FC<{ car: Car }> = ({ car }) => {
  const [showAutosportInfo, setShowAutosportInfo] = useState(false);

  useEffect(() => {
    if (!showAutosportInfo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        setShowAutosportInfo(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAutosportInfo]);

  let country: string | null = null;
  let body: string | null = null;
  let classFromTag: string | null = null;
  let epochFromTag: string | null = null;
  const special: string[] = [];
  const other: string[] = [];

  for (const tag of car.tags || []) {
    const lower = tag.toLowerCase();
    const classMatch = CLASS_TAG_RE.exec(lower);
    if (classMatch) {
      if (!classFromTag) classFromTag = classMatch[1].toUpperCase();
    } else if (lower === '00') {
      if (!epochFromTag) epochFromTag = '00';
    } else if (COUNTRIES.includes(lower)) {
      if (!country) country = tag;
    } else if (BODY_TYPES.includes(lower)) {
      if (!body) body = tag;
    } else if (SPECIAL_TAGS.includes(lower)) {
      special.push(tag);
    } else {
      other.push(tag);
    }
  }

  const epochValue = car.epoch && car.epoch > 0 ? String(car.epoch) : epochFromTag;

  return (
    <>
      {(car.carClass || classFromTag) && <div>класс: {car.carClass || classFromTag}</div>}
      {epochValue && <div>эпоха: {epochValue}</div>}
      {body && <div>кузов: {body}</div>}
      {car.rarity != null && <div>редкость: {car.rarity}</div>}
      {country && <div>страна: {country}</div>}
      {special.map((tag, i) => {
        if (tag.toLowerCase() === 'автоспорт') {
          return (
            <div key={`special-${i}`} className="my-0.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAutosportInfo(true);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border cursor-pointer transition-all hover:brightness-125"
                style={{
                  backgroundColor: '#2a1d04',
                  borderColor: '#e0a82e',
                  color: '#ffcc44',
                }}
                title="Нажмите, чтобы узнать особенности метки «автоспорт»"
              >
                <span>{tag}</span>
                <span className="text-[6px] text-[#ffdd77] opacity-90">?</span>
              </button>
            </div>
          );
        }
        return (
          <div key={`special-${i}`} style={{ color: '#ffaa00' }}>
            {tag}
          </div>
        );
      })}
      {other.map((tag, i) => (
        <div key={`other-${i}`}>{tag}</div>
      ))}

      {showAutosportInfo &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/75 flex items-center justify-center p-4"
            style={{ zIndex: 160 }}
            onClick={(e) => {
              e.stopPropagation();
              setShowAutosportInfo(false);
            }}
          >
            <div
              className="pixel-card p-4 w-full max-w-md space-y-3"
              style={{
                backgroundColor: '#121328',
                borderColor: '#e0a82e',
                borderWidth: '2px',
                boxShadow: '0 0 24px rgba(224, 168, 46, 0.25), 0 8px 32px rgba(0, 0, 0, 0.9)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 text-[11px] sm:text-[12px] text-white font-bold">
                <span>🏁</span>
                <span>Автоспорт</span>
              </div>

              <p className="text-[8px] sm:text-[9px] text-[#e6e6f0] leading-relaxed">
                Машина с меткой &quot;автоспорт&quot; не может участвовать в городских состязаниях по вторникам. Но только метка &quot;автоспорт&quot; позволяет отправлять машину на Турниры, проходящие раз в 4 года.
              </p>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setShowAutosportInfo(false)}
                  className="retro-btn text-[8px] sm:text-[9px] py-1.5 px-4"
                  style={{
                    backgroundColor: '#3a2906',
                    border: '2px solid #e0a82e',
                    color: '#ffcf56',
                  }}
                >
                  Понятно
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

export default CarTags;
