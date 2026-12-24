import React from 'react';
import { Room, View } from '../types';
import { getScheduleDay } from '../services/multiplayer';

export const HINTS_STORAGE_KEY = 'skm_first_week_hints';
export const FIRST_WEEK_MAX_DAY = 10;

export function areFirstWeekHintsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(HINTS_STORAGE_KEY) !== '0';
}

export function setFirstWeekHintsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(HINTS_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* приватный режим */
  }
}

interface FirstWeekHintProps {
  room: Room;
  currentView: View;
  onDisable: () => void;
}

export function getFirstWeekHintText(
  day: number,
  phase: Room['phase'],
  currentView: View,
): { title: string; text: string } | null {
  if (day <= 0 || day > FIRST_WEEK_MAX_DAY) return null;

  if (currentView === 'GARAGE') {
    return {
      title: 'ПОДСКАЗКА · ГАРАЖ',
      text: 'Римская цифра I–VII справа от авто — категория мощности для Главной гонки. Снятые детали можно сохранить на складе и переставить на другую машину или продать в Торговле.',
    };
  }
  if (currentView === 'DEALER') {
    return {
      title: 'ПОДСКАЗКА · АВТОСАЛОН',
      text: day <= 3
        ? 'После квалификации у всех 0 очков — тебе открыты все 4 салона! Бери машины с разными метками (кузов, страна, особые метки), чтобы закрывать требования гонок. Число авто ограничено на всю комнату.'
        : 'Доступность салонов теперь зависит от места в рейтинге. Скидки 15% со склада применяются автоматически при покупке в своём салоне.',
    };
  }
  if (currentView === 'SHOP') {
    return {
      title: 'ПОДСКАЗКА · ТЮНИНГ',
      text: 'Одна машина может посетить только 1 магазин за день тюнинга. Сначала посмотри высокие коэффициенты (4–8) ближайших трасс в Расписании — и качай именно эти характеристики.',
    };
  }
  if (currentView === 'WORKLIST') {
    return {
      title: 'ПОДСКАЗКА · ГОНОЧНЫЙ ЦЕНТР',
      text: phase === 'RACE_SETUP'
        ? 'Запиши машины до 22:00! Ориентируйся на высокие коэффициенты (жёлтые/красные) и проверяй погоду: в дождь машины на сликах могут не стартовать.'
        : 'Сейчас день подготовки — изучи коэффициенты предстоящих трасс и прокачай машины в Магазине. Запись откроется в гоночный день.',
    };
  }
  if (currentView === 'SCHEDULE') {
    return {
      title: 'ПОДСКАЗКА · РАСПИСАНИЕ',
      text: 'Планируй на всю неделю вперёд: под Главную гонку в субботу лучше распределить машины по разным категориям мощности (I–VII), чтобы твои авто не конкурировали друг с другом.',
    };
  }
  if (currentView === 'TRADE') {
    return {
      title: 'ПОДСКАЗКА · ТОРГОВЛЯ',
      text: 'Нажми «Выбрать товар», чтобы выставить машину или деталь со склада по своей цене. У остальных игроков сразу загорится кнопка ТОРГОВЛЯ.',
    };
  }
  if (currentView === 'PLAYERS') {
    return {
      title: 'ПОДСКАЗКА · СОПЕРНИКИ',
      text: 'Изучай гаражи и мощность машин конкурентов — это поможет понять, стоит ли заходить в Платную гонку ($1 000 взнос) и какую категорию мощности занять.',
    };
  }
  if (currentView === 'RULES') {
    return {
      title: 'ПОДСКАЗКА · ПРАВИЛА',
      text: 'Загляни во вкладку «🏆 ДОСТИЖЕНИЯ» — за каждое из 11 достижений первый выполнивший игрок получает +$10 000!',
    };
  }

  // Главное меню комнаты (MULTIPLAYER) — подсказки по конкретному дню первой недели
  const sched = getScheduleDay(day);
  if (day === 1) {
    return {
      title: 'НЕДЕЛЯ 1 · ДЕНЬ 1 (КВАЛИФИКАЦИЯ · ТЮНИНГ)',
      text: 'Загляни в ГОНОЧНЫЙ ЦЕНТР, чтобы увидеть 3 завтрашние трассы, а затем прокачай стартовые машины в МАГАЗИНЕ. Помни: 1 машина = 1 магазин за день, смена дня в 22:00.',
    };
  }
  if (day === 2) {
    return {
      title: 'НЕДЕЛЯ 1 · ДЕНЬ 2 (КВАЛИФИКАЦИЯ · ГОНКИ)',
      text: 'Зайди в ГОНОЧНЫЙ ЦЕНТР и запиши машины на все 3 гонки до 22:00! В 22:00 гонки запустятся сами — тут зарабатываются стартовые деньги на покупку авто.',
    };
  }
  if (day === 3) {
    return {
      title: 'НЕДЕЛЯ 1 · ДЕНЬ 3 (ПЕРВЫЙ АВТОСАЛОН 1960)',
      text: 'Открой АВТОСАЛОН: баллов ещё ни у кого нет, поэтому тебе доступны все 4 салона (АЛЬФА, БЕТА, ГАММА, ДЕЛЬТА). Подбери авто на первую гоночную неделю!',
    };
  }
  if (phase === 'TUNING') {
    return {
      title: `НЕДЕЛЯ 1 · ДЕНЬ ${day} (${sched.label.toUpperCase()} · ТЮНИНГ)`,
      text: 'Открой РАСПИСАНИЕ, посмотри требования ближайших гонок и Главной гонки в субботу, затем прокачай нужные авто в МАГАЗИНЕ до 22:00.',
    };
  }
  if (sched.dayNum === 5) {
    return {
      title: 'НЕДЕЛЯ 1 · ВТОРНИК (ГОРОДСКИЕ ГОНКИ)',
      text: 'Запиши машины в ГОНОЧНОМ ЦЕНТРЕ до 22:00! Авто с меткой «Автоспорт» сюда не допускаются, но здесь уже начисляются первые очки чемпионата.',
    };
  }
  if (sched.dayNum === 7) {
    return {
      title: 'НЕДЕЛЯ 1 · ЧЕТВЕРГ (НАЦИОНАЛЬНЫЕ ГОНКИ)',
      text: 'Призы и очки выше, и сюда уже допускаются машины с меткой «Автоспорт». Успей записаться в ГОНОЧНОМ ЦЕНТРЕ до 22:00!',
    };
  }
  if (sched.dayNum === 9) {
    return {
      title: 'НЕДЕЛЯ 1 · СУББОТА (МИРОВАЯ СЕРИЯ)',
      text: '3 гонки идут по очереди — одну машину можно записать сразу на все три: Платную ($1 000 взнос), Бонусную (с уникальными призами) и Главную (по категориям мощности)!',
    };
  }
  return {
    title: `НЕДЕЛЯ 1 · ДЕНЬ ${day} (АВТОСАЛОН)`,
    text: 'Началась новая эпоха! Доступность салонов теперь зависит от места в таблице, а отстающим пришла спонсорская поддержка.',
  };
}

const FirstWeekHint: React.FC<FirstWeekHintProps> = ({ room, currentView, onDisable }) => {
  const hint = getFirstWeekHintText(room.current_day, room.phase, currentView);
  if (!hint) return null;

  return (
    <div className="px-3 pt-2 max-w-4xl mx-auto w-full">
      <div
        className="p-2.5 flex flex-wrap items-start justify-between gap-2 text-[8px]"
        style={{
          backgroundColor: '#121b2e',
          border: '2px solid #00aaff',
          boxShadow: '0 0 10px rgba(0, 170, 255, 0.2)',
        }}
      >
        <div className="flex-1 min-w-[220px] space-y-1">
          <div className="text-[7px] font-bold text-[#00ddff]">
            💡 {hint.title}
          </div>
          <div className="text-[#dceeff] leading-relaxed">
            {hint.text}
          </div>
        </div>
        <button
          type="button"
          onClick={onDisable}
          className="retro-btn text-[7px] py-1 px-2 flex-shrink-0"
          style={{
            backgroundColor: '#1a1a2e',
            border: '1px solid #556688',
            color: '#99aacc',
          }}
          title="Отключить подсказки первой недели (можно снова включить в Правилах)"
        >
          ✕ Отключить подсказки
        </button>
      </div>
    </div>
  );
};

export default FirstWeekHint;
