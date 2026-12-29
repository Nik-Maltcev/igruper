import React, { useState } from 'react';
import { ClaimedAchievement } from '../types';
import { ACHIEVEMENTS, ACHIEVEMENT_REWARD } from '../services/achievements';

interface RulesProps {
  onBack: () => void;
  claimedAchievements?: ClaimedAchievement[];
  onStartOnboarding?: () => void;
  onStartInteractiveTutorial?: () => void;
  hintsEnabled?: boolean;
  onToggleHints?: () => void;
}

type Section = 'general' | 'races' | 'cards' | 'tuning' | 'weather' | 'misc' | 'achievements';

const SECTIONS: { id: Section; title: string }[] = [
  { id: 'general', title: 'ОБЩИЕ ПОЛОЖЕНИЯ' },
  { id: 'races', title: 'ОСОБЕННОСТИ ГОНОК' },
  { id: 'cards', title: 'КАРТОЧКИ МАШИН' },
  { id: 'tuning', title: 'ТЮНИНГ' },
  { id: 'weather', title: 'ВЛИЯНИЕ ОСАДКОВ' },
  { id: 'misc', title: 'РАЗНОЕ' },
  { id: 'achievements', title: '🏆 ДОСТИЖЕНИЯ' },
];

const P: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <p className={`text-[8px] leading-relaxed ${className}`}>{children}</p>
);

const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="bg-[#2a2a00] border border-[#ffaa00] p-2 text-[8px] text-[#ffdd00] leading-relaxed">{children}</div>
);

const Rules: React.FC<RulesProps> = ({ onBack, claimedAchievements = [], onStartOnboarding, onStartInteractiveTutorial, hintsEnabled = true, onToggleHints }) => {
  const [tab, setTab] = useState<Section>('general');
  const claimedMap = new Map(claimedAchievements.map(a => [a.achievementId, a]));

  const tbl = "text-[7px] border border-[#222] p-1.5";
  const hdr = "text-[6px] border border-[#222] p-1.5 text-[#555] uppercase bg-[#111]";

  return (
    <div className="p-3 max-w-4xl mx-auto">
      <div className="flex flex-wrap justify-between items-center mb-3 gap-2">
        <h2 className="text-sm retro-title">📖 ПРАВИЛА</h2>
        <div className="flex flex-wrap items-center gap-2">
          {onToggleHints && (
            <button
              onClick={onToggleHints}
              className="retro-btn text-[8px] py-1 px-2.5"
              style={{
                backgroundColor: hintsEnabled ? '#122638' : '#1a1a2e',
                border: `2px solid ${hintsEnabled ? '#00aaff' : '#555'}`,
                color: hintsEnabled ? '#00ddff' : '#888',
              }}
              title="Включить или отключить подсказки первой недели"
            >
              💡 ПОДСКАЗКИ: {hintsEnabled ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
          )}
          {onStartInteractiveTutorial && (
            <button
              onClick={onStartInteractiveTutorial}
              className="retro-btn text-[8px] py-1 px-3"
              style={{ backgroundColor: '#002c1e', border: '2px solid #00ffaa', color: '#00ffaa' }}
            >
              🎮 УЧЕБНАЯ НЕДЕЛЯ
            </button>
          )}
          {onStartOnboarding && (
            <button
              onClick={onStartOnboarding}
              className="retro-btn text-[8px] py-1 px-3"
              style={{ backgroundColor: '#122638', border: '2px solid #00aaff', color: '#00ddff' }}
            >
              🎓 ОБУЧЕНИЕ
            </button>
          )}
          <button onClick={onBack} className="retro-btn text-[8px] py-1.5 px-3" style={{backgroundColor:'#1a1a2e', border:'2px solid #88aaff', color:'#bbddff'}}>← НАЗАД</button>
        </div>
      </div>

      {/* Подвкладки */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        {SECTIONS.map(sec => (
          <button key={sec.id} onClick={() => setTab(sec.id)}
            className="retro-btn text-[7px] py-1.5 px-2"
            style={{
              backgroundColor: tab === sec.id ? '#1a1a4e' : '#0d0d20',
              border: `2px solid ${tab === sec.id ? '#5555ff' : '#333'}`,
              color: tab === sec.id ? '#fff' : '#888',
            }}>
            {sec.title}
          </button>
        ))}
      </div>

      <div className="pixel-card p-4 space-y-2.5 text-[#aaa]">

        {/* ══════════ ОБЩИЕ ПОЛОЖЕНИЯ ══════════ */}
        {tab === 'general' && <>
          <P>Вы — молодой управляющий гоночной команды, и Ваша задача — за 60 лет своей карьеры набрать больше победных баллов, чем конкуренты.</P>
          <P>В игре события привязаны к календарю и времени. <span className="text-[#ffdd00]">Неделя считается за 2 игровых года.</span></P>
          <P><span className="text-[#ffaa00]">Понедельник</span> — игроки готовят машины к состязаниям: заходят в Расписание, решают, какая тачка на какую гонку отправится, и покупают новые детали, улучшающие характеристики.</P>
          <P><span className="text-[#ffdd00]">Вторник</span> — Городские Состязания. Призы тут небольшие, и сюда не допускаются машины из мира автоспорта с соответствующей меткой. Но игнорировать эти гонки не стоит: победа и даже просто участие приносят Вам победные баллы.</P>
          <P><span className="text-[#ffaa00]">Среда</span> — снова есть время подумать и тюнинговать свои авто.</P>
          <P><span className="text-[#ffdd00]">Четверг</span> — Национальные Соревнования. В этих гонках и призы побольше, и сюда допускаются тачки с меткой «Автоспорт».</P>
          <P><span className="text-[#ffaa00]">Пятница</span> — снова время тюнинга.</P>
          <P><span className="text-[#ff4444]">Суббота</span> — самое интересное: <span className="text-[#ffdd00]">Мировая Серия</span>. Она состоит из трёх гонок, которые проходят не одновременно, поэтому одну и ту же машинку можно отправить на все три гонки.</P>
          <P><span className="text-[#ffaa00]">1) Платная гонка</span>. Участие стоит 1000, но и принести может 11000. Занявший последнее место ничего не получает — стоит изучить соперников, прежде чем подтверждать участие.</P>
          <P><span className="text-[#ffaa00]">2) Бонусная гонка</span>. За победу можно получить не только деньги, но и призы — уникальные детали, которые ещё не открыты в магазинах.</P>
          <P><span className="text-[#ffaa00]">3) Главная гонка</span>. Сюда отправляются машины из разных категорий мощности (смотри вкладку «Карточки машин»). Например, требование к гонке — хэтчбеки: значит, все Ваши хэтчбеки могут участвовать в этой гонке и принести деньги. Главное — заранее, с понедельника, заглянуть в Расписание и решить, какая машинка в какой категории мощности будет соревноваться, и всю неделю готовить машинки для этой гонки, чтобы на одну категорию не попали две машины.</P>
          <Note>Важно! Смена дня проходит в 22:00, поэтому все действия текущего игрового дня (закупка деталей, запись на гонки) надо сделать до 22:00.</Note>
        </>}

        {/* ══════════ ОСОБЕННОСТИ ГОНОК ══════════ */}
        {tab === 'races' && <>
          <P>Каждая трасса имеет свои особенности: где-то важна только скорость, где-то ключевое значение имеет управляемость, а есть испытания для внедорожников, где важна проходимость.</P>
          <P>Важность той или иной характеристики выражается в <span className="text-[#ffdd00]">коэффициентах от 0 до 8</span>, которые Вы можете видеть над каждой характеристикой во вкладках «Расписание» и «Гоночный центр».</P>
          <div className="bg-[#111] border border-[#222] p-2">
            <P>Например, трасса ДРЭГ: если над разгоном стоит коэффициент 5, а над управляемостью 0 — на такую трассу нужно отправлять машинки с самым быстрым разгоном, игнорируя управляемость.</P>
          </div>
          <P>Все трассы могут встретиться и на Городских состязаниях, и на Национальных соревнованиях, и в Мировой серии.</P>
          <P>Кроме того, раз в 4 игровых года проводятся <span className="text-[#aa44ff]">Турниры</span>. Турнир начинается в понедельник и завершается в субботу.</P>
          <div className="bg-[#1a0033] border border-[#aa44ff] p-2 space-y-1">
            <P className="!text-[#ccbbff]">Машина, отправленная на Турнир, всю неделю не находится у игрока в гараже. Игрок в это время не может её тюнинговать или записывать на другие гонки.</P>
            <P className="!text-[#ccbbff]">Машинка возвращается к игроку в субботу, после окончания игрового года.</P>
            <P className="!text-[#ccbbff]">На Турнир отправляются машины только с меткой «Автоспорт».</P>
          </div>
        </>}

        {/* ══════════ КАРТОЧКИ МАШИН ══════════ */}
        {tab === 'cards' && <>
          <P>У каждой карточки машинки есть метки: <span className="text-[#ffdd00]">класс, эпоха, кузов, редкость, страна</span>.</P>
          <P>На некоторых машинках есть особые, дополнительные метки: <span className="text-[#ff8800]">комфорт, автоспорт, widow maker, hot hatch, muscle car и коллекция</span>.</P>
          <P>Некоторые машинки сочетают в себе несколько особых меток. Такие наиболее ценные, потому что могут закрыть многие требования на гонках.</P>
          <P>Также существуют <span className="text-[#ffdd00]">категории мощности</span> — чтобы на главной гонке Мировой Серии машины состязались с равными конкурентами. Категория показана римской цифрой на монетке справа от карточки машины.</P>
          <div className="grid grid-cols-2 gap-1">
            {[
              ['I', 'до 120 лс'],
              ['II', '121–200 лс'],
              ['III', '201–300 лс'],
              ['IV', '301–450 лс'],
              ['V', '451–650 лс'],
              ['VI', '651–900 лс'],
              ['VII', 'выше 900 лс'],
            ].map(([rom, label]) => (
              <div key={rom} className="bg-[#111] border border-[#222] p-1.5 text-[8px] flex items-center gap-2">
                <span className="text-[#ffdd00] font-bold">{rom}</span>
                <span>{label}</span>
              </div>
            ))}
          </div>
        </>}

        {/* ══════════ ТЮНИНГ ══════════ */}
        {tab === 'tuning' && <>
          <P>Каждую характеристику каждой машины можно улучшить, купив соответствующие детали.</P>
          <Note>Важно: каждый день тюнинга одна машина может отправиться только в один магазин. В другой магазин Вы можете её отправить только на следующий день тюнинга.</Note>
          <P>В магазинах запчастей даются подсказки, что именно какая деталь улучшает или ухудшает.</P>
          <P>В зависимости от класса на машину можно установить <span className="text-[#ffdd00]">от 4 до 16 деталей</span>.</P>
          <P>Прирост по характеристикам обусловлен и показателями самой детали, и коэффициентами машинки:</P>
          <div className="bg-[#001a00] border border-[#00aa55] p-2 space-y-1">
            <P className="!text-[#88ffaa]">У машины мощность 100 лс, коэффициент под этой графой 0,8. Игрок покупает деталь, прибавляющую 10 лс — машинка получает 8 лс (10 × 0,8).</P>
            <P className="!text-[#88ffaa]">Если бы коэффициент был 1,2 — игрок получил бы 12 лс к своей машинке.</P>
          </div>
          <P>Чтобы установить <span className="text-[#ffdd00]">турбину или компрессор</span>, сначала нужно обязательно установить <span className="text-[#ffdd00]">интеркулер</span>.</P>
          <P><span className="text-[#ffdd00]">Распредвал</span> можно установить только один: Нижний, Верхний или Универсальный.</P>
          <P><span className="text-[#ffdd00]">Шины</span> можно установить только одни: Слики, Гоночные, Универсальные, Внедорожные.</P>
          <P><span className="text-[#ffdd00]">Дифференциал</span> можно установить только один: повышенного трения (ДиффПТ — акцент на Управляемости) или СамоБлокирующийся (ДиффСБ — акцент на Проходимости).</P>
          <P>Каждую деталь (кроме расточки — это действие необратимо) можно снять у <span className="text-[#ff8800]">Jam Shoot</span> и впоследствии заменить на новую. Операция бесплатна, но снятую деталь Jam Shoot в качестве оплаты забирает себе.</P>
        </>}

        {/* ══════════ ВЛИЯНИЕ ОСАДКОВ ══════════ */}
        {tab === 'weather' && <>
          <P>С вероятностью 25% во время гонок может пойти дождь. И то, какие шины установлены на машине, может повлиять на результат заезда.</P>
          <P>Изменения поведения машины в дождь при разных шинах на разных дорожных покрытиях:</P>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead><tr>
                <th className={hdr}>Трасса</th><th className={hdr}>Универс.</th><th className={hdr}>Гоночные</th><th className={hdr}>Внедор.</th><th className={hdr}>Слики</th>
              </tr></thead>
              <tbody>
                <tr><td className={tbl}>Песок / Болото</td><td className={`${tbl} text-[#ff6666]`}>-10П -10У +0,5с</td><td className={`${tbl} text-[#ff4444]`}>-15П -20У +1с</td><td className={`${tbl} text-[#44ff44]`}>без изменений</td><td className={`${tbl} text-[#ff4444]`}>Не едет</td></tr>
                <tr><td className={tbl}>Снег / Лёд / Полигон</td><td className={`${tbl} text-[#ff6666]`}>-15П -20У +1с</td><td className={`${tbl} text-[#ff4444]`}>-20П -25У +1,5с</td><td className={`${tbl} text-[#44ff44]`}>без изменений</td><td className={`${tbl} text-[#ff4444]`}>Не едет</td></tr>
                <tr><td className={tbl}>Грунтовка / Мотокросс</td><td className={`${tbl} text-[#ff6666]`}>-10П -5У</td><td className={`${tbl} text-[#ff4444]`}>-15П -10У</td><td className={`${tbl} text-[#44ff44]`}>без изменений</td><td className={`${tbl} text-[#ff4444]`}>Не едет</td></tr>
                <tr><td className={tbl}>Сельская дорога / Лес</td><td className={`${tbl} text-[#ff6666]`}>-5П</td><td className={`${tbl} text-[#ff4444]`}>-15У -5П +0,5с</td><td className={`${tbl} text-[#ffff00]`}>-5У</td><td className={`${tbl} text-[#ff4444]`}>-30У -10П +1,5с</td></tr>
                <tr><td className={tbl}>Асфальт (все остальные трассы)</td><td className={`${tbl} text-[#44ff44]`}>без изменений</td><td className={`${tbl} text-[#ff6666]`}>-20У</td><td className={`${tbl} text-[#ff6666]`}>-15У +1с</td><td className={`${tbl} text-[#ff4444]`}>-30У +1с</td></tr>
              </tbody>
            </table>
          </div>
          <P>Таким образом, слики хоть и дают максимальный прирост характеристик, опасны на трассах с плохим покрытием.</P>
          <Note>Если из-за дождя и неподходящих шин управляемость или проходимость машины опускается ниже нуля, машина не едет.</Note>
        </>}

        {/* ══════════ РАЗНОЕ ══════════ */}
        {tab === 'misc' && <>
          <P className="text-white font-bold">🤝 Поддержка отстающих</P>
          <P>Игрок, занимающий последнее место в турнирной таблице, получает утешительные <span className="text-[#00ff00]">10000</span> от спонсоров.</P>
          <P>Если какой-то игрок 2 и более раз остаётся первым в турнирной таблице по окончанию игрового года (суббота), он выделяет <span className="text-[#00ff00]">4000</span> последнему игроку и <span className="text-[#00ff00]">2500</span> предпоследнему.</P>

          <P className="text-white font-bold mt-2">🏪 Автосалоны</P>
          <P>Игрок, занимающий первое место, может купить авто лишь в одном автосалоне; игроки на последних местах могут закупаться во всех четырёх. Игроки на промежуточных местах закупаются в 2-ух / 3-ёх автосалонах.</P>
          <P>Автосалоны открываются в <span className="text-[#ffdd00]">22:00 субботы</span> и открыты до <span className="text-[#ffdd00]">22:00 воскресенья</span>. За эти сутки нужно успеть купить автомобили — среди недели такой возможности не будет.</P>
          <P>Количество каждой модели ограничено её редкостью: если редкость 1 — таких моделей в салоне 5, и наоборот, машины с редкостью 5 существуют в штучном экземпляре.</P>
          <P>Рекомендуется к открытию автосалонов примерно знать, какая машина Вам нужна. Иначе, пока Вы думаете, редкие машины раскупят другие игроки.</P>
          <P>Создать искусственный дефицит не получится: продавать только что купленную машину запрещено. Продавать можно только б/у машины.</P>

          <P className="text-white font-bold mt-2">💰 Цены на б/у машины</P>
          <P>Цены меняются с годами соответственно редкости (каждые 2 игровых года):</P>
          <table className="w-full border-collapse">
            <thead><tr><th className={hdr}>Редкость</th><th className={hdr}>Изменение цены</th><th className={hdr}>Предел</th></tr></thead>
            <tbody>
              <tr><td className={tbl}>Р 1</td><td className={`${tbl} text-[#ff4444]`}>−600</td><td className={tbl}>пока не опустится до половины изначальной</td></tr>
              <tr><td className={tbl}>Р 2</td><td className={`${tbl} text-[#ff4444]`}>−300</td><td className={tbl}>пока не опустится до половины изначальной</td></tr>
              <tr><td className={tbl}>Р 3</td><td className={tbl}>без изменений</td><td className={tbl}>—</td></tr>
              <tr><td className={tbl}>Р 4</td><td className={`${tbl} text-[#44ff44]`}>+500</td><td className={tbl}>—</td></tr>
              <tr><td className={tbl}>Р 5</td><td className={`${tbl} text-[#44ff44]`}>+1000</td><td className={tbl}>—</td></tr>
            </tbody>
          </table>
          <P>Таким образом, купленные в начале игры редкие машины со временем станут хорошим капиталовложением. Но не спешите продавать их все: требования на старые эпохи могут быть и в конце игры.</P>
        </>}

        {/* ══════════ ДОСТИЖЕНИЯ ══════════ */}
        {tab === 'achievements' && <>
          <Note>
            За каждое достижение выдаётся награда <b>${ACHIEVEMENT_REWARD.toLocaleString('ru-RU')}</b>, но получить её может только <b>один игрок</b> — первый выполнивший минимальное условие. Полученное достижение помечается <span className="text-[#ff5555] font-bold">красным</span> и больше не выдаётся никому (даже если победитель позже продаст машины).
          </Note>
          <div className="space-y-2 mt-2">
            {ACHIEVEMENTS.map(ach => {
              const claimed = claimedMap.get(ach.id);
              return (
                <div
                  key={ach.id}
                  className="p-2.5 border-2 transition-colors"
                  style={
                    claimed
                      ? {
                          backgroundColor: '#2a0b0b',
                          borderColor: '#ff4444',
                        }
                      : {
                          backgroundColor: '#0e0e22',
                          borderColor: '#2c2c4a',
                        }
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className="text-[9px] font-bold flex items-center gap-1.5"
                      style={{ color: claimed ? '#ff6666' : '#ffdd00' }}
                    >
                      <span>{ach.icon}</span>
                      <span>{ach.num}. {ach.title}</span>
                    </div>
                    {claimed ? (
                      <span
                        className="text-[7px] px-2 py-0.5 font-bold border border-[#ff4444] text-[#ff8888] bg-[#3a0d0d]"
                      >
                        🔴 ПОЛУЧЕНО: {claimed.winnerName}
                      </span>
                    ) : (
                      <span
                        className="text-[7px] px-2 py-0.5 font-bold border border-[#00aa55] text-[#00ff88] bg-[#0a2216]"
                      >
                        💰 +${ACHIEVEMENT_REWARD.toLocaleString('ru-RU')}
                      </span>
                    )}
                  </div>
                  <p
                    className="text-[8px] mt-1 leading-relaxed"
                    style={{ color: claimed ? '#cc8888' : '#ccc' }}
                  >
                    {ach.description}
                  </p>
                </div>
              );
            })}
          </div>
        </>}

      </div>
    </div>
  );
};

export default Rules;
