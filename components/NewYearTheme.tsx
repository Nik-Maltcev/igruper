import React from 'react';

const BALL_COLORS = [
  { fill: '#ff2442', dark: '#a80c24', shine: '#ffb3c1', glow: 'rgba(255, 36, 66, 0.85)' },
  { fill: '#ffcc11', dark: '#b58400', shine: '#fff5b8', glow: 'rgba(255, 204, 17, 0.85)' },
  { fill: '#00e088', dark: '#008a52', shine: '#b3ffe0', glow: 'rgba(0, 224, 136, 0.85)' },
  { fill: '#22bbff', dark: '#006da8', shine: '#c2eeff', glow: 'rgba(34, 187, 255, 0.85)' },
  { fill: '#d54cff', dark: '#8019a8', shine: '#f4c7ff', glow: 'rgba(213, 76, 255, 0.85)' },
];

const SNOWFLAKES = [
  { left: '3%', delay: '0s', dur: '9.5s', size: 10 },
  { left: '9%', delay: '3.2s', dur: '12s', size: 7 },
  { left: '16%', delay: '1.4s', dur: '10.5s', size: 11 },
  { left: '23%', delay: '5.1s', dur: '13s', size: 8 },
  { left: '30%', delay: '0.6s', dur: '11s', size: 9 },
  { left: '38%', delay: '4.0s', dur: '12.5s', size: 7 },
  { left: '46%', delay: '2.1s', dur: '10s', size: 11 },
  { left: '54%', delay: '6.2s', dur: '11.5s', size: 8 },
  { left: '62%', delay: '0.9s', dur: '13.2s', size: 9 },
  { left: '70%', delay: '3.7s', dur: '10.2s', size: 10 },
  { left: '78%', delay: '5.4s', dur: '12.2s', size: 7 },
  { left: '85%', delay: '1.7s', dur: '9.8s', size: 11 },
  { left: '91%', delay: '4.4s', dur: '11.8s', size: 8 },
  { left: '97%', delay: '2.8s', dur: '10.8s', size: 9 },
];

// Нарядная пиксельная новогодняя ёлочка с игрушками, звездой и подарками под ёлкой
export const PixelChristmasTree: React.FC<{ size?: number; flip?: boolean }> = ({
  size = 84,
  flip = false,
}) => {
  const h = Math.round((size * 46) / 36);
  return (
    <svg
      width={size}
      height={h}
      viewBox="0 0 36 46"
      shapeRendering="crispEdges"
      style={{
        transform: flip ? 'scaleX(-1)' : undefined,
        filter: 'drop-shadow(0 0 10px rgba(0, 255, 136, 0.28))',
      }}
    >
      {/* Сияющая золотая звезда */}
      <rect x="17" y="0" width="2" height="2" fill="#fff488" />
      <rect x="15" y="2" width="6" height="2" fill="#ffdd22" />
      <rect x="13" y="3" width="10" height="1" fill="#ffcc00" />
      <rect x="16" y="4" width="4" height="2" fill="#ffaa00" />
      <rect x="17" y="6" width="2" height="1" fill="#ff8800" />

      {/* Ярус 1 */}
      <rect x="15" y="7" width="6" height="2" fill="#1d9448" />
      <rect x="13" y="9" width="10" height="3" fill="#147537" />
      <rect x="11" y="12" width="14" height="2" fill="#0f5c2a" />
      <rect x="11" y="13" width="4" height="1" fill="#e6f9ff" />
      <rect x="21" y="13" width="4" height="1" fill="#e6f9ff" />

      {/* Ярус 2 */}
      <rect x="11" y="14" width="14" height="3" fill="#1d9448" />
      <rect x="9" y="17" width="18" height="3" fill="#147537" />
      <rect x="7" y="20" width="22" height="3" fill="#0f5c2a" />
      <rect x="7" y="22" width="5" height="1" fill="#e6f9ff" />
      <rect x="24" y="22" width="5" height="1" fill="#e6f9ff" />

      {/* Ярус 3 */}
      <rect x="8" y="23" width="20" height="3" fill="#1d9448" />
      <rect x="6" y="26" width="24" height="3" fill="#147537" />
      <rect x="4" y="29" width="28" height="3" fill="#0f5c2a" />
      <rect x="2" y="32" width="32" height="3" fill="#0b461f" />
      <rect x="2" y="34" width="7" height="1" fill="#e6f9ff" />
      <rect x="15" y="34" width="6" height="1" fill="#e6f9ff" />
      <rect x="27" y="34" width="7" height="1" fill="#e6f9ff" />

      {/* Золотая бусинная гирлянда по диагонали */}
      <rect x="14" y="11" width="2" height="1" fill="#ffe066" />
      <rect x="17" y="12" width="2" height="1" fill="#ffe066" />
      <rect x="20" y="13" width="2" height="1" fill="#ffe066" />
      <rect x="10" y="18" width="2" height="1" fill="#ffe066" />
      <rect x="14" y="19" width="2" height="1" fill="#ffe066" />
      <rect x="18" y="20" width="2" height="1" fill="#ffe066" />
      <rect x="22" y="21" width="2" height="1" fill="#ffe066" />
      <rect x="7" y="27" width="2" height="1" fill="#ffe066" />
      <rect x="12" y="28" width="2" height="1" fill="#ffe066" />
      <rect x="17" y="29" width="2" height="1" fill="#ffe066" />
      <rect x="22" y="30" width="2" height="1" fill="#ffe066" />
      <rect x="27" y="31" width="2" height="1" fill="#ffe066" />

      {/* Крупные мерцающие ёлочные шарики */}
      <rect x="16" y="9" width="2" height="2" fill="#ff2442" className="ny-twinkle-1" />
      <rect x="12" y="15" width="2" height="2" fill="#22bbff" className="ny-twinkle-2" />
      <rect x="21" y="16" width="2" height="2" fill="#ffcc11" className="ny-twinkle-3" />
      <rect x="9" y="21" width="2" height="2" fill="#d54cff" className="ny-twinkle-3" />
      <rect x="17" y="23" width="3" height="3" fill="#ff2442" className="ny-twinkle-2" />
      <rect x="17" y="23" width="1" height="1" fill="#ffb3c1" className="ny-twinkle-2" />
      <rect x="24" y="25" width="2" height="2" fill="#00e088" className="ny-twinkle-1" />
      <rect x="6" y="30" width="3" height="3" fill="#ffcc11" className="ny-twinkle-1" />
      <rect x="6" y="30" width="1" height="1" fill="#fff5b8" className="ny-twinkle-1" />
      <rect x="14" y="31" width="2" height="2" fill="#22bbff" className="ny-twinkle-2" />
      <rect x="26" y="31" width="3" height="3" fill="#ff2442" className="ny-twinkle-3" />

      {/* Ствол и подарки под ёлочкой */}
      <rect x="15" y="35" width="6" height="5" fill="#6b3e1e" />
      {/* Подарок слева (красный с золотой лентой) */}
      <rect x="7" y="37" width="7" height="6" fill="#d61c38" />
      <rect x="10" y="37" width="1" height="6" fill="#ffdd33" />
      <rect x="7" y="39" width="7" height="1" fill="#ffdd33" />
      <rect x="9" y="36" width="3" height="1" fill="#ffdd33" />
      {/* Подарок справа (синий с серебряной лентой) */}
      <rect x="22" y="38" width="7" height="5" fill="#1b7ced" />
      <rect x="25" y="38" width="1" height="5" fill="#ffffff" />
      <rect x="22" y="40" width="7" height="1" fill="#ffffff" />
      <rect x="24" y="37" width="3" height="1" fill="#ffffff" />
      {/* Снежная подложка */}
      <rect x="4" y="43" width="28" height="2" fill="#dff6ff" />
    </svg>
  );
};

// Пиксельный подвесной ёлочный шарик
const PixelOrnamentBall: React.FC<{
  color: (typeof BALL_COLORS)[number];
  cordHeight: number;
  animIdx: number;
}> = ({ color, cordHeight, animIdx }) => (
  <svg width="20" height={cordHeight + 20} viewBox={`0 0 20 ${cordHeight + 20}`} shapeRendering="crispEdges">
    {/* Ниточка */}
    <rect x="9" y="0" width="2" height={cordHeight} fill="#a8c2b2" />
    {/* Золотая шапочка шарика */}
    <rect x="7" y={cordHeight} width="6" height="2" fill="#ffcc33" />
    {/* Сам ёлочный шар */}
    <g className={`ny-twinkle-${(animIdx % 3) + 1}`}>
      <rect x="5" y={cordHeight + 2} width="10" height="2" fill={color.fill} />
      <rect x="3" y={cordHeight + 4} width="14" height="8" fill={color.fill} />
      <rect x="5" y={cordHeight + 12} width="10" height="2" fill={color.dark} />
      <rect x="7" y={cordHeight + 14} width="6" height="2" fill={color.dark} />
      {/* Узорная полоска и пиксельный блик */}
      <rect x="3" y={cordHeight + 7} width="14" height="2" fill={color.dark} opacity="0.45" />
      <rect x="5" y={cordHeight + 4} width="3" height="3" fill={color.shine} />
      <rect x="5" y={cordHeight + 8} width="2" height="1" fill="#ffffff" />
    </g>
  </svg>
);

// Праздничный новогодний баннер для главного меню / лобби / комнаты (сразу виден на любом экране!)
export const NewYearMenuHeader: React.FC = () => (
  <div
    className="mb-3 px-3 py-2.5 border-2 flex items-center justify-between gap-2 overflow-hidden relative"
    style={{
      background: 'linear-gradient(90deg, #0b2218 0%, #161432 50%, #24101c 100%)',
      borderColor: '#e0a82e',
      boxShadow: '0 0 18px rgba(224, 168, 46, 0.22)',
    }}
  >
    <div className="flex-shrink-0">
      <PixelChristmasTree size={44} />
    </div>
    <div className="text-center space-y-1 flex-grow">
      <div className="text-[9px] sm:text-[11px] font-bold text-[#ffe066]" style={{ textShadow: '2px 2px 0 #000' }}>
        🎄 С НОВЫМ ГОДОМ, ГОНЩИКИ! ✨
      </div>
      <div className="text-[7px] sm:text-[8px] text-[#bfead2] leading-relaxed">
        Праздничный сезон в ИГРУПЕРЕ · быстрых секунд и редких тачек в гараж!
      </div>
    </div>
    <div className="flex-shrink-0">
      <PixelChristmasTree size={44} flip />
    </div>
  </div>
);

const NewYearTheme: React.FC = () => {
  return (
    <>
      <style>{`
        @keyframes nySnowFall {
          0% { transform: translate3d(0, -18px, 0); opacity: 0; }
          10% { opacity: 0.9; }
          90% { opacity: 0.75; }
          100% { transform: translate3d(18px, 100vh, 0); opacity: 0; }
        }
        @keyframes nyTwinkle {
          0%, 100% { opacity: 1; filter: brightness(1.3); }
          50% { opacity: 0.55; filter: brightness(0.8); }
        }
        @keyframes nyBallSwing {
          0%, 100% { transform: rotate(-4deg); }
          50% { transform: rotate(4deg); }
        }
        .ny-twinkle-1 { animation: nyTwinkle 1.7s ease-in-out infinite; }
        .ny-twinkle-2 { animation: nyTwinkle 2.2s ease-in-out 0.55s infinite; }
        .ny-twinkle-3 { animation: nyTwinkle 1.9s ease-in-out 1.05s infinite; }
      `}</style>

      {/* 1. Праздничная верхняя еловая гирлянда во всю ширину в потоке страницы (не перекрывается шапкой!) */}
      <div
        aria-hidden="true"
        className="w-full select-none pointer-events-none overflow-hidden relative"
        style={{
          background: 'linear-gradient(180deg, #0b2617 0%, #0a1518 65%, transparent 100%)',
          borderBottom: '1px solid rgba(46, 180, 96, 0.35)',
        }}
      >
        {/* Пышная хвойная ветка со снежной кромкой */}
        <div
          style={{
            height: '8px',
            background:
              'repeating-linear-gradient(90deg, #0f5c2a 0px, #1f9a4c 8px, #dff6ff 8px, #dff6ff 10px, #126b32 10px, #126b32 18px)',
            boxShadow: '0 2px 10px rgba(0, 224, 120, 0.3)',
          }}
        />
        {/* Подвешенные крупные пиксельные ёлочные шары по всей ширине */}
        <div className="flex justify-around items-start px-2 sm:px-10 pr-24 sm:pr-44 pb-1">
          {Array.from({ length: 12 }).map((_, idx) => {
            const c = BALL_COLORS[idx % BALL_COLORS.length];
            const cordH = idx % 3 === 0 ? 4 : idx % 3 === 1 ? 9 : 6;
            return (
              <div
                key={idx}
                className={idx % 2 !== 0 ? 'hidden sm:flex flex-col items-center' : 'flex flex-col items-center'}
                style={{
                  transformOrigin: 'top center',
                  filter: `drop-shadow(0 0 6px ${c.glow})`,
                  animation: `nyBallSwing ${2.5 + (idx % 3) * 0.45}s ease-in-out ${(idx % 4) * 0.35}s infinite`,
                }}
              >
                <PixelOrnamentBall color={c} cordHeight={cordH} animIdx={idx} />
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Пушистый новогодний снежок поверх фона */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none overflow-hidden"
        style={{ zIndex: 35 }}
      >
        {SNOWFLAKES.map((f, idx) => (
          <span
            key={idx}
            style={{
              position: 'absolute',
              top: '-20px',
              left: f.left,
              fontSize: `${f.size}px`,
              color: '#eaf8ff',
              opacity: 0,
              textShadow: '0 0 6px rgba(170, 230, 255, 0.85)',
              animation: `nySnowFall ${f.dur} linear ${f.delay} infinite`,
            }}
          >
            ❄
          </span>
        ))}
      </div>

      {/* 3. Нарядные пиксельные ёлочки с подарками по нижним углам экрана (и на ПК, и на мобилке!) */}
      <div
        aria-hidden="true"
        className="fixed pointer-events-none select-none opacity-85 sm:opacity-95 scale-75 sm:scale-100 origin-bottom-left"
        style={{ bottom: '38px', left: '6px', zIndex: 36 }}
      >
        <PixelChristmasTree size={86} />
      </div>
      <div
        aria-hidden="true"
        className="fixed pointer-events-none select-none opacity-85 sm:opacity-95 scale-75 sm:scale-100 origin-bottom-right"
        style={{ bottom: '38px', right: '6px', zIndex: 36 }}
      >
        <PixelChristmasTree size={86} flip />
      </div>
    </>
  );
};

export default NewYearTheme;
