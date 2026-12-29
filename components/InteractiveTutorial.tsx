import React, { useMemo, useState, useEffect } from 'react';
import { AVAILABLE_CARS } from '../constants';
import { Car, Part, RaceResult, Track } from '../types';
import { getEffectiveStats, simulateRace } from '../services/gameEngine';
import { getPowerCategoryIndex, POWER_CATEGORIES, POWER_CATEGORY_ROMAN } from '../services/multiplayer';
import { ACHIEVEMENTS, ACHIEVEMENT_REWARD } from '../services/achievements';
import { playEffect } from '../services/sound';
import CarImage from './CarImage';
import CarTags from './CarTags';
import PowerBadge from './PowerBadge';
import AnimatedMoney from './AnimatedMoney';

interface InteractiveTutorialProps {
  onBack: () => void;
}

const CLASS_LIMITS: Record<string, number> = { A: 16, B: 14, C: 12, D: 10, E: 8, R: 6, S: 4 };

// Подбираем реальные машины из каталога 60-х для наглядной демонстрации всех правил
function pickCatalogCar(predicate: (c: Car) => boolean, fallbackIdx: number): Car {
  const found = AVAILABLE_CARS.find(predicate) || AVAILABLE_CARS[fallbackIdx] || AVAILABLE_CARS[0];
  return JSON.parse(JSON.stringify(found));
}

function buildInitialSandboxCars(): Car[] {
  // 1) Машина с высоким коэффициентом тюнинга (>=1.1) для демонстрации множителя деталей и перехода категории I -> II
  const streetCar = pickCatalogCar(
    (c) =>
      (c.year || 1960) <= 1964 &&
      !c.tags?.some((t) => t.toLowerCase() === 'автоспорт') &&
      c.stats.power >= 85 &&
      c.stats.power <= 118,
    0,
  );
  streetCar.id = 'tut-car-street';
  streetCar.coefficients = {
    power: 1.2,
    torque: 1.1,
    topSpeed: 1.1,
    acceleration: 1.1,
    handling: 1.0,
    offroad: 0.8,
  };
  streetCar.roadType = 'У';
  streetCar.installedParts = [];

  // 2) Внедорожник/ралли для демонстрации дождя и шин (поставим слики перед четвергом!)
  const rallyCar = pickCatalogCar(
    (c) =>
      (c.year || 1960) <= 1966 &&
      !c.tags?.some((t) => t.toLowerCase() === 'автоспорт') &&
      c.stats.offroad >= 55 &&
      c.id !== streetCar.originalId,
    1,
  );
  rallyCar.id = 'tut-car-rally';
  rallyCar.coefficients = {
    power: 0.8,
    torque: 1.0,
    topSpeed: 0.9,
    acceleration: 1.0,
    handling: 1.1,
    offroad: 1.2,
  };
  rallyCar.roadType = 'С'; // Намеренно стоят Слики, чтобы показать «Не едет» в дождь на грунте!
  rallyCar.installedParts = [
    {
      id: 'tut-pre-slicks',
      name: 'Шины Слики 1',
      slot: 'tires',
      price: 900,
      icon: '🛞',
      brand: 'ШинТорг',
      boosts: { handling: 18, accelerationPct: 5, offroad: -25 },
      description: 'Максимум на сухом асфальте, но НЕ ЕДУТ в дождь по грунту/снегу/песку!',
    },
  ];

  // 3) Автомобиль с меткой «Автоспорт» — для демонстрации запрета по вторникам и отправки на Турнир
  const sportCar = pickCatalogCar(
    (c) =>
      (c.year || 1960) <= 1968 &&
      !!c.tags?.some((t) => t.toLowerCase() === 'автоспорт'),
    2,
  );
  sportCar.id = 'tut-car-sport';
  if (!sportCar.tags?.some((t) => t.toLowerCase() === 'автоспорт')) {
    sportCar.tags = [...(sportCar.tags || []), 'Автоспорт'];
  }
  sportCar.roadType = 'Г';
  sportCar.installedParts = [];

  return [streetCar, rallyCar, sportCar];
}

// Учебные магазины для Понедельника (показывают все правила тюнинга: 1 авто = 1 магазин, интеркулер -> турбина, слоты, расточка)
const TUTORIAL_SHOPS: { brand: string; note: string; parts: Part[] }[] = [
  {
    brand: 'ТурбоГараж',
    note: 'Наддув, охлаждение и расточка блока',
    parts: [
      {
        id: 'tut-intercooler',
        name: 'Интеркулер 1',
        slot: 'intercooler',
        price: 1200,
        icon: '❄️',
        brand: 'ТурбоГараж',
        boosts: { power: 10, torque: 12 },
        description: 'Обязателен перед установкой Турбины или Компрессора!',
      },
      {
        id: 'tut-turbo',
        name: 'Турбина 1',
        slot: 'turbo',
        requires: 'intercooler',
        price: 2400,
        icon: '🐌',
        brand: 'ТурбоГараж',
        boosts: { power: 25, topSpeed: 14, accelerationPct: 8 },
        description: 'Требует установленный Интеркулер. Мощно поднимает л.с. и переводит авто в категорию II!',
      },
      {
        id: 'tut-bore',
        name: 'Расточка двигателя 1',
        price: 1800,
        icon: '🔩',
        brand: 'ТурбоГараж',
        boosts: { power: 15, torque: 20 },
        description: '⚠ НЕОБРАТИМО: расточку нельзя снять даже у Jam Shoot!',
      },
    ],
  },
  {
    brand: 'Ходовая & Шины',
    note: 'Распредвалы, дифференциалы и шины (по 1 слоту на машину)',
    parts: [
      {
        id: 'tut-tires-offroad',
        name: 'Шины Внедорожные 1',
        slot: 'tires',
        price: 1100,
        icon: '🛞',
        brand: 'Ходовая & Шины',
        boosts: { offroad: 25, handling: -5 },
        description: '0 штрафов в дождь на песке, снегу и грунтовке! Заменяют текущие шины.',
      },
      {
        id: 'tut-cam-top',
        name: 'Распредвал Верхний 1',
        slot: 'camshaft',
        price: 1400,
        icon: '⚙️',
        brand: 'Ходовая & Шины',
        boosts: { power: 14, topSpeed: 8 },
        description: 'Слот распредвала (можно поставить только один: Нижний, Верхний или Универсальный).',
      },
      {
        id: 'tut-diff-lsd',
        name: 'Дифференциал ПТ 1',
        slot: 'differential',
        price: 1300,
        icon: '🔧',
        brand: 'Ходовая & Шины',
        boosts: { handling: 18 },
        description: 'ДиффПТ — акцент на Управляемости (либо ДиффСБ — акцент на Проходимости, только 1 на авто).',
      },
    ],
  },
];

const TUESDAY_TRACK: Track = {
  id: 'tut-tue-drag',
  name: 'Городской Дрэг 400м',
  image: '',
  description: 'Короткая прямая: решают Разгон (вес 6) и Мощность (вес 5), а Управляемость (0) и Проходимость (0) не влияют вообще!',
  weights: { power: 5, torque: 3, topSpeed: 4, acceleration: 6, handling: 0, offroad: 0 },
  weatherModifier: 0,
};

const THURSDAY_RAIN_TRACK: Track = {
  id: 'tut-thu-dirt',
  name: 'Лесная Грунтовка',
  image: '',
  description: 'Грунтовая трасса под проливным дождём! Решают Проходимость (вес 7) и Управляемость (вес 5). На Сликах машина НЕ СТАРТУЕТ!',
  weights: { power: 2, torque: 3, topSpeed: 1, acceleration: 3, handling: 5, offroad: 7 },
  weatherModifier: 1,
};

const SATURDAY_MAIN_TRACK: Track = {
  id: 'tut-sat-ring',
  name: 'Гран-При Кольцо',
  image: '',
  description: 'Скоростное кольцо Мировой Серии.',
  weights: { power: 5, torque: 4, topSpeed: 6, acceleration: 5, handling: 5, offroad: 0 },
  weatherModifier: 0,
};

const STEP_META: { day: string; title: string; icon: string }[] = [
  { day: 'СТАРТ', title: 'Цель, 22:00 и Карточка авто', icon: '🚗' },
  { day: 'ПН', title: 'Расписание и Тюнинг', icon: '🔧' },
  { day: 'ВТ', title: 'Городские гонки и Турнир', icon: '⛔' },
  { day: 'СР–ЧТ', title: 'Дождь 25% и Шины', icon: '🌧️' },
  { day: 'ПТ–СБ', title: 'Мировая Серия (3 гонки)', icon: '🌍' },
  { day: 'ВС', title: 'Автосалоны и Экономика', icon: '🏪' },
  { day: 'БОНУС', title: 'Торговля и Достижения', icon: '🏆' },
  { day: 'ФИНАЛ', title: 'Итоги и Финал 2024', icon: '🏁' },
];

const InteractiveTutorial: React.FC<InteractiveTutorialProps> = ({ onBack }) => {
  const [step, setStep] = useState<number>(0);
  const [cars, setCars] = useState<Car[]>(() => buildInitialSandboxCars());
  const [money, setMoney] = useState<number>(15000);
  const [points, setPoints] = useState<number>(0);
  const [shopVisits, setShopVisits] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Step 0 interactive inspection state
  const [inspectedCardTopics, setInspectedCardTopics] = useState<Record<string, boolean>>({});

  // Step 1 (Monday tuning) state
  const [selectedTuneCarId, setSelectedTuneCarId] = useState<string>('tut-car-street');
  const [selectedShopIdx, setSelectedShopIdx] = useState<number>(0);

  // Step 2 (Tuesday City Race + Tournament) state
  const [tournamentJoined, setTournamentJoined] = useState<boolean>(false);
  const [tuesdayCarId, setTuesdayCarId] = useState<string | null>(null);
  const [tuesdayResults, setTuesdayResults] = useState<RaceResult[] | null>(null);

  // Step 3 (Wed/Thu Rain + Tires) state
  const [thursdayResults, setThursdayResults] = useState<RaceResult[] | null>(null);

  // Step 4 (Saturday World Series) state
  const [joinPaidRace, setJoinPaidRace] = useState<boolean>(true);
  const [joinBonusRace, setJoinBonusRace] = useState<boolean>(true);
  const [saturdayDone, setSaturdayDone] = useState<boolean>(false);
  const [hasDiscountCoupon, setHasDiscountCoupon] = useState<boolean>(false);
  const [hasPrizePart, setHasPrizePart] = useState<boolean>(false);

  // Step 5 (Sunday Dealer & Catchup) state
  const [catchupClaimed, setCatchupClaimed] = useState<boolean>(false);
  const [boughtSundayCarId, setBoughtSundayCarId] = useState<string | null>(null);

  // Step 6 (Trade & Achievements) state
  const [tradeDemoSold, setTradeDemoSold] = useState<boolean>(false);
  const [achievementDemoClaimed, setAchievementDemoClaimed] = useState<boolean>(false);
  const [showAllAchievements, setShowAllAchievements] = useState<boolean>(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    setFeedback(null);
  }, [step]);

  const sundayDealerCars = useMemo(() => {
    const list = AVAILABLE_CARS.filter((c) => (c.year || 1960) >= 1960 && (c.year || 1960) <= 1964)
      .slice(0, 3)
      .map((c, idx) => ({
        ...c,
        id: `tut-dealer-${idx}`,
        rarity: idx === 0 ? 1 : idx === 1 ? 3 : 5,
        quantity: idx === 0 ? 5 : idx === 1 ? 3 : 1,
        price: idx === 0 ? 5200 : idx === 1 ? 9500 : 14000,
        dealer: 'АЛЬФА',
      }));
    return list;
  }, []);

  const resetSandbox = () => {
    playEffect('menu');
    setStep(0);
    setCars(buildInitialSandboxCars());
    setMoney(15000);
    setPoints(0);
    setShopVisits({});
    setInspectedCardTopics({});
    setSelectedTuneCarId('tut-car-street');
    setSelectedShopIdx(0);
    setTournamentJoined(false);
    setTuesdayCarId(null);
    setTuesdayResults(null);
    setThursdayResults(null);
    setJoinPaidRace(true);
    setJoinBonusRace(true);
    setSaturdayDone(false);
    setHasDiscountCoupon(false);
    setHasPrizePart(false);
    setCatchupClaimed(false);
    setBoughtSundayCarId(null);
    setTradeDemoSold(false);
    setAchievementDemoClaimed(false);
    setFeedback({ type: 'ok', text: 'Учебная неделя сброшена к началу!' });
  };

  const tuneCar = cars.find((c) => c.id === selectedTuneCarId) || cars[0];
  const activeCars = cars.filter((c) => !c.lockedForTournament);

  // Покупка детали в учебном магазине Понедельника
  const handleTutorialBuyPart = (carId: string, part: Part, shopBrand: string) => {
    const car = cars.find((c) => c.id === carId);
    if (!car) return;
    const visited = shopVisits[carId];
    if (visited && visited !== shopBrand) {
      playEffect('buy-fail');
      setFeedback({
        type: 'err',
        text: `Правило «1 машина = 1 магазин в день»! Сегодня ${car.name} уже обслуживалась в «${visited}». В другой магазин она сможет заехать только в следующий день тюнинга (Ср/Пт).`,
      });
      return;
    }
    if (part.requires && !car.installedParts.some((p) => p.slot === part.requires)) {
      playEffect('buy-fail');
      setFeedback({
        type: 'err',
        text: `Нельзя поставить «${part.name}» без Интеркулера! Сначала установите Интеркулер.`,
      });
      return;
    }
    const limit = CLASS_LIMITS[car.carClass || 'A'] || 16;
    if (car.installedParts.length >= limit) {
      playEffect('buy-fail');
      setFeedback({ type: 'err', text: `Достигнут лимит деталей для класса ${car.carClass || 'A'} (${limit} шт.)!` });
      return;
    }
    if (money < part.price) {
      playEffect('buy-fail');
      setFeedback({ type: 'err', text: 'Недостаточно учебных средств!' });
      return;
    }

    const beforeStats = getEffectiveStats(car);
    const beforeCat = getPowerCategoryIndex(beforeStats.power);

    // Если слот занят (например, меняем шины) — в учебном режиме для слота шин покажем замену или подсказку про Jam Shoot
    if (part.slot && car.installedParts.some((p) => p.slot === part.slot)) {
      playEffect('buy-fail');
      setFeedback({
        type: 'warn',
        text: `Слот «${part.slot}» уже занят! По правилам на машину ставится только 1 распредвал, 1 дифференциал и 1 комплект шин — чтобы заменить, старую деталь сначала снимают у Jam Shoot.`,
      });
      return;
    }

    const updatedCar: Car = {
      ...car,
      installedParts: [...car.installedParts, part],
    };
    const afterStats = getEffectiveStats(updatedCar);
    const afterCat = getPowerCategoryIndex(afterStats.power);

    playEffect('buy-part');
    setCars((prev) => prev.map((c) => (c.id === carId ? updatedCar : c)));
    setMoney((m) => m - part.price);
    setShopVisits((sv) => ({ ...sv, [carId]: shopBrand }));

    const catNote =
      afterCat !== beforeCat
        ? ` Категория мощности выросла: ${POWER_CATEGORY_ROMAN[beforeCat]} → ${POWER_CATEGORY_ROMAN[afterCat]}!`
        : '';
    const coeffP = car.coefficients?.power || 1;
    const coeffNote =
      part.boosts.power && coeffP !== 1
        ? ` Сработал коэффициент машины (${coeffP.toFixed(1)}): вместо +${part.boosts.power} лс машина получила +${afterStats.power - beforeStats.power} лс!`
        : '';

    setFeedback({
      type: 'ok',
      text: `✔ Установлено «${part.name}» на ${car.name}! Машина закреплена за магазином «${shopBrand}» до конца понедельника.${coeffNote}${catNote}`,
    });
  };

  // Снятие детали у Jam Shoot
  const handleJamShootRemove = (carId: string, partIdx: number) => {
    const car = cars.find((c) => c.id === carId);
    if (!car) return;
    const part = car.installedParts[partIdx];
    if (!part) return;
    if (part.name.toLowerCase().includes('расточк')) {
      playEffect('buy-fail');
      setFeedback({
        type: 'err',
        text: '🔒 Расточка двигателя НЕОБРАТИМА — её не может снять даже Jam Shoot!',
      });
      return;
    }
    if (
      part.slot === 'intercooler' &&
      car.installedParts.some((p) => p.slot === 'turbo' || p.slot === 'compressor')
    ) {
      playEffect('buy-fail');
      setFeedback({
        type: 'err',
        text: '🔒 Нельзя снять Интеркулер, пока установлена Турбина или Компрессор — они должны охлаждаться!',
      });
      return;
    }
    playEffect('menu');
    setCars((prev) =>
      prev.map((c) =>
        c.id === carId
          ? {
              ...c,
              installedParts: c.installedParts.filter((_, i) => i !== partIdx),
              roadType: part.slot === 'tires' ? 'У' : c.roadType,
            }
          : c,
      ),
    );
    setFeedback({
      type: 'warn',
      text: `🔨 Jam Shoot бесплатно снял «${part.name}» и забрал её себе в качестве оплаты (на склад снятые детали НЕ попадают!).`,
    });
  };

  return (
    <div className="p-3 max-w-6xl mx-auto space-y-3 text-[8px]">
      {/* Верхняя шапка песочницы */}
      <div
        className="pixel-card p-3 flex flex-wrap items-center justify-between gap-2"
        style={{ backgroundColor: '#10142c', borderColor: '#00ddff', borderWidth: '2px' }}
      >
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[11px] sm:text-[13px] text-[#00ddff] font-bold">
              🎓 ИНТЕРАКТИВНОЕ ОБУЧЕНИЕ — 1 ИГРОВАЯ НЕДЕЛЯ
            </h2>
            <span className="px-1.5 py-0.5 text-[7px] bg-[#2b1238] border border-[#ff66cc] text-[#ff99dd] font-bold">
              🔒 ТЕСТ ДЛЯ АДМИНОВ
            </span>
          </div>
          <p className="text-[7px] text-[#99aacc] mt-1">
            Безопасная песочница: все покупки и гонки здесь учебные и никак не влияют на ваши реальные комнаты и деньги.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-2.5 py-1.5 bg-[#090b18] border border-[#2a3558] flex items-center gap-3 text-[8px]">
            <AnimatedMoney value={money} className="text-[#00ff88]" />
            <span className="text-[#ffdd00]">🏆 {points} очк.</span>
            <span className="text-[#aaa]">🚗 {activeCars.length} в гараже</span>
          </div>
          <button
            type="button"
            onClick={resetSandbox}
            className="retro-btn text-[7px] py-1.5 px-2.5"
            style={{ backgroundColor: '#221a08', border: '1px solid #ffaa00', color: '#ffcc55' }}
            title="Сбросить учебную неделю с нуля"
          >
            ↺ ЗАНОВО
          </button>
          <button
            type="button"
            onClick={onBack}
            className="retro-btn text-[8px] py-1.5 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}
          >
            ← НАЗАД
          </button>
        </div>
      </div>

      {/* Навигатор по 8 шагам недели — можно кликать на любой день */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
        {STEP_META.map((s, idx) => {
          const active = idx === step;
          const passed = idx < step;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(idx);
              }}
              className="p-2 text-left border transition-colors"
              style={{
                backgroundColor: active ? '#182852' : passed ? '#0c1f17' : '#0e0e20',
                borderColor: active ? '#00ddff' : passed ? '#00aa55' : '#2a2a44',
                color: active ? '#fff' : passed ? '#77ffbb' : '#888',
              }}
            >
              <div className="text-[7px] font-bold flex items-center justify-between">
                <span>
                  {s.icon} {s.day}
                </span>
                <span>{passed ? '✔' : `${idx + 1}/8`}</span>
              </div>
              <div className="text-[7px] mt-1 leading-snug truncate" title={s.title}>
                {s.title}
              </div>
            </button>
          );
        })}
      </div>

      {/* Баннер обратной связи от действий игрока */}
      {feedback && (
        <div
          className="pixel-card p-2.5 text-[8px] leading-relaxed flex items-start justify-between gap-2"
          style={{
            backgroundColor:
              feedback.type === 'ok' ? '#082618' : feedback.type === 'warn' ? '#261c06' : '#2a0b10',
            borderColor:
              feedback.type === 'ok' ? '#00ff88' : feedback.type === 'warn' ? '#ffbb33' : '#ff4455',
            color:
              feedback.type === 'ok' ? '#66ffbb' : feedback.type === 'warn' ? '#ffdd77' : '#ff8899',
            borderWidth: '2px',
          }}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[#aaa] px-1">
            ✕
          </button>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 0: ЦЕЛЬ ИГРЫ, КАЛЕНДАРЬ 22:00 И ИНТЕРАКТИВНАЯ КАРТОЧКА МАШИНЫ
         ════════════════════════════════════════════════════════════════════ */}
      {step === 0 && (
        <div className="space-y-3">
          <div className="pixel-card p-3.5 space-y-2.5 border-[#ffdd00]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#ffdd00]">🏁 ШАГ 1 ИЗ 8 — КАК УСТРОЕН ЧЕМПИОНАТ (ЗА 30 СЕКУНД)</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[8px] leading-relaxed">
              <div className="p-2.5 bg-[#0b0d1e] border border-[#2a3355]">
                <div className="text-[#ffdd00] font-bold mb-1">🏆 60 ЛЕТ КАРЬЕРЫ (1960–2024)</div>
                <p className="text-[#ccc]">
                  Главная цель — набрать к финалу больше <b className="text-[#00ff88]">победных очков</b>, чем соперники.
                  Деньги нужны для покупки и прокачки авто, но чемпиона определяет именно таблица очков!
                </p>
              </div>
              <div className="p-2.5 bg-[#0b0d1e] border border-[#2a3355]">
                <div className="text-[#00ddff] font-bold mb-1">🕙 1 НЕДЕЛЯ = 2 ГОДА · СМЕНА В 22:00 МСК</div>
                <p className="text-[#ccc]">
                  <b className="text-[#ffaa00]">Пн / Ср / Пт</b> — тюнинг в магазинах.{' '}
                  <b className="text-[#44aaff]">Вт / Чт / Сб</b> — гонки (запускаются сами в <b>22:00 МСК</b>).{' '}
                  <b className="text-[#00ff88]">Воскресенье</b> — покупка машин в Автосалонах.
                </p>
              </div>
              <div className="p-2.5 bg-[#0b0d1e] border border-[#2a3355]">
                <div className="text-[#ff88cc] font-bold mb-1">🎬 ОФЛАЙН-ПОВТОР И КВАЛИФИКАЦИЯ</div>
                <p className="text-[#ccc]">
                  Не был онлайн в 22:00? При входе игра сама покажет запись гонок и выдаст призы (а кнопка повтора висит сутки).
                  Первая короткая гонка — <b>Квалификация</b> (только на деньги, 0 очков, после неё всем открыты все 4 салона).
                </p>
              </div>
            </div>
          </div>

          {/* Интерактивный разбор карточки автомобиля */}
          <div className="pixel-card p-3.5 space-y-3 border-[#00ffaa]" style={{ borderWidth: '2px' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[10px] text-[#00ffaa]">
                🔍 НАЖМИ НА 4 ЗОНЫ КАРТОЧКИ МАШИНЫ, ЧТОБЫ УЗНАТЬ СЕКРЕТЫ ({Object.keys(inspectedCardTopics).length}/4):
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'tags', label: '1. Метки и особые теги' },
                  { id: 'class', label: '2. Класс и лимит деталей' },
                  { id: 'coeffs', label: '3. Зелёные/красные множители' },
                  { id: 'coin', label: '4. Римская монетка I–VII' },
                ].map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => {
                      playEffect('menu');
                      setInspectedCardTopics((p) => ({ ...p, [btn.id]: true }));
                    }}
                    className="retro-btn text-[7px] py-1 px-2"
                    style={{
                      backgroundColor: inspectedCardTopics[btn.id] ? '#082b1a' : '#161630',
                      border: `1px solid ${inspectedCardTopics[btn.id] ? '#00ff88' : '#5577ff'}`,
                      color: inspectedCardTopics[btn.id] ? '#55ffaa' : '#bbddff',
                    }}
                  >
                    {inspectedCardTopics[btn.id] ? '✔ ' : '👆 '}
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Настоящая карточка машины */}
            {(() => {
              const demoCar = cars[0];
              const eff = getEffectiveStats(demoCar);
              const co = demoCar.coefficients!;
              return (
                <div className="relative">
                  <div className="pixel-card p-0 flex flex-col overflow-hidden border-[#4488ff]" style={{ borderWidth: '3px' }}>
                    <div className="flex flex-col md:flex-row items-stretch">
                      <div
                        onClick={() => setInspectedCardTopics((p) => ({ ...p, tags: true, class: true }))}
                        className="cursor-pointer hover:bg-[#161b36] transition-colors flex flex-col justify-center px-3 py-2 pr-12 md:pr-3 w-full md:w-[175px] border-b md:border-b-0 md:border-r border-[#222]"
                      >
                        <div className="text-[10px] text-white mb-1">{demoCar.name}</div>
                        <div className="text-[7px] leading-relaxed">
                          <CarTags car={demoCar} />
                          <div className="text-[#ffdd00] font-bold">шины: {demoCar.roadType || 'У'}</div>
                        </div>
                      </div>
                      <div className="w-full aspect-[2/1] md:aspect-auto md:w-[300px] bg-[#111] border-b md:border-b-0 md:border-r border-[#222] overflow-hidden">
                        <CarImage car={demoCar} className="w-full h-full object-cover" />
                      </div>
                      <div
                        onClick={() => setInspectedCardTopics((p) => ({ ...p, coeffs: true }))}
                        className="cursor-pointer hover:bg-[#161b36] transition-colors flex-grow flex flex-col justify-center overflow-x-auto p-2"
                      >
                        <table className="w-full text-center border-collapse">
                          <thead>
                            <tr className="text-[7px] text-[#aaa] border-b border-[#333]">
                              <th className="py-1 px-1">Мощн</th>
                              <th className="py-1 px-1">Мом</th>
                              <th className="py-1 px-1">Скор</th>
                              <th className="py-1 px-1">Разг</th>
                              <th className="py-1 px-1">Упр</th>
                              <th className="py-1 px-1">Прох</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr className="text-[9px] text-white border-b border-[#1a1a2e]">
                              <td className="py-1">{eff.power} лс</td>
                              <td className="py-1">{eff.torque} Нм</td>
                              <td className="py-1">{eff.topSpeed}</td>
                              <td className="py-1">{eff.acceleration}с</td>
                              <td className="py-1">{eff.handling}</td>
                              <td className="py-1">{eff.offroad}</td>
                            </tr>
                            <tr className="text-[8px] font-bold">
                              <td className="py-1 text-[#44ff44]">{co.power.toFixed(1)}</td>
                              <td className="py-1 text-[#44ff44]">{co.torque.toFixed(1)}</td>
                              <td className="py-1 text-[#44ff44]">{co.topSpeed.toFixed(1)}</td>
                              <td className="py-1 text-[#44ff44]">{co.acceleration.toFixed(1)}</td>
                              <td className="py-1 text-[#888]">{co.handling.toFixed(1)}</td>
                              <td className="py-1 text-[#ff4444]">{co.offroad.toFixed(1)}</td>
                            </tr>
                          </tbody>
                        </table>
                        <div className="text-[6px] text-center text-[#88aaff] mt-1">
                          ▲ Вторая строка — коэффициенты отдачи от тюнинга этой машины!
                        </div>
                      </div>
                    </div>
                  </div>
                  <div
                    onClick={() => setInspectedCardTopics((p) => ({ ...p, coin: true }))}
                    className="cursor-pointer"
                  >
                    <PowerBadge power={eff.power} />
                  </div>
                </div>
              );
            })()}

            {/* Развёрнутые пояснения по всем правилам карточек */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[8px] leading-relaxed">
              <div className="p-2.5 bg-[#0b0e20] border border-[#2a3355]">
                <div className="text-[#ffdd00] font-bold mb-1">🏷️ 1. БАЗОВЫЕ И ОСОБЫЕ МЕТКИ (ДОПУСК К ТРАССАМ)</div>
                <p className="text-[#ccc]">
                  Базовые: <b>класс, эпоха (60-е..20-е), кузов, редкость (1–5), страна</b>. Особые метки:{' '}
                  <span className="text-[#ff9944]">автоспорт, комфорт, widow maker, hot hatch, muscle car, коллекция</span>.
                  Машины с несколькими особыми метками самые ценные — они закрывают жёсткие требования трасс!
                </p>
              </div>
              <div className="p-2.5 bg-[#0b0e20] border border-[#2a3355]">
                <div className="text-[#44aaff] font-bold mb-1">🔩 2. ЛИМИТ ДЕТАЛЕЙ ПО КЛАССУ (ОТ 16 ДО 4)</div>
                <p className="text-[#ccc]">
                  Чем ниже стартовый класс машины, тем больше деталей в неё влезает:{' '}
                  <b>A = 16 дет., B = 14, C = 12, D = 10, E = 8, R = 6, S = 4 дет.</b> Скромный класс A можно раскачать в монстра!
                </p>
              </div>
              <div className="p-2.5 bg-[#0b0e20] border border-[#2a3355]">
                <div className="text-[#44ff44] font-bold mb-1">📈 3. КОЭФФИЦИЕНТЫ ТЮНИНГА МАШИНЫ (0.8 vs 1.2)</div>
                <p className="text-[#ccc]">
                  Числа под статами умножают эффект купленных деталей! Если деталь даёт <b>+10 лс</b>: при коэффициенте{' '}
                  <span className="text-[#ff5555]">0.8</span> авто получит только <b>+8 лс</b>, а при{' '}
                  <span className="text-[#44ff44]">1.2</span> — сразу <b>+12 лс</b>!
                </p>
              </div>
              <div className="p-2.5 bg-[#0b0e20] border border-[#2a3355]">
                <div className="text-[#ffcc33] font-bold mb-1">🪙 4. МОНЕТКА КАТЕГОРИИ МОЩНОСТИ (I–VII)</div>
                <p className="text-[#ccc]">
                  Нужна для <b>Главной гонки в субботу</b>, где машины бьются внутри равных лиг:{' '}
                  <b>I</b> (до 120 лс), <b>II</b> (121–200), <b>III</b> (201–300), <b>IV</b> (301–450), <b>V</b> (451–650),{' '}
                  <b>VI</b> (651–900), <b>VII</b> (900+ лс). С ростом л.с. монетка сразу меняется!
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(1);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: ПОНЕДЕЛЬНИК (ТЮНИНГ) →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 1: ПОНЕДЕЛЬНИК — РАСПИСАНИЕ, ВЕСА ТРАСС (0..8) И ВСЕ ПРАВИЛА ТЮНИНГА
         ════════════════════════════════════════════════════════════════════ */}
      {step === 1 && (
        <div className="space-y-3">
          <div className="pixel-card p-3.5 space-y-2 border-[#ffaa00]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#ffaa00]">🔧 ШАГ 2 ИЗ 8 — ПОНЕДЕЛЬНИК: СМОТРИМ ТРАССУ И КАЧАЕМ АВТО</h3>
            <p className="text-[#ccc] leading-relaxed">
              Золотое правило: <b>сначала посмотри коэффициенты предстоящей трассы (от 0 до 8)</b> в Расписании / Гоночном центре, и только потом покупай детали под высокие веса!
              *(В гонках Слалом и Дрифт результат считается в баллах — чем больше, тем лучше; на остальных трассах — во времени финиша).*
            </p>
            <div className="p-2.5 bg-[#0a0c1c] border border-[#334477]">
              <div className="text-[8px] text-[#ffdd00] mb-1">
                📋 ЗАВТРА ВО ВТОРНИК: <b>{TUESDAY_TRACK.name}</b>{' '}
                <span className="ml-2 px-1.5 py-0.5 bg-[#330000] border border-[#ff4444] text-[#ff6666]">
                  ⛔ не допускается автоспорт
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1 text-center text-[8px] mt-1">
                <div className="bg-[#161830] p-1">Мощн: <b className="text-[#ffaa00]">5</b></div>
                <div className="bg-[#161830] p-1">Мом: <b className="text-[#ffdd00]">3</b></div>
                <div className="bg-[#161830] p-1">Скор: <b className="text-[#ffaa00]">4</b></div>
                <div className="bg-[#161830] p-1">Разг: <b className="text-[#ff4444]">6</b></div>
                <div className="bg-[#161830] p-1">Упр: <b className="text-[#555]">0</b></div>
                <div className="bg-[#161830] p-1">Прох: <b className="text-[#555]">0</b></div>
              </div>
            </div>
          </div>

          {/* Практика в магазине */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Колонка 1: выбор машины и её живые статы + Jam Shoot */}
            <div className="pixel-card p-3 space-y-2.5 bg-[#0d1024]">
              <div className="text-[9px] text-[#00ddff] font-bold">1. ВЫБЕРИ МАШИНУ ДЛЯ ПРОКАЧКИ:</div>
              <div className="space-y-1.5">
                {cars.map((c) => {
                  const eff = getEffectiveStats(c);
                  const catIdx = getPowerCategoryIndex(eff.power);
                  const visited = shopVisits[c.id];
                  const isSel = c.id === tuneCar.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedTuneCarId(c.id)}
                      className="w-full text-left p-2 border transition-colors"
                      style={{
                        backgroundColor: isSel ? '#19264e' : '#0a0b18',
                        borderColor: isSel ? '#00ddff' : '#2a2a44',
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-white font-bold">{c.name}</span>
                        <span className="px-1.5 py-0.5 bg-[#222] border border-[#555] text-[#ffdd00]">
                          Кат. {POWER_CATEGORY_ROMAN[catIdx]} ({eff.power} лс)
                        </span>
                      </div>
                      <div className="text-[7px] text-[#99aacc] mt-0.5">
                        Скор: {eff.topSpeed} км/ч · Разг: {eff.acceleration}с · Шины: {c.roadType || 'У'} · Коэф. мощн:{' '}
                        <b className="text-[#44ff44]">{(c.coefficients?.power || 1).toFixed(1)}</b>
                      </div>
                      {visited && (
                        <div className="text-[7px] text-[#ffaa00] mt-0.5">
                          🔒 Сегодня закреплена за магазином: «{visited}»
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Блок Jam Shoot */}
              <div className="p-2.5 bg-[#1c1006] border border-[#ff8800] space-y-1.5">
                <div className="text-[8px] text-[#ff9933] font-bold">🔨 МАСТЕРСКАЯ JAM SHOOT (СНЯТИЕ ДЕТАЛЕЙ):</div>
                <p className="text-[7px] text-[#ccc] leading-relaxed">
                  Снимает деталь <b>бесплатно</b>, но забирает её себе навсегда! <b>Расточка не снимается</b>, а Интеркулер нельзя снять, пока стоит Турбина/Компрессор. Попробуй:
                </p>
                {tuneCar.installedParts.length === 0 ? (
                  <div className="text-[7px] text-[#777]">На {tuneCar.name} пока нет деталей.</div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {tuneCar.installedParts.map((pt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleJamShootRemove(tuneCar.id, idx)}
                        className="text-[7px] px-2 py-1 bg-[#2a1200] border border-[#ff8800] text-[#ffbb66] hover:bg-[#3d1a00]"
                      >
                        🔨 Снять «{pt.name}»
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Колонка 2–3: магазины и детали */}
            <div className="lg:col-span-2 pixel-card p-3 space-y-2.5 bg-[#0d1024]">
              <div className="text-[9px] text-[#ffdd00] font-bold">
                2. ПОПРОБУЙ КУПИТЬ ИНТЕРКУЛЕР → ТУРБИНУ (И ПРОВЕРЬ ЗАПРЕТ ВТОРОГО МАГАЗИНА):
              </div>

              <div className="flex flex-wrap gap-2">
                {TUTORIAL_SHOPS.map((sh, idx) => {
                  const lockedByRule = shopVisits[tuneCar.id] && shopVisits[tuneCar.id] !== sh.brand;
                  return (
                    <button
                      key={sh.brand}
                      type="button"
                      onClick={() => setSelectedShopIdx(idx)}
                      className="retro-btn text-[8px] py-1.5 px-3"
                      style={{
                        backgroundColor: selectedShopIdx === idx ? '#1e2b58' : '#111326',
                        border: `2px solid ${
                          lockedByRule ? '#ff4444' : selectedShopIdx === idx ? '#00ddff' : '#333'
                        }`,
                        color: lockedByRule ? '#ff7777' : '#fff',
                      }}
                    >
                      🏪 {sh.brand} {lockedByRule ? '🔒 (ДРУГОЙ МАГАЗИН)' : ''}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                {TUTORIAL_SHOPS[selectedShopIdx].parts.map((part) => {
                  const alreadyOwned = tuneCar.installedParts.some((p) => p.id === part.id);
                  const needsIc =
                    part.requires === 'intercooler' &&
                    !tuneCar.installedParts.some((p) => p.slot === 'intercooler');
                  return (
                    <div
                      key={part.id}
                      className="p-2.5 bg-[#090b18] border border-[#2a3355] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="text-[9px] text-white font-bold">
                          {part.icon} {part.name}{' '}
                          <span className="text-[#00ff88] ml-1">${part.price.toLocaleString()}</span>
                        </div>
                        <div className="text-[7px] text-[#aaa] leading-relaxed">{part.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyOwned}
                        onClick={() =>
                          handleTutorialBuyPart(tuneCar.id, part, TUTORIAL_SHOPS[selectedShopIdx].brand)
                        }
                        className="retro-btn text-[7px] py-1.5 px-3 flex-shrink-0"
                        style={{
                          backgroundColor: alreadyOwned ? '#1a2e1a' : needsIc ? '#2a1218' : '#002b18',
                          border: `2px solid ${alreadyOwned ? '#44aa44' : needsIc ? '#ff5566' : '#00ff88'}`,
                          color: alreadyOwned ? '#77cc77' : needsIc ? '#ff8899' : '#00ff88',
                        }}
                      >
                        {alreadyOwned ? '✔ УСТАНОВЛЕНО' : needsIc ? '🔒 НУЖЕН ИНТЕРКУЛЕР' : 'КУПИТЬ'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(0)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 1
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(2);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: ВТОРНИК (ГОНКИ И ТУРНИР) →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 2: ВТОРНИК — ГОРОДСКИЕ СОСТЯЗАНИЯ (БЕЗ АВТОСПОРТА) И ТУРНИР
         ════════════════════════════════════════════════════════════════════ */}
      {step === 2 && (
        <div className="space-y-3">
          {/* Турнирный блок */}
          <div className="pixel-card p-3.5 space-y-2.5 border-[#aa44ff]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#cc88ff]">
              🏆 ТУРНИР НЕДЕЛИ (ПРОВОДИТСЯ РАЗ В 4 ИГРОВЫХ ГОДА, ВТ → ЧТ → СБ)
            </h3>
            <p className="text-[#ccc] leading-relaxed">
              На Турнир допускаются <b>ТОЛЬКО машины с меткой «Автоспорт»</b>, и записаться можно <b>строго до 22:00 вторника</b>!
              Отправленная машина уезжает на все 3 участка (Вт, Чт, Сб) — всю неделю она скрыта из гаража, её нельзя тюнинговать и ставить в обычные гонки, а вернётся она с призами в субботу вечером.
            </p>
            {(() => {
              const sportCar = cars.find((c) => c.id === 'tut-car-sport')!;
              return tournamentJoined ? (
                <div className="p-2 bg-[#1e0933] border border-[#aa44ff] text-[#dd99ff] font-bold">
                  ✔ {sportCar.name} отправлена на Турнир! Обрати внимание на счётчик сверху: в гараже осталось {activeCars.length} авто до субботы.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    playEffect('race-entry');
                    setTournamentJoined(true);
                    setCars((prev) =>
                      prev.map((c) => (c.id === 'tut-car-sport' ? { ...c, lockedForTournament: true } : c)),
                    );
                    if (tuesdayCarId === 'tut-car-sport') setTuesdayCarId(null);
                    setFeedback({
                      type: 'ok',
                      text: `🏆 ${sportCar.name} уехала на 3 участка Турнира до субботы!`,
                    });
                  }}
                  className="retro-btn text-[8px] py-1.5 px-3"
                  style={{ backgroundColor: '#240b3d', border: '2px solid #bb55ff', color: '#dd99ff' }}
                >
                  🏆 ОТПРАВИТЬ «{sportCar.name}» (АВТОСПОРТ) НА ТУРНИР
                </button>
              );
            })()}
          </div>

          {/* Городская гонка Вторника */}
          <div className="pixel-card p-3.5 space-y-2.5 border-[#ffdd00]" style={{ borderWidth: '2px' }}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[10px] text-[#ffdd00]">🏙️ ШАГ 3 ИЗ 8 — ВТОРНИК: ГОРОДСКИЕ СОСТЯЗАНИЯ</h3>
              <span className="px-2 py-0.5 bg-[#330000] border border-[#ff4444] text-[#ff6666] font-bold text-[8px]">
                ⛔ не допускается автоспорт
              </span>
            </div>
            <p className="text-[#ccc] leading-relaxed">
              Денежные призы во вторник скромнее, но <b>игнорировать вторник нельзя</b>: за победу и даже за участие начисляются драгоценные <b>победные очки 🏆</b>! Попробуй нажать на машину с меткой «Автоспорт», а затем выбери обычную машину:
            </p>

            <div className="flex flex-wrap gap-2">
              {cars.map((c) => {
                const isAutosport = c.tags?.some((t) => t.toLowerCase() === 'автоспорт');
                const eff = getEffectiveStats(c);
                const selected = tuesdayCarId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (c.lockedForTournament) {
                        playEffect('buy-fail');
                        setFeedback({ type: 'warn', text: 'Эта машина уже уехала на Турнир до субботы!' });
                        return;
                      }
                      if (isAutosport) {
                        playEffect('buy-fail');
                        setFeedback({
                          type: 'err',
                          text: `⛔ ЗАПРЕЩЕНО ПРАВИЛАМИ ВТОРНИКА: у «${c.name}» есть метка «Автоспорт»! На Городские состязания допускаются только гражданские авто (а Автоспорт поедет в Четверг, Субботу или на Турнир).`,
                        });
                        return;
                      }
                      playEffect('race-entry');
                      setTuesdayCarId(c.id);
                      setFeedback({ type: 'ok', text: `✔ ${c.name} заявлена на ${TUESDAY_TRACK.name}!` });
                    }}
                    className="p-2 border text-left"
                    style={{
                      backgroundColor: selected ? '#0a2b18' : isAutosport ? '#260b0e' : '#0f1226',
                      borderColor: selected ? '#00ff88' : isAutosport ? '#ff4444' : '#3a4477',
                    }}
                  >
                    <div className="font-bold text-white">
                      {selected ? '✔ ' : isAutosport ? '⛔ ' : '🏎️ '}
                      {c.name}
                    </div>
                    <div className="text-[7px] text-[#aaa] mt-0.5">
                      {eff.power} лс · Разгон {eff.acceleration}с{' '}
                      {isAutosport && <span className="text-[#ff6666]">· [АВТОСПОРТ]</span>}
                      {c.lockedForTournament && <span className="text-[#cc88ff]">· [НА ТУРНИРЕ]</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            {tuesdayCarId && !tuesdayResults && (
              <button
                type="button"
                onClick={() => {
                  const chosen = cars.find((c) => c.id === tuesdayCarId);
                  if (!chosen) return;
                  playEffect('race-entry');
                  const res = simulateRace([chosen], TUESDAY_TRACK, 'SUNNY', true, [
                    { place: 1, money: 4500, points: 5, prizes: 0 },
                    { place: 2, money: 3000, points: 3, prizes: 0 },
                    { place: 3, money: 2000, points: 2, prizes: 0 },
                    { place: 4, money: 1000, points: 1, prizes: 0 },
                  ]);
                  setTuesdayResults(res);
                  const mine = res.find((r) => r.carId === chosen.id);
                  if (mine) {
                    setMoney((m) => m + mine.earnings);
                    setPoints((p) => p + mine.points);
                  }
                }}
                className="retro-btn text-[8px] py-2 px-4"
                style={{ backgroundColor: '#002c1e', border: '2px solid #00ffaa', color: '#00ffaa' }}
              >
                ▶ СИМУЛИРОВАТЬ 22:00 МСК — ЗАПУСТИТЬ ГОНКУ ВТОРНИКА!
              </button>
            )}

            {tuesdayResults && (
              <div className="p-2.5 bg-[#081520] border border-[#00aa88] space-y-1">
                <div className="text-[8px] text-[#00ffaa] font-bold">🏁 ФИНИШ ГОРОДСКОГО ДРЭГА:</div>
                {tuesdayResults.map((r) => (
                  <div
                    key={r.carId}
                    className="flex justify-between text-[8px] py-0.5"
                    style={{ color: r.carId === tuesdayCarId ? '#ffdd00' : '#aaa' }}
                  >
                    <span>
                      #{r.position} {r.carName} {r.carId === tuesdayCarId ? ' (ВЫ)' : ''}
                    </span>
                    <span>
                      {r.time.toFixed(2)} сек · +${r.earnings.toLocaleString()} · +{r.points} очк.
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 2
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(3);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: СРЕДА–ЧЕТВЕРГ (ДОЖДЬ И ШИНЫ) →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 3: СРЕДА И ЧЕТВЕРГ — ОСАДКИ 25%, ТАБЛИЦА ШИН И НАЦИОНАЛЬНЫЕ ГОНКИ
         ════════════════════════════════════════════════════════════════════ */}
      {step === 3 && (
        <div className="space-y-3">
          <div className="pixel-card p-3.5 space-y-2.5 border-[#33bbff]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#55ccff]">
              🌧️ ШАГ 4 ИЗ 8 — ЧЕТВЕРГ: НАЦИОНАЛЬНЫЕ ГОНКИ + ОСАДКИ (ШАНС ДОЖДЯ 25%)
            </h3>
            <p className="text-[#ccc] leading-relaxed">
              В Четверг призы и очки выше, и сюда <b>уже допускаются машины «Автоспорт»</b>. Но с вероятностью <b>25%</b> идёт дождь!
              Посмотри на полную таблицу поведения шин в дождь — на тяжёлых покрытиях машина на <b>Сликах (`С`) вообще НЕ СТАРТУЕТ</b>:
            </p>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[7px]">
                <thead>
                  <tr className="bg-[#11182c] text-[#99bbff]">
                    <th className="border border-[#2a3555] p-1.5 text-left">Покрытие в дождь</th>
                    <th className="border border-[#2a3555] p-1.5">Универс. (У)</th>
                    <th className="border border-[#2a3555] p-1.5">Гоночные (Г)</th>
                    <th className="border border-[#2a3555] p-1.5">Внедор. (В)</th>
                    <th className="border border-[#2a3555] p-1.5">Слики (С)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border border-[#222] p-1.5">Песок / Болото</td>
                    <td className="border border-[#222] p-1.5 text-[#ff8888]">−10П −10У +0.5с</td>
                    <td className="border border-[#222] p-1.5 text-[#ff5555]">−15П −20У +1с</td>
                    <td className="border border-[#222] p-1.5 text-[#44ff44] font-bold">без штрафа</td>
                    <td className="border border-[#222] p-1.5 text-[#ff3344] font-bold">⛔ НЕ ЕДЕТ</td>
                  </tr>
                  <tr>
                    <td className="border border-[#222] p-1.5">Снег / Лёд / Полигон</td>
                    <td className="border border-[#222] p-1.5 text-[#ff8888]">−15П −20У +1с</td>
                    <td className="border border-[#222] p-1.5 text-[#ff5555]">−20П −25У +1.5с</td>
                    <td className="border border-[#222] p-1.5 text-[#44ff44] font-bold">без штрафа</td>
                    <td className="border border-[#222] p-1.5 text-[#ff3344] font-bold">⛔ НЕ ЕДЕТ</td>
                  </tr>
                  <tr className="bg-[#1b1506]">
                    <td className="border border-[#222] p-1.5 font-bold text-[#ffdd55]">▶ Грунтовка / Мотокросс</td>
                    <td className="border border-[#222] p-1.5 text-[#ff8888]">−10П −5У</td>
                    <td className="border border-[#222] p-1.5 text-[#ff5555]">−15П −10У</td>
                    <td className="border border-[#222] p-1.5 text-[#44ff44] font-bold">без штрафа</td>
                    <td className="border border-[#222] p-1.5 text-[#ff3344] font-bold">⛔ НЕ ЕДЕТ</td>
                  </tr>
                  <tr>
                    <td className="border border-[#222] p-1.5">Сельская дорога / Лес</td>
                    <td className="border border-[#222] p-1.5 text-[#ffaa66]">−5П</td>
                    <td className="border border-[#222] p-1.5 text-[#ff5555]">−15У −5П +0.5с</td>
                    <td className="border border-[#222] p-1.5 text-[#ffdd55]">−5У</td>
                    <td className="border border-[#222] p-1.5 text-[#ff4444]">−30У −10П +1.5с</td>
                  </tr>
                  <tr>
                    <td className="border border-[#222] p-1.5">Асфальт (остальные)</td>
                    <td className="border border-[#222] p-1.5 text-[#44ff44] font-bold">без штрафа</td>
                    <td className="border border-[#222] p-1.5 text-[#ff8888]">−20У</td>
                    <td className="border border-[#222] p-1.5 text-[#ff8888]">−15У +1с</td>
                    <td className="border border-[#222] p-1.5 text-[#ff4444]">−30У +1с</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Живой эксперимент с шинами в дождь */}
            {(() => {
              const rallyCar = cars.find((c) => c.id === 'tut-car-rally')!;
              const tirePart = rallyCar.installedParts.find((p) => p.slot === 'tires');
              const hasSlicks = tirePart?.name.toLowerCase().includes('слик') || rallyCar.roadType === 'С';
              return (
                <div className="p-3 bg-[#0a1022] border border-[#336699] space-y-2">
                  <div className="text-[9px] text-white font-bold">
                    🧪 ЭКСПЕРИМЕНТ: Трасса «{THURSDAY_RAIN_TRACK.name}» · Погода: <span className="text-[#55ccff]">🌧️ ДОЖДЬ</span>
                  </div>
                  <div className="text-[8px] text-[#ccc]">
                    Машина: <b>{rallyCar.name}</b> · Сейчас установлены:{' '}
                    <b style={{ color: hasSlicks ? '#ff5566' : '#00ff88' }}>
                      {hasSlicks ? '🛞 СЛИКИ (С) — ОПАСНО!' : '🛞 ВНЕДОРОЖНЫЕ ШИНЫ (В) — ИДЕАЛЬНО!'}
                    </b>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playEffect('buy-part');
                        setThursdayResults(null);
                        setCars((prev) =>
                          prev.map((c) =>
                            c.id === 'tut-car-rally'
                              ? {
                                  ...c,
                                  roadType: hasSlicks ? 'В' : 'С',
                                  installedParts: [
                                    hasSlicks
                                      ? TUTORIAL_SHOPS[1].parts[0]
                                      : {
                                          id: 'tut-pre-slicks',
                                          name: 'Шины Слики 1',
                                          slot: 'tires',
                                          price: 900,
                                          icon: '🛞',
                                          boosts: { handling: 18, accelerationPct: 5, offroad: -25 },
                                        },
                                  ],
                                }
                              : c,
                          ),
                        );
                      }}
                      className="retro-btn text-[8px] py-1.5 px-3"
                      style={{ backgroundColor: '#1a2238', border: '2px solid #66aaff', color: '#99ccff' }}
                    >
                      {hasSlicks ? '🔧 ПЕРЕОБУТЬ НА ВНЕДОРОЖНЫЕ ШИНЫ (В)' : '🔧 ВЕРНУТЬ СЛИКИ (ДЛЯ ТЕСТА ПРОВАЛА)'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        playEffect('race-entry');
                        const res = simulateRace([rallyCar], THURSDAY_RAIN_TRACK, 'RAIN', true, [
                          { place: 1, money: 7000, points: 8, prizes: 0 },
                          { place: 2, money: 4500, points: 5, prizes: 0 },
                          { place: 3, money: 2500, points: 3, prizes: 0 },
                        ]);
                        setThursdayResults(res);
                        const mine = res.find((r) => r.carId === rallyCar.id);
                        if (mine && !mine.didNotStart) {
                          setMoney((m) => m + mine.earnings);
                          setPoints((p) => p + mine.points);
                        }
                      }}
                      className="retro-btn text-[8px] py-1.5 px-4"
                      style={{ backgroundColor: '#002c1e', border: '2px solid #00ffaa', color: '#00ffaa' }}
                    >
                      ▶ ЗАПУСТИТЬ ДОЖДЕВУЮ ГОНКУ!
                    </button>
                  </div>

                  {thursdayResults && (
                    <div className="p-2.5 bg-[#070d18] border border-[#2a4466] space-y-1">
                      {thursdayResults.map((r) => (
                        <div
                          key={r.carId}
                          className="flex justify-between text-[8px] py-0.5"
                          style={{
                            color: r.didNotStart ? '#ff4455' : r.carId === rallyCar.id ? '#00ff88' : '#aaa',
                          }}
                        >
                          <span>
                            #{r.position} {r.carName} {r.carId === rallyCar.id ? ' (ВЫ)' : ''} [шины {r.tireType}]
                            {r.rainAffected ? ' 🌧️ штраф' : ''}
                          </span>
                          <span>
                            {r.didNotStart
                              ? '⛔ НЕ СТАРТОВАЛ (Слики в дождь на грунте — $0 / 0 очк.)'
                              : `${Math.floor(r.time / 60)}м ${Math.round(r.time % 60)}с · +$${r.earnings.toLocaleString()} · +${r.points} очк.`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 3
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(4);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: СУББОТА (МИРОВАЯ СЕРИЯ) →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 4: СУББОТА — МИРОВАЯ СЕРИЯ (3 ЗАЕЗДА ПО ОЧЕРЕДИ + КАТЕГОРИИ I..VII)
         ════════════════════════════════════════════════════════════════════ */}
      {step === 4 && (
        <div className="space-y-3">
          <div className="pixel-card p-3.5 space-y-2.5 border-[#ff4444]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#ff6666]">
              🌍 ШАГ 5 ИЗ 8 — СУББОТА: МИРОВАЯ СЕРИЯ (ГЛАВНЫЙ ДЕНЬ НЕДЕЛИ!)
            </h3>
            <p className="text-[#ccc] leading-relaxed">
              Супер-особенность Субботы: заезды Мировой Серии проходят <b>НЕ одновременно, а по очереди</b> — поэтому{' '}
              <b className="text-[#00ff88]">одну и ту же лучшую машину можно заявить сразу на все 3 заезда</b>!
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[8px] leading-relaxed">
              <div className="p-2.5 bg-[#1a1505] border border-[#ffdd00] space-y-1.5">
                <div className="text-[#ffdd00] font-bold">1) 💰 ПЛАТНАЯ ГОНКА (ВЗНОС $1,000)</div>
                <p className="text-[#ccc]">
                  Очки чемпионата тут <b>не дают</b>, зато за 1-е место можно сорвать до <b>$11,000</b>! Но занявший{' '}
                  <b>последнее место не получает ничего ($0)</b> — всегда проверяй гаражи конкурентов во вкладке «СОПЕРНИКИ».
                </p>
                <label className="flex items-center gap-1.5 text-[#ffdd88] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={joinPaidRace}
                    onChange={(e) => setJoinPaidRace(e.target.checked)}
                  />
                  <span>Участвовать (взнос $1,000)</span>
                </label>
              </div>

              <div className="p-2.5 bg-[#1a0926] border border-[#aa44ff] space-y-1.5">
                <div className="text-[#cc88ff] font-bold">2) 🎁 БОНУСНАЯ (ПРИЗОВАЯ) ГОНКА</div>
                <p className="text-[#ccc]">
                  Даёт деньги + <b>уникальные призы на Склад</b>: редкие запчасти на уровень выше открытых магазинов или купон{' '}
                  <b>скидки −15% в Автосалон</b> (купоны одного салона суммируются!).
                </p>
                <label className="flex items-center gap-1.5 text-[#ddaaee] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={joinBonusRace}
                    onChange={(e) => setJoinBonusRace(e.target.checked)}
                  />
                  <span>Заявить лучшую машину</span>
                </label>
              </div>

              <div className="p-2.5 bg-[#22090d] border border-[#ff4455] space-y-1.5">
                <div className="text-[#ff7788] font-bold">3) 🏆 ГЛАВНАЯ ГОНКА (ПО КАТЕГОРИЯМ I–VII)</div>
                <p className="text-[#ccc]">
                  Гонка делится на 7 лиг мощности ({POWER_CATEGORIES.map((c, i) => `${POWER_CATEGORY_ROMAN[i]}: ${c.label}`).join(' · ')}).
                  Если подходят несколько твоих машин из <b>РАЗНЫХ категорий</b> — заявляй все! Главное с понедельника развести их по разным категориям, чтобы они не отбирали призы друг у друга.
                </p>
              </div>
            </div>

            {/* Показываем распределение машин игрока по категориям */}
            <div className="p-2.5 bg-[#0a0d1c] border border-[#2a3355] space-y-1">
              <div className="text-[8px] text-[#00ddff] font-bold">ВАШИ МАШИНЫ ДЛЯ ГЛАВНОЙ ГОНКИ СУББОТЫ:</div>
              {activeCars.map((c) => {
                const eff = getEffectiveStats(c);
                const catIdx = getPowerCategoryIndex(eff.power);
                return (
                  <div key={c.id} className="text-[8px] text-[#ddd]">
                    • <b>{c.name}</b> → Категория <b className="text-[#ffdd00]">{POWER_CATEGORY_ROMAN[catIdx]}</b> ({POWER_CATEGORIES[catIdx].label}, сейчас {eff.power} лс)
                  </div>
                );
              })}
            </div>

            {!saturdayDone ? (
              <button
                type="button"
                onClick={() => {
                  playEffect('race-entry');
                  const bestCar = activeCars[0] || cars[0];
                  const res = simulateRace([bestCar], SATURDAY_MAIN_TRACK, 'SUNNY', true);
                  const place = res.find((r) => r.carId === bestCar.id)?.position || 1;
                  const paidNet = joinPaidRace ? 8000 - 1000 : 0;
                  const bonusMoney = joinBonusRace ? 6000 : 0;
                  const mainMoney = 9000;
                  const mainPts = place === 1 ? 10 : 7;
                  const tournMoney = tournamentJoined ? 10000 : 0;
                  const tournPts = tournamentJoined ? 8 : 0;

                  setMoney((m) => m + paidNet + bonusMoney + mainMoney + tournMoney);
                  setPoints((p) => p + mainPts + tournPts);
                  setHasDiscountCoupon(true);
                  setHasPrizePart(true);
                  setSaturdayDone(true);
                  // Возвращаем машину с турнира вечером субботы!
                  setCars((prev) => prev.map((c) => ({ ...c, lockedForTournament: false })));
                  setFeedback({
                    type: 'ok',
                    text: `🎉 Суббота завершена! Вы получили призовые за заезды, на Склад упали купон «Скидка −15% — АЛЬФА» и призовая деталь Tier-2${tournamentJoined ? ', а ваша машина Автоспорт вернулась с Турнира с призом +$10,000 и +8 очк.' : ''}!`,
                  });
                }}
                className="retro-btn text-[8px] py-2 px-4"
                style={{ backgroundColor: '#002c1e', border: '2px solid #00ffaa', color: '#00ffaa' }}
              >
                ▶ ПРОЕХАТЬ МИРОВУЮ СЕРИЮ (22:00 СУББОТЫ)!
              </button>
            ) : (
              <div className="p-2.5 bg-[#082416] border border-[#00ff88] text-[#66ffbb] space-y-1">
                <div className="font-bold">✔ ИТОГИ СУББОТЫ НАЧИСЛЕНЫ:</div>
                <div>• 📦 На Складе теперь лежат: <b>🏷️ Скидка 15% — АЛЬФА</b> и <b>🔧 Призовая деталь (со Склада ставится бесплатно в Гараже или продаётся игрокам в Торговле)</b>.</div>
                <div>• 🕙 В 22:00 субботы завершился игровой год — открылись воскресные Автосалоны!</div>
              </div>
            )}
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 4
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(5);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: ВОСКРЕСЕНЬЕ (АВТОСАЛОНЫ) →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 5: ВОСКРЕСЕНЬЕ — ПОДДЕРЖКА ОТСТАЮЩИХ, АВТОСАЛОНЫ И ЦЕНЫ Б/У АВТО
         ════════════════════════════════════════════════════════════════════ */}
      {step === 5 && (
        <div className="space-y-3">
          {/* Поддержка отстающих */}
          <div className="pixel-card p-3.5 space-y-2 border-[#00ffaa]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#00ffaa]">🤝 ПОДДЕРЖКА ОТСТАЮЩИХ (СРАБАТЫВАЕТ В НАЧАЛЕ ЭТАПА)</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[8px] leading-relaxed">
              <div className="p-2 bg-[#0a1a14] border border-[#1f553f] text-[#ccc]">
                1️⃣ Игрок на <b>последнем месте</b> в турнирной таблице автоматически получает утешительные{' '}
                <b className="text-[#00ff88]">+$10,000</b> от спонсоров.
              </div>
              <div className="p-2 bg-[#0a1a14] border border-[#1f553f] text-[#ccc]">
                2️⃣ Если один и тот же лидер держит <b>1-е место 2 и более этапов подряд</b>, он выплачивает благотворительность:{' '}
                <b className="text-[#00ff88]">$4,000</b> последнему игроку и <b className="text-[#00ff88]">$2,500</b> предпоследнему!
              </div>
            </div>
            {!catchupClaimed && (
              <button
                type="button"
                onClick={() => {
                  playEffect('buy-car');
                  setCatchupClaimed(true);
                  setMoney((m) => m + 10000);
                  setFeedback({ type: 'ok', text: '🤝 Начислена учебная спонсорская помощь +$10,000 для закупки в Автосалоне!' });
                }}
                className="retro-btn text-[7px] py-1 px-3"
                style={{ backgroundColor: '#072b18', border: '1px solid #00ff88', color: '#55ffaa' }}
              >
                💰 ПРОТЕСТИРОВАТЬ СПОНСОРСКУЮ ВЫПЛАТУ (+$10,000)
              </button>
            )}
          </div>

          {/* Автосалоны */}
          <div className="pixel-card p-3.5 space-y-2.5 border-[#4488ff]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#66aaff]">
              🏪 ШАГ 6 ИЗ 8 — ВОСКРЕСЕНЬЕ (22:00 СБ – 22:00 ВС): АВТОСАЛОНЫ И Б/У ЦЕНЫ
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[8px] leading-relaxed">
              <div className="p-2 bg-[#0b1024] border border-[#2a3866]">
                <b className="text-[#ffdd00]">📊 ДОСТУП ПО РЕЙТИНГУ:</b>
                <p className="text-[#ccc] mt-0.5">
                  <b>1-е место</b> в таблице может зайти только в <b>1 салон</b> из 4 (АЛЬФА/БЕТА/ГАММА/ДЕЛЬТА). Середина — в <b>2–3 салона</b>. Последние места — во <b>все 4 салона</b>! *(Среди недели купить авто в салоне нельзя).*
                </p>
              </div>
              <div className="p-2 bg-[#0b1024] border border-[#2a3866]">
                <b className="text-[#ff8844]">🔥 РЕДКОСТЬ И ДЕФИЦИТ:</b>
                <p className="text-[#ccc] mt-0.5">
                  Запас моделей общий на всю комнату! Редкость <b>1★ = 5 шт.</b>, <b>2★ = 4 шт.</b>, <b>3★ = 3 шт.</b>,{' '}
                  <b>4★ = 2 шт.</b>, а <b>5★ = всего 1 шт.!</b> Продать машину в банк в день покупки <b>запрещено</b> (защита от искусственного дефицита).
                </p>
              </div>
              <div className="p-2 bg-[#0b1024] border border-[#2a3866]">
                <b className="text-[#44ff88]">📈 ЦЕНЫ Б/У АВТО (КАЖДЫЕ 2 ГОДА):</b>
                <p className="text-[#ccc] mt-0.5">
                  <b>Р1:</b> −$600 (до 50% цены) · <b>Р2:</b> −$300 (до 50%) · <b>Р3:</b> без изменений ·{' '}
                  <b>Р4:</b> <span className="text-[#44ff44]">+$500</span> · <b>Р5:</b> <span className="text-[#44ff44]">+$1,000</span>! Редкие авто растут в цене, но старые эпохи ещё понадобятся на будущих трассах!
                </p>
              </div>
            </div>

            {/* Покупка авто в учебном салоне со скидкой 15% */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {sundayDealerCars.map((car) => {
                const discounted = hasDiscountCoupon ? Math.round(car.price * 0.85) : car.price;
                const bought = boughtSundayCarId === car.id;
                return (
                  <div key={car.id} className="p-2.5 bg-[#090c1a] border border-[#2a3555] space-y-2">
                    <div className="w-full aspect-[2/1] bg-black overflow-hidden border border-[#222]">
                      <CarImage car={car} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-white font-bold">{car.name}</span>
                      <span className="text-[7px] text-[#ffaa00]">
                        Редкость {car.rarity}★ (наличие {bought ? car.quantity - 1 : car.quantity})
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        {hasDiscountCoupon ? (
                          <>
                            <span className="line-through text-[#777] mr-1">${car.price.toLocaleString()}</span>
                            <span className="text-[#00ff88] font-bold">${discounted.toLocaleString()} (−15%)</span>
                          </>
                        ) : (
                          <span className="text-[#00ff88] font-bold">${car.price.toLocaleString()}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={bought || money < discounted}
                        onClick={() => {
                          playEffect('buy-car');
                          setBoughtSundayCarId(car.id);
                          setMoney((m) => m - discounted);
                          setHasDiscountCoupon(false);
                          setCars((prev) => [...prev, { ...car, purchaseDay: 10 }]);
                          setFeedback({
                            type: 'ok',
                            text: `🚗 Куплена ${car.name} за $${discounted.toLocaleString()}! В этот же день сдать её в банк нельзя — только со следующего дня.`,
                          });
                        }}
                        className="retro-btn text-[7px] py-1 px-2.5"
                        style={{
                          backgroundColor: bought ? '#1a2e1a' : '#002b18',
                          border: `1px solid ${bought ? '#44aa44' : '#00ff88'}`,
                          color: bought ? '#77cc77' : '#00ff88',
                        }}
                      >
                        {bought ? '✔ В ГАРАЖЕ' : 'КУПИТЬ'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 5
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(6);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: ТОРГОВЛЯ И 11 ДОСТИЖЕНИЙ →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 6: ТОРГОВЛЯ МЕЖДУ ИГРОКАМИ И 11 ДОСТИЖЕНИЙ (+$10,000 ПЕРВОМУ)
         ════════════════════════════════════════════════════════════════════ */}
      {step === 6 && (
        <div className="space-y-3">
          {/* Торговля */}
          <div className="pixel-card p-3.5 space-y-2 border-[#ffbb33]" style={{ borderWidth: '2px' }}>
            <h3 className="text-[10px] text-[#ffdd55]">🤝 ШАГ 7 ИЗ 8 — ТОРГОВЛЯ МЕЖДУ ИГРОКАМИ</h3>
            <p className="text-[#ccc] leading-relaxed">
              Во вкладке <b>«🤝 ТОРГОВЛЯ»</b> можно выбрать любую свою машину (кроме уехавшей на Турнир) или призовую деталь со Склада, назначить свою цену и выставить на продажу (или снять с продажи в любой момент).
              У всех соперников сразу загорается мигающая кнопка <b>ТОРГОВЛЯ</b> с вариантами: <b>Купить</b>, <b>Отказаться</b> или <b>Пока не интересно</b>.
            </p>
            {!tradeDemoSold ? (
              <button
                type="button"
                onClick={() => {
                  playEffect('buy-car');
                  setTradeDemoSold(true);
                  setHasPrizePart(false);
                  setMoney((m) => m + 3500);
                  setFeedback({
                    type: 'ok',
                    text: '🤝 Соперник купил вашу призовую деталь со Склада за $3,500! Деньги мгновенно зачислены на баланс, а деталь ушла на склад покупателю.',
                  });
                }}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#2a1f06', border: '2px solid #ffdd44', color: '#ffee88' }}
              >
                🤝 ПРОТЕСТИРОВАТЬ ПРОДАЖУ ПРИЗОВОЙ ДЕТАЛИ СОПЕРНИКУ (+$3,500)
              </button>
            ) : (
              <div className="text-[#66ffbb] font-bold">
                ✔ Сделка проведена (+$3,500)! {hasPrizePart ? '' : 'Деталь передана покупателю.'}
              </div>
            )}
          </div>

          {/* 11 Достижений */}
          <div className="pixel-card p-3.5 space-y-2.5 border-[#ff5577]" style={{ borderWidth: '2px' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[10px] text-[#ff88aa]">
                🏆 11 ДОСТИЖЕНИЙ — НАГРАДА +${ACHIEVEMENT_REWARD.toLocaleString()} ТОЛЬКО ПЕРВОМУ!
              </h3>
              <button
                type="button"
                onClick={() => setShowAllAchievements((v) => !v)}
                className="retro-btn text-[7px] py-1 px-2.5"
                style={{ backgroundColor: '#1a1428', border: '1px solid #ff77aa', color: '#ffaacc' }}
              >
                {showAllAchievements ? 'СКРЫТЬ ПОЛНЫЙ СПИСОК' : '📋 ПОКАЗАТЬ ВСЕ 11 ДОСТИЖЕНИЙ'}
              </button>
            </div>
            <p className="text-[#ccc] leading-relaxed">
              Каждое достижение даёт <b>+${ACHIEVEMENT_REWARD.toLocaleString()}</b> строго <b>ОДНОМУ игроку</b> — первому, кто выполнит минимальное условие!
              Оповещение всплывает у всех в комнате (даже если кто-то зашёл позже), а в «Правилах → Достижения» оно навсегда становится <b className="text-[#ff5555]">КРАСНЫМ</b> — остальным стараться ради него уже не нужно (даже если победитель потом продаст эти машины, приз у него остаётся).
            </p>

            {!achievementDemoClaimed ? (
              <button
                type="button"
                onClick={() => {
                  playEffect('buy-car');
                  setAchievementDemoClaimed(true);
                  setMoney((m) => m + ACHIEVEMENT_REWARD);
                  setFeedback({
                    type: 'ok',
                    text: `🏆 ВЫ ПЕРВЫМ ВЫПОЛНИЛИ ДОСТИЖЕНИЕ «Французский Щекотальщик» (2 Diamant + 2 Traxion)! +$${ACHIEVEMENT_REWARD.toLocaleString()} начислено, достижение стало КРАСНЫМ для остальных игроков!`,
                  });
                }}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#072b18', border: '2px solid #00ff88', color: '#55ffaa' }}
              >
                🏆 СИМУЛИРОВАТЬ ПОЛУЧЕНИЕ ДОСТИЖЕНИЯ (+$10,000)
              </button>
            ) : (
              <div className="p-2 bg-[#2a0b0b] border-2 border-[#ff4444] flex items-center justify-between">
                <span className="text-[#ff7777] font-bold">🥖 1. Французский Щекотальщик — 2 Diamant и 2 Traxion</span>
                <span className="px-2 py-0.5 text-[7px] bg-[#3a0d0d] border border-[#ff4444] text-[#ff9999] font-bold">
                  🔴 ПОЛУЧЕНО ПЕРВЫМ (ЗАКРЫТО ДЛЯ ДРУГИХ)
                </span>
              </div>
            )}

            {showAllAchievements && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 pt-1">
                {ACHIEVEMENTS.map((ach) => {
                  const isRed = achievementDemoClaimed && ach.id === 'french_tickler';
                  return (
                    <div
                      key={ach.id}
                      className="p-2 border text-[7px]"
                      style={{
                        backgroundColor: isRed ? '#2a0b0b' : '#0b0d1e',
                        borderColor: isRed ? '#ff4444' : '#262b4a',
                      }}
                    >
                      <div className="font-bold" style={{ color: isRed ? '#ff7777' : '#ffdd55' }}>
                        {ach.icon} {ach.num}. {ach.title} {isRed ? '🔴 (ЗАНЯТО)' : '· +$10,000'}
                      </div>
                      <div className="text-[#bbb] mt-0.5">{ach.description}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(5)}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#1a1a2e', border: '2px solid #666', color: '#ccc' }}
            >
              ← ШАГ 6
            </button>
            <button
              type="button"
              onClick={() => {
                playEffect('menu');
                setStep(7);
              }}
              className="retro-btn text-[9px] py-2 px-5"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              ДАЛЕЕ: ФИНАЛ ОБУЧЕНИЯ →
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════
          ШАГ 7: ФИНАЛ ЧЕМПИОНАТА (ПОСЛЕДНИЙ ЗАЕЗД 14 ТРАСС) И ШПАРГАЛКА
         ════════════════════════════════════════════════════════════════════ */}
      {step === 7 && (
        <div className="pixel-card p-4 space-y-3 border-[#00ff88]" style={{ borderWidth: '2px' }}>
          <h3 className="text-[11px] text-[#00ff88]">
            🏁 ОБУЧЕНИЕ ПРОЙДЕНО! КАК ЗАКАНЧИВАЕТСЯ ИГРА («ПОСЛЕДНИЙ ЗАЕЗД»)
          </h3>

          <div className="p-3 bg-[#1c0a12] border border-[#ff4466] text-[8px] leading-relaxed text-[#eee]">
            <b className="text-[#ff6688]">🔥 ФИНАЛ ПОСЛЕ СЕЗОНА 2022 — «ПОСЛЕДНИЙ ЗАЕЗД» (14 ГОНОК):</b>
            <p className="mt-1">
              В конце карьеры наступает особый двухдневный финал: в <b>Воскресенье</b> — финальная закупка запчастей, а в <b>Понедельник</b> — сразу <b>14 финальных трасс</b> с разнообразными требованиями по эпохам, классам и меткам (вот почему выгодно беречь редкие авто старых эпох в гараже!).
              В финале начисляются только большие победные баллы, после чего проходит церемония награждения и победителю вручается <b>Кубок Чемпиона 🏆</b>!
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[8px] leading-relaxed">
            <div className="p-2.5 bg-[#0a0e1f] border border-[#2a3555]">
              <div className="text-[#ffdd00] font-bold mb-1">📌 ГЛАВНАЯ ШПАРГАЛКА НА КАЖДЫЙ ДЕНЬ:</div>
              <ul className="space-y-1 text-[#ccc]">
                <li>• <b>До 22:00 МСК</b> успей прокачать машины (Пн/Ср/Пт) или расставить их на гонки (Вт/Чт/Сб).</li>
                <li>• <b>1 машина = 1 магазин</b> за один день тюнинга; Турбина/Компрессор требуют <b>Интеркулер</b>.</li>
                <li>• <b>Вторник:</b> ⛔ без метки «Автоспорт», но там же до 22:00 запись «Автоспорта» на <b>Турнир</b>!</li>
                <li>• <b>Дождь (25%):</b> проверяй погоду — на Сликах по грунту/снегу/песку машина не стартует!</li>
              </ul>
            </div>
            <div className="p-2.5 bg-[#0a0e1f] border border-[#2a3555]">
              <div className="text-[#00ddff] font-bold mb-1">📌 СУББОТА, ВОСКРЕСЕНЬЕ И ЭКОНОМИКА:</div>
              <ul className="space-y-1 text-[#ccc]">
                <li>• <b>Суббота:</b> 1 авто можно на все 3 заезда; в Главной гонке разводи свои авто по разным категориям <b>I–VII</b>.</li>
                <li>• <b>Воскресенье:</b> единственные сутки для покупки авто в салонах (лидеру — 1 салон, отстающим — до 4).</li>
                <li>• Редкие авто <b>4★–5★</b> дорожают каждые 2 года, а отстающим помогают спонсоры (<b>+$10,000</b>) и лидер.</li>
                <li>• Первым закрывай <b>Достижения (+$10,000)</b> и торгуйся с живыми соперниками во вкладке <b>ТОРГОВЛЯ</b>!</li>
              </ul>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={resetSandbox}
              className="retro-btn text-[8px] py-1.5 px-3"
              style={{ backgroundColor: '#221a08', border: '2px solid #ffaa00', color: '#ffcc55' }}
            >
              ↺ ПРОЙТИ НЕДЕЛЮ ЗАНОВО
            </button>
            <button
              type="button"
              onClick={onBack}
              className="retro-btn text-[9px] py-2 px-6"
              style={{ backgroundColor: '#00331c', border: '2px solid #00ff88', color: '#00ff88' }}
            >
              🏁 ОТЛИЧНО, ВЕРНУТЬСЯ В ИГРУ!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default InteractiveTutorial;
