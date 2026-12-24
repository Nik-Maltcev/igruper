import React, { useState, useEffect } from 'react';
import { playEffect } from '../services/sound';

interface OnboardingStep {
  icon: string;
  badge: string;
  title: string;
  body: React.ReactNode;
  tip: string;
  accent: string;
}

const STEPS: OnboardingStep[] = [
  {
    icon: '🏁',
    badge: 'ЦЕЛЬ ИГРЫ',
    title: 'Добро пожаловать в IGRUPER!',
    body: (
      <>
        Ты — управляющий гоночной команды. Впереди <b className="text-[#ffdd00]">60 игровых лет</b> (с 1960 по 2024 год).
        Покупай редкие машины, прокачивай их и зарабатывай <b className="text-[#00ffaa]">победные очки</b>, чтобы взять кубок чемпиона 🏆!
      </>
    ),
    tip: 'После победы в чемпионате в аккаунте навсегда останется кубок и откроется +1 слот для создания своей комнаты.',
    accent: '#ffdd00',
  },
  {
    icon: '🕙',
    badge: 'РАСПИСАНИЕ И 22:00',
    title: 'Одна неделя = 2 игровых года',
    body: (
      <>
        Дни сменяются в <b className="text-[#ffdd00]">22:00 по московскому времени</b>.{' '}
        <b className="text-[#ffaa00]">Пн/Ср/Пт</b> — тюнинг.{' '}
        <b className="text-[#4488ff]">Вт/Чт/Сб</b> — гонки.{' '}
        <b className="text-[#00ff88]">Воскресенье</b> — автосалон.
      </>
    ),
    tip: 'Ровно в 22:00 гонки запускаются автоматически. Если тебя не было онлайн, при следующем входе игра сразу покажет повтор гонок и награждения.',
    accent: '#00aaff',
  },
  {
    icon: '🚗',
    badge: 'ГАРАЖ',
    title: 'Описание карточки автомобиля',
    body: (
      <>
        У каждой машины есть метки: <b className="text-[#ffdd00]">класс, эпоха, страна, тип кузова и редкость</b>.
        У некоторых есть особые метки (<b className="text-[#ffaa00]">автоспорт, комфорт, muscle car, widow maker, hot hatch, коллекция</b>).
        Собирай в своём гараже машинки с разнообразными метками, чтобы иметь допуск ко всем гонкам.
      </>
    ),
    tip: 'Римская цифра I–VII на монетке справа показывает категорию мощности.',
    accent: '#00ffaa',
  },
  {
    icon: '🏪',
    badge: 'АВТОСАЛОНЫ',
    title: 'АЛЬФА, БЕТА, ГАММА и ДЕЛЬТА',
    body: (
      <>
        Новые машины можно приобретать <b className="text-[#ffdd00]">только по воскресеньям</b> в автосалонах. Не пропусти этот день!
      </>
    ),
    tip: 'И помни, что редкие машины выходят в единичном экземпляре. Будь первым и успей купить самое нужное.',
    accent: '#4488ff',
  },
  {
    icon: '🔧',
    badge: 'ТЮНИНГ',
    title: 'Качай машины под трассу',
    body: (
      <>
        В дни тюнинга заходи в <b className="text-[#ffaa00]">МАГАЗИН</b> и улучшай мощность, крутящий момент, скорость,
        разгон, управляемость и проходимость.
      </>
    ),
    tip: 'Важно: одна машина может посетить только 1 магазин за день тюнинга.',
    accent: '#ffaa00',
  },
  {
    icon: '🏎️',
    badge: 'ГОНОЧНЫЙ ЦЕНТР',
    title: 'Коэффициенты трасс и погода',
    body: (
      <>
        У каждой трассы свои особенности. Где-то важны скорость и разгон, а где-то управляемость или проходимость.
        На каждую характеристику свой коэффициент <b className="text-[#ffdd00]">от 0 до 8</b>.
      </>
    ),
    tip: 'Обрати внимание на установленные шины. При осадках установленные слики по грязи могут и не стартовать. Загляни в Правила во вкладку «Влияние осадков».',
    accent: '#ff44aa',
  },
  {
    icon: '🤝',
    badge: 'ТОРГОВЛЯ И ДОСТИЖЕНИЯ',
    title: 'Торгуйся и забирай +$10 000',
    body: (
      <>
        В разделе <b className="text-[#ffdd00]">🤝 ТОРГОВЛЯ</b> можно продавать свои машины и детали со склада другим игрокам по своей цене.
        А во вкладке <b className="text-[#ffaa00]">ПРАВИЛА → 🏆 ДОСТИЖЕНИЯ</b> — 11 уникальных наград.
      </>
    ),
    tip: 'Каждое достижение даёт +$10 000 только ПЕРВОМУ игроку, который выполнит условие.',
    accent: '#ffdd00',
  },
  {
    icon: '🎮',
    badge: 'СТАРТ',
    title: 'Всё готово к старту!',
    body: (
      <>
        Если не сразу всё понятно или не получается побеждать — не проблема. В Игрупере есть{' '}
        <b className="text-[#00ffaa]">система поддержки отстающих</b>, развёрнуто описанные{' '}
        <b className="text-[#ffdd00]">Правила</b> и кнопка <b className="text-[#ff99cc]">баг-репорта</b>.
      </>
    ),
    tip: 'Стартуем!',
    accent: '#ff5599',
  },
];

interface OnboardingTourProps {
  onClose: () => void;
}

const OnboardingTour: React.FC<OnboardingTourProps> = ({ onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const step = STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === STEPS.length - 1;

  const goNext = () => {
    playEffect('menu');
    if (isLast) onClose();
    else setStepIdx((i) => i + 1);
  };

  const goPrev = () => {
    if (isFirst) return;
    playEffect('menu');
    setStepIdx((i) => i - 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div
      className="fixed inset-0 bg-black/85 flex items-center justify-center p-4"
      style={{ zIndex: 130 }}
    >
      <div
        className="pixel-card p-5 w-full max-w-md space-y-4 text-center"
        style={{
          backgroundColor: '#0e0e24',
          borderColor: step.accent,
          borderWidth: '3px',
          boxShadow: `0 0 28px ${step.accent}44`,
        }}
      >
        <div className="flex items-center justify-between text-[7px]">
          <span
            className="px-2 py-0.5 font-bold"
            style={{ backgroundColor: `${step.accent}22`, border: `1px solid ${step.accent}`, color: step.accent }}
          >
            {step.badge}
          </span>
          <span className="text-[#888]">
            ШАГ {stepIdx + 1} / {STEPS.length}
          </span>
        </div>

        <div className="text-4xl py-1">{step.icon}</div>

        <h3 className="text-[12px] retro-title leading-snug" style={{ color: step.accent }}>
          {step.title}
        </h3>

        <div className="text-[8px] text-[#e0e0e0] leading-relaxed bg-[#080816] border border-[#26264a] p-3 text-left">
          {step.body}
        </div>

        <div className="text-[7px] text-[#ffdd88] bg-[#241f08] border border-[#665511] p-2 leading-relaxed text-left">
          💡 {step.tip}
        </div>

        {/* Индикатор прогресса */}
        <div className="flex justify-center gap-1.5 pt-1">
          {STEPS.map((s, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setStepIdx(i)}
              aria-label={`Шаг ${i + 1}`}
              style={{
                width: i === stepIdx ? '20px' : '8px',
                height: '6px',
                backgroundColor: i === stepIdx ? step.accent : i < stepIdx ? `${step.accent}77` : '#2a2a44',
                transition: 'all 150ms ease',
              }}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="text-[7px] text-[#777] hover:text-[#ccc] underline px-1"
          >
            ПРОПУСТИТЬ
          </button>

          <div className="flex gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={goPrev}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#1a1a2e', border: '2px solid #555', color: '#ccc' }}
              >
                ← НАЗАД
              </button>
            )}
            <button
              type="button"
              onClick={goNext}
              className="retro-btn text-[8px] py-1.5 px-4 font-bold"
              style={{
                backgroundColor: `${step.accent}22`,
                border: `2px solid ${step.accent}`,
                color: step.accent,
              }}
            >
              {isLast ? 'ПОЕХАЛИ! 🏁' : 'ДАЛЕЕ →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OnboardingTour;
