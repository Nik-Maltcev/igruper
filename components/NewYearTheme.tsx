import React from 'react';

const BALL_COLORS = [
  { fill: '#ff3355', shine: '#ff99aa', glow: 'rgba(255, 51, 85, 0.7)' },
  { fill: '#ffcc22', shine: '#fff0aa', glow: 'rgba(255, 204, 34, 0.7)' },
  { fill: '#00dd88', shine: '#99ffdd', glow: 'rgba(0, 221, 136, 0.7)' },
  { fill: '#33bbff', shine: '#bbecff', glow: 'rgba(51, 187, 255, 0.7)' },
  { fill: '#cc55ff', shine: '#eebbff', glow: 'rgba(204, 85, 255, 0.7)' },
];

const SNOWFLAKES = [
  { left: '4%', delay: '0s', dur: '11s', size: 8 },
  { left: '12%', delay: '2.5s', dur: '13s', size: 6 },
  { left: '21%', delay: '5s', dur: '10s', size: 9 },
  { left: '31%', delay: '1.2s', dur: '14s', size: 6 },
  { left: '42%', delay: '4.1s', dur: '12s', size: 8 },
  { left: '53%', delay: '0.7s', dur: '11.5s', size: 7 },
  { left: '64%', delay: '3.3s', dur: '13.5s', size: 8 },
  { left: '74%', delay: '6s', dur: '10.5s', size: 6 },
  { left: '85%', delay: '1.8s', dur: '12.5s', size: 9 },
  { left: '94%', delay: '4.7s', dur: '11s', size: 7 },
];

// Пиксельная новогодняя ёлочка с шариками и звездой
const PixelChristmasTree: React.FC<{ flip?: boolean }> = ({ flip = false }) => (
  <svg
    width="68"
    height="86"
    viewBox="0 0 34 43"
    shapeRendering="crispEdges"
    style={{ transform: flip ? 'scaleX(-1)' : undefined, filter: 'drop-shadow(0 0 8px rgba(0, 255, 120, 0.22))' }}
  >
    {/* Золотая звезда */}
    <rect x="16" y="1" width="2" height="2" fill="#ffee55" />
    <rect x="14" y="3" width="6" height="2" fill="#ffcc00" />
    <rect x="16" y="5" width="2" height="2" fill="#ffaa00" />

    {/* Ярусы хвои */}
    <rect x="14" y="7" width="6" height="3" fill="#157a3c" />
    <rect x="12" y="10" width="10" height="3" fill="#116632" />
    <rect x="15" y="9" width="4" height="1" fill="#24a153" />

    <rect x="10" y="13" width="14" height="4" fill="#157a3c" />
    <rect x="8" y="17" width="18" height="4" fill="#0f572a" />
    <rect x="12" y="15" width="10" height="1" fill="#24a153" />

    <rect x="7" y="21" width="20" height="4" fill="#157a3c" />
    <rect x="5" y="25" width="24" height="4" fill="#0f572a" />
    <rect x="3" y="29" width="28" height="4" fill="#0b4420" />
    {/* Снежок на ветках */}
    <rect x="12" y="12" width="3" height="1" fill="#dff6ff" />
    <rect x="19" y="12" width="3" height="1" fill="#dff6ff" />
    <rect x="8" y="20" width="4" height="1" fill="#dff6ff" />
    <rect x="22" y="20" width="4" height="1" fill="#dff6ff" />
    <rect x="4" y="32" width="5" height="1" fill="#dff6ff" />
    <rect x="25" y="32" width="5" height="1" fill="#dff6ff" />

    {/* Ствол и подставка */}
    <rect x="14" y="33" width="6" height="5" fill="#6b3e1e" />
    <rect x="10" y="38" width="14" height="3" fill="#8c2323" />
    <rect x="11" y="39" width="12" height="1" fill="#ffcc33" />

    {/* Ёлочные шарики (с анимацией мерцания) */}
    <rect x="15" y="11" width="2" height="2" fill="#ff3355" className="ny-twinkle-1" />
    <rect x="11" y="17" width="2" height="2" fill="#ffcc22" className="ny-twinkle-2" />
    <rect x="20" y="16" width="2" height="2" fill="#33ccff" className="ny-twinkle-3" />
    <rect x="9" y="24" width="2" height="2" fill="#cc55ff" className="ny-twinkle-3" />
    <rect x="16" y="23" width="2" height="2" fill="#ff3355" className="ny-twinkle-2" />
    <rect x="22" y="25" width="2" height="2" fill="#ffcc22" className="ny-twinkle-1" />
    <rect x="7" y="29" width="2" height="2" fill="#00ee99" className="ny-twinkle-1" />
    <rect x="14" y="29" width="2" height="2" fill="#33ccff" className="ny-twinkle-2" />
    <rect x="24" y="29" width="2" height="2" fill="#ff3355" className="ny-twinkle-3" />
  </svg>
);

const NewYearTheme: React.FC = () => {
  return (
    <>
      <style>{`
        @keyframes nySnowFall {
          0% { transform: translate3d(0, -16px, 0); opacity: 0; }
          12% { opacity: 0.75; }
          88% { opacity: 0.65; }
          100% { transform: translate3d(14px, 100vh, 0); opacity: 0; }
        }
        @keyframes nyTwinkle {
          0%, 100% { opacity: 1; filter: brightness(1.25); }
          50% { opacity: 0.55; filter: brightness(0.8); }
        }
        @keyframes nyBallSwing {
          0%, 100% { transform: rotate(-3deg); }
          50% { transform: rotate(3deg); }
        }
        .ny-twinkle-1 { animation: nyTwinkle 1.8s ease-in-out infinite; }
        .ny-twinkle-2 { animation: nyTwinkle 2.3s ease-in-out 0.6s infinite; }
        .ny-twinkle-3 { animation: nyTwinkle 2.0s ease-in-out 1.1s infinite; }
      `}</style>

      {/* 1. Верхняя еловая гирлянда с новогодними шариками */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 pointer-events-none select-none overflow-hidden"
        style={{ zIndex: 42, height: '26px' }}
      >
        {/* Тонкая хвойная нить по самому верху */}
        <div
          style={{
            height: '4px',
            background:
              'repeating-linear-gradient(90deg, #0d4f28 0px, #17783e 6px, #0a3b1d 6px, #0a3b1d 10px)',
            borderBottom: '1px solid #228b4a',
            boxShadow: '0 1px 6px rgba(0, 220, 120, 0.25)',
          }}
        />
        {/* Подвешенные ёлочные шарики */}
        <div className="flex justify-around items-start px-2 sm:px-8">
          {Array.from({ length: 14 }).map((_, idx) => {
            const c = BALL_COLORS[idx % BALL_COLORS.length];
            const cordH = idx % 2 === 0 ? 5 : 8;
            return (
              <div
                key={idx}
                className={idx % 2 !== 0 ? 'hidden sm:flex flex-col items-center' : 'flex flex-col items-center'}
                style={{
                  transformOrigin: 'top center',
                  animation: `nyBallSwing ${2.6 + (idx % 3) * 0.4}s ease-in-out ${(idx % 4) * 0.3}s infinite`,
                }}
              >
                {/* Ниточка и крепление шарика */}
                <div style={{ width: '1px', height: `${cordH}px`, backgroundColor: '#99aa99' }} />
                <div style={{ width: '4px', height: '2px', backgroundColor: '#ddbb55' }} />
                {/* Сам новогодний шарик с пиксельным бликом */}
                <div
                  className={`ny-twinkle-${(idx % 3) + 1}`}
                  style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: c.fill,
                    boxShadow: `0 0 8px ${c.glow}`,
                    position: 'relative',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '2px',
                      left: '2px',
                      width: '3px',
                      height: '3px',
                      borderRadius: '50%',
                      backgroundColor: c.shine,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Лёгкий ненавязчивый снежок */}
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
              top: '-16px',
              left: f.left,
              fontSize: `${f.size}px`,
              color: '#d8f3ff',
              opacity: 0,
              textShadow: '0 0 4px rgba(180, 235, 255, 0.6)',
              animation: `nySnowFall ${f.dur} linear ${f.delay} infinite`,
            }}
          >
            ❄
          </span>
        ))}
      </div>

      {/* 3. Нарядные пиксельные ёлочки с шариками в нижних углах (не перекрывают клики!) */}
      <div
        aria-hidden="true"
        className="hidden sm:block fixed pointer-events-none select-none opacity-85"
        style={{ bottom: '42px', left: '8px', zIndex: 36 }}
      >
        <PixelChristmasTree />
      </div>
      <div
        aria-hidden="true"
        className="fixed pointer-events-none select-none opacity-75 sm:opacity-85 scale-75 sm:scale-100 origin-bottom-right"
        style={{ bottom: '42px', right: '8px', zIndex: 36 }}
      >
        <PixelChristmasTree flip />
      </div>
    </>
  );
};

export default NewYearTheme;
