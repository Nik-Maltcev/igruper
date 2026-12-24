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
        Дни сменяются по реальному календарю: <b className="text-[#ffaa00]">Пн/Ср/Пт</b> — тюнинг,{' '}
        <b className="text-[#4488ff]">Вт</b> — Городские гонки, <b className="text-[#ff44aa]">Чт</b> — Национальные,{' '}
        <b className="text-[#ffdd00]">Сб</b> — Мировая Серия, <b className="text-[#00ff88]">Вс</b> — Автосалоны.
      </>
    ),
    tip: 'Ровно в 22:00 гонки запускаются автоматически. Если тебя не было онлайн — при следующем входе игра сразу покажет повтор гонок и призы!',
    accent: '#00aaff',
  },
  {
    icon: '🚗',
    badge: 'ГАРАЖ',
    title: 'Классы, метки и категории мощности',
    body: (
      <>
        У каждой машины есть <b className="text-[#ffdd00]">класс (A–S)</b>, эпоха, страна, тип кузова и особые метки
        (автоспорт, комфорт, внедорожник, widow maker и др.). Чем выше класс, тем меньше лимит деталей.
      </>
    ),
    tip: 'Римская цифра I–VII на монетке справа — категория мощности для Главной гонки Мировой Серии.',
    accent: '#00ffaa',
  },
  {
    icon: '🏪',
    badge: 'АВТОСАЛОНЫ',
    title: 'АЛЬФА, БЕТА, ГАММА и ДЕЛЬТА',
    body: (
      <>
        В воскресенье открываются автосалоны новой эпохи. В <b className="text-[#00ffaa]">первом салоне 1960 года</b> после квалификации
        у всех 0 очков — поэтому каждому доступны <b className="text-[#ffdd00]">все 4 салона</b>.
      </>
    ),
    tip: 'Начиная со следующего этапа, лидеру открыто меньше салонов, а отстающим — больше, чтобы сохранялась интрига.',
    accent: '#4488ff',
  },
  {
    icon: '🔧',
    badge: 'ТЮНИНГ',
    title: 'Качай машины под трассу',
    body: (
      <>
        В дни тюнинга заходи в <b className="text-[#ffaa00]">МАГАЗИН</b> и улучшай мощность, крутящий момент, скорость,
        разгон, управляемость и проходимость. Снятые детали можно сохранить на складе.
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
        У каждой трассы свои коэффициенты от <b className="text-[#ffdd00]">0 до 8</b>: например, в дрэге важны разгон и мощность,
        в мотокроссе — проходимость. В субботу на <b className="text-[#ffdd00]">Мировой Серии</b> 3 заезда: платный, бонусный (с призами) и главный.
      </>
    ),
    tip: 'Следи за погодой! Если идёт дождь — машины на сликах могут вообще не стартовать.',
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
    badge: 'ПОЛЕЗНЫЕ ФИШКИ',
    title: 'Всё готово к старту!',
    body: (
      <>
        С одного аккаунта можно играть сразу в нескольких комнатах (<b className="text-[#00ddff]">⇄ МОИ КОМНАТЫ</b>).
        Сверху справа переключай стиль карточек (<b className="text-[#ff66dd]">АРТ 1 / АРТ 2 / ФОТО</b>) и звук, а внизу справа есть кнопка баг-репорта.
      </>
    ),
    tip: 'Обучение можно всегда открыть повторно через кнопку «🎓 ОБУЧЕНИЕ» в Правилах.',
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
