import React, { useState, useEffect, useMemo } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { fetchRaceDayResults, fetchPlayers, POWER_CATEGORIES, getScheduleDay, isFinalRaceDay, buildFinalStandings } from '../services/multiplayer';
import { RACES_DATA, TOURNAMENTS_DATA, LAST_RACE_TRACKS } from '../constants';
import { playEffect, stopLoop, setMusicSceneMute } from '../services/sound';
import { Car, FinalStanding, RaceDayResult } from '../types';
import FinaleAward from './FinaleAward';

interface RaceResultsProps {
    roomId: string;
    currentDay: number;
    gameYear?: number;
    playerId?: string;
    authUser?: User | null;
    onTrophyAwarded?: (user: User) => void;
    onExitFinishedGame?: () => Promise<void> | void;
    onBack: () => void;
    mockResults?: RaceDayResult[];
    mockFinaleStandings?: FinalStanding[] | null;
}

// Форматирование времени: ДРЭГ — секунды, остальные — минуты:секунды
function formatTime(seconds: number, raceName: string): string {
    const isDrag = raceName.toLowerCase().includes('дрэг');
    if (isDrag) {
        return `${seconds.toFixed(2)} сек`;
    }
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.round((seconds % 1) * 100);
    if (mins > 0) {
        return `${mins} мин ${secs.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')} сек`;
    }
    return `${secs}.${ms.toString().padStart(2, '0')} сек`;
}

// Баллы слалома/дрифта: «1 234 балла» с правильным окончанием
function formatScore(points: number): string {
    const n = Math.round(points);
    const mod10 = n % 10;
    const mod100 = n % 100;
    const word = (mod10 === 1 && mod100 !== 11) ? 'балл'
        : (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) ? 'балла'
        : 'баллов';
    return `${n.toLocaleString('ru-RU')} ${word}`;
}

// Цвета машинок по позициям
const CAR_COLORS = ['#ffdd00', '#aaaaaa', '#cd7f32', '#4488ff', '#44ff44', '#ff8800', '#aa44ff', '#ff4444'];

// Коэффициенты трассы: те же цвета, что в расписании (RaceSchedule)
const WEIGHT_STAT_KEYS = ['power', 'torque', 'topSpeed', 'acceleration', 'handling', 'offroad'] as const;
const WEIGHT_STAT_LABELS: Record<string, string> = {
    power: 'Мощн.', torque: 'Кр.мом.', topSpeed: 'Скор.', acceleration: 'Разг.', handling: 'Упр.', offroad: 'Прох.',
};

function weightColor(v: number) {
    if (v >= 6) return '#ff4444';
    if (v >= 4) return '#ffaa00';
    if (v >= 2) return '#ffdd00';
    if (v >= 1) return '#ccc';
    return '#333';
}

function getDnsShortBadge(r: any): string {
    if (r?.dnsReason === 'handling') return '🚫 не едет: управляемость < 0 в дождь';
    if (r?.dnsReason === 'offroad') return '🚫 не едет: проходимость < 0 в дождь';
    if (r?.dnsReason === 'both') return '🚫 не едет: упр. и прох. < 0 в дождь';
    return '🚫 не едет: слики + дождь';
}

function getDnsNoticeText(r: any): string {
    if (r?.dnsReason === 'handling') {
        return 'Машина не едет. Неподходящие шины опустили управляемость ниже нуля при дожде на данной трассе. Смотри вкладку ВЛИЯНИЕ ОСАДКОВ в Правилах.';
    }
    if (r?.dnsReason === 'offroad') {
        return 'Машина не едет. Неподходящие шины опустили проходимость ниже нуля при дожде на данной трассе. Смотри вкладку ВЛИЯНИЕ ОСАДКОВ в Правилах.';
    }
    if (r?.dnsReason === 'both') {
        return 'Машина не едет. Неподходящие шины опустили управляемость и проходимость ниже нуля при дожде на данной трассе. Смотри вкладку ВЛИЯНИЕ ОСАДКОВ в Правилах.';
    }
    return 'Машина не едет. На сликах в дождь нельзя стартовать на тяжёлом покрытии. Смотри вкладку ВЛИЯНИЕ ОСАДКОВ в Правилах.';
}

// Порядок показа заездов субботы (Мировая серия) и «Последнего заезда»
function orderDayResults(races: any[], currentDay: number, gameYear: number): any[] {
    const schedule = getScheduleDay(currentDay, gameYear);
    if (schedule.raceType === 'LAST_RACE') {
        const order = LAST_RACE_TRACKS.map(r => r.name);
        return [...races].sort((a, b) => {
            const ia = order.indexOf(a.race_id || a.race_name || '');
            const ib = order.indexOf(b.race_id || b.race_name || '');
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        });
    }
    if (schedule.raceType !== 'WORLD') return races;
    const epochData = (RACES_DATA.epochs || []).find((e: any) => e.year === gameYear);
    const roundData = epochData?.rounds?.find((r: any) => r.round === 3);
    const paidName = roundData?.races?.[0]?.name;
    const bonusName = roundData?.races?.[1]?.name;
    const orderKey = (r: any): number => {
        const rid = r.race_id || '';
        if (paidName && rid === paidName) return 0;
        if (bonusName && rid === bonusName) return 1;
        if (rid.startsWith('main-cat-')) return 2 + (parseInt(rid.slice('main-cat-'.length), 10) || 0);
        if (rid.startsWith('tournament-section-')) return 100 + (parseInt(rid.slice('tournament-section-'.length), 10) || 0);
        if (rid === 'tournament-final') return 200;
        if (rid === 'first-week-bonus') return 250;
        return 300;
    };
    return [...races].sort((a, b) => orderKey(a) - orderKey(b));
}

export default function RaceResults({ roomId, currentDay, gameYear = 1960, playerId, authUser, onTrophyAwarded, onExitFinishedGame, onBack, mockResults, mockFinaleStandings }: RaceResultsProps) {
    const [results, setResults] = useState<RaceDayResult[]>([]);
    const [finaleStandings, setFinaleStandings] = useState<FinalStanding[] | null>(null);
    const [showFinale, setShowFinale] = useState(false);
    const [loading, setLoading] = useState(true);
    const [currentIdx, setCurrentIdx] = useState(0);
    const [viewStep, setViewStep] = useState<'GRID' | 'ANIMATION' | 'WINNERS'>('GRID');
    const [animationProgress, setAnimationProgress] = useState(0);

    useEffect(() => {
        if (mockResults) {
            setShowFinale(false);
            setCurrentIdx(0);
            setViewStep('GRID');
            const raceRows = mockResults.filter((r: any) => r.race_id !== 'game-finale' && (r.results?.length || 0) > 0);
            setResults(orderDayResults(raceRows, currentDay, gameYear));
            setFinaleStandings(mockFinaleStandings || null);
            setLoading(false);
            return;
        }
        async function load() {
            setLoading(true);
            setShowFinale(false);
            const data = await fetchRaceDayResults(roomId, currentDay);
            const finaleRow = (data || []).find((r: any) => r.race_id === 'game-finale');
            const raceRows = (data || []).filter((r: any) => r.race_id !== 'game-finale' && (r.results?.length || 0) > 0);
            setResults(orderDayResults(raceRows, currentDay, gameYear));

            if (finaleRow?.results?.length) {
                setFinaleStandings(finaleRow.results as FinalStanding[]);
            } else if (isFinalRaceDay(currentDay, gameYear)) {
                const pls = await fetchPlayers(roomId);
                const ptsAcc: Record<string, number> = {};
                const monAcc: Record<string, number> = {};
                for (const p of pls) {
                    if (p.pending_rewards?.day === currentDay) {
                        ptsAcc[p.id] = p.pending_rewards.points || 0;
                        monAcc[p.id] = p.pending_rewards.money || 0;
                    }
                }
                setFinaleStandings(buildFinalStandings(pls, ptsAcc, monAcc));
            } else {
                setFinaleStandings(null);
            }
            setLoading(false);
        }
        load();
    }, [roomId, currentDay, gameYear, mockResults, mockFinaleStandings]);

    useEffect(() => {
        if (viewStep === 'ANIMATION') {
            const duration = 4000;
            const interval = 50;
            let elapsed = 0;
            const timer = setInterval(() => {
                elapsed += interval;
                const p = Math.min(100, (elapsed / duration) * 100);
                setAnimationProgress(p);
                if (p >= 100) {
                    clearInterval(timer);
                    setTimeout(() => setViewStep('WINNERS'), 600);
                }
            }, interval);
            return () => clearInterval(timer);
        }
    }, [viewStep]);

    // Стартовая решётка — порядок по алфавиту (имя игрока)
    const currentRace = results[currentIdx] || null;
    const gridOrder = useMemo(() => {
        if (!currentRace?.results?.length) return [];
        return [...currentRace.results].sort((a, b) => (a.playerName || '').localeCompare(b.playerName || ''));
    }, [currentIdx, results]);

    // Гарантированно ставим фоновую музыку на паузу на всём экране результатов/визуализации гонок
    // (в том числе при запуске из интерактивного обучения или повтора)
    useEffect(() => {
        setMusicSceneMute('race-results', true);
        return () => {
            stopLoop();
            setMusicSceneMute('race-results', false);
        };
    }, []);

    // Звуки экрана результатов (фоновая музыка тут стоит на паузе):
    // решётка → звук решётки, анимация → гул гонки (+ звук «не едет» при сликах в дождь),
    // награды → фанфары, экран поддержки отстающих → свой звук.
    useEffect(() => {
        if (!currentRace) return;
        if ((currentRace.race_id || '') === 'catchup-support') { playEffect('catchup'); return; }
        if ((currentRace.race_id || '') === 'first-week-bonus') { playEffect('rewards'); return; }
        if (viewStep === 'GRID') {
            playEffect('grid');
        } else if (viewStep === 'ANIMATION') {
            playEffect('race-visual', { loop: true });
            if (currentRace.results.some(r => (r as any).didNotStart)) playEffect('dns');
        } else if (viewStep === 'WINNERS') {
            playEffect('rewards');
        }
        return () => { stopLoop(); };
    }, [currentIdx, viewStep, currentRace]);

    // Требование трассы: ищем только в эпохе и раунде этого дня
    // (имена гонок повторяются между эпохами с разными требованиями)
    // null — баннер не показывать (спец-заезд), '' — свободная гонка
    const raceRequirement = useMemo<string | null>(() => {
        if (!currentRace) return null;
        const raceId = currentRace.race_id || '';

        const schedule = getScheduleDay(currentDay, gameYear);
        if (schedule.raceType === 'LAST_RACE') {
            const race = LAST_RACE_TRACKS.find(r => r.name === currentRace.race_name || r.name === raceId);
            return (race?.requirement || '').trim();
        }
        const roundNum = schedule.raceType === 'CITY' ? 1
            : schedule.raceType === 'NATIONAL' ? 2
            : schedule.raceType === 'WORLD' ? 3 : 0;
        const epochData = roundNum
            ? (RACES_DATA.epochs || []).find((e: any) => e.year === gameYear)
            : null;
        const roundData = epochData?.rounds?.find((r: any) => r.round === roundNum) || null;

        if (raceId.startsWith('main-cat-')) {
            const ci = parseInt(raceId.replace('main-cat-', ''), 10);
            const cat = POWER_CATEGORIES[ci];
            const underlying = roundData?.races?.[2]?.requirement || '';
            const parts = [cat ? `мощность ${cat.label}` : '', underlying].filter(Boolean);
            return parts.length > 0 ? parts.join(' + ') : null;
        }
        if (raceId.startsWith('tournament-section-')) return 'АВТОСПОРТ';
        if (raceId === 'tournament-final' || raceId === 'first-week-bonus') return null;

        if (schedule.raceType === 'QUALIFICATION') {
            const qual = (RACES_DATA.specials || []).find((s: any) => s.name === 'квалификация');
            const race = (qual?.races || []).find((r: any) => r.name === currentRace.race_name);
            return (race?.requirement || '').trim();
        }
        if (!roundData) return null;
        const race = (roundData.races || []).find((r: any) => r.name === currentRace.race_name);
        if (!race) return null;
        return (race.requirement || roundData.requirement || '').trim();
    }, [currentIdx, results, currentDay, gameYear]);

    // Коэффициенты (веса) трассы заезда — те же, что берёт движок при симуляции:
    // квалификация и эпохи — из races_data, участки турниров — из TOURNAMENTS_DATA
    // (нормированные веса, для показа восстанавливаем целые ×15, как в расписании).
    const raceWeights = useMemo<Record<string, number> | null>(() => {
        if (!currentRace) return null;
        const rid = currentRace.race_id || '';
        const schedule = getScheduleDay(currentDay, gameYear);

        if (schedule.raceType === 'LAST_RACE') {
            const race = LAST_RACE_TRACKS.find(r => r.name === currentRace.race_name || r.name === rid);
            return race?.weights || null;
        }

        if (rid.startsWith('tournament-section-')) {
            const tName = (currentRace.race_name || '').replace(/^🏆\s*/, '').split(':')[0].trim();
            const t = TOURNAMENTS_DATA.find(x => x.name === tName);
            const si = parseInt(rid.slice('tournament-section-'.length), 10) || 0;
            const sec = t?.sections?.[si];
            if (!sec) return null;
            const out: Record<string, number> = {};
            WEIGHT_STAT_KEYS.forEach(k => { out[k] = Math.round((sec.weights as any)[k] * 15); });
            return out;
        }
        if (rid === 'tournament-final' || rid === 'first-week-bonus') return null; // суммы участков — собственных весов нет

        if (schedule.raceType === 'QUALIFICATION') {
            const qual = (RACES_DATA.specials || []).find((s: any) => s.name === 'квалификация');
            const race = (qual?.races || []).find((r: any) => r.name === currentRace.race_name);
            return race?.weights || null;
        }

        const roundNum = schedule.raceType === 'CITY' ? 1 : schedule.raceType === 'NATIONAL' ? 2 : schedule.raceType === 'WORLD' ? 3 : 0;
        const epochData = roundNum ? (RACES_DATA.epochs || []).find((e: any) => e.year === gameYear) : null;
        const roundData = epochData?.rounds?.find((r: any) => r.round === roundNum) || null;
        if (!roundData) return null;
        // Заезды категорий Главной гонки идут по весам основной гонки раунда
        const name = rid.startsWith('main-cat-') ? (roundData.races?.[2]?.name || currentRace.race_name) : currentRace.race_name;
        const race = (roundData.races || []).find((r: any) => r.name === name);
        return race?.weights || null;
    }, [currentIdx, results, currentDay, gameYear]);

    if (loading) {
        return <div className="p-4 text-center text-white">Загрузка результатов...</div>;
    }

    if ((showFinale || results.length === 0) && finaleStandings) {
        return (
            <FinaleAward
                roomId={roomId}
                standings={finaleStandings}
                playerId={playerId}
                authUser={authUser}
                onTrophyAwarded={onTrophyAwarded}
                onExitGame={onExitFinishedGame || onBack}
            />
        );
    }

    if (results.length === 0) {
        return (
            <div className="p-4 max-w-2xl mx-auto">
                <div className="pixel-card p-4 text-center text-[#ffaa00]">
                    В этот день гонок не проводилось.
                </div>
                <button onClick={onBack} className="mt-4 w-full retro-btn" style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
            </div>
        );
    }

    if (!currentRace) {
        return (
            <div className="p-4 max-w-2xl mx-auto">
                <div className="pixel-card p-4 text-center text-[#ffaa00]">Нет данных для этой гонки.</div>
                <button onClick={onBack} className="mt-4 w-full retro-btn" style={{ backgroundColor: '#1a1a2e', border: '2px solid #88aaff', color: '#bbddff' }}>← НАЗАД</button>
            </div>
        );
    }

    if ((currentRace.race_id || '') === 'catchup-support') {
        const d: any = currentRace.results[0] || {};
        const rows: any[] = Array.isArray(d.rows) ? d.rows : [];
        return (
            <div className="p-4 max-w-2xl mx-auto text-white">
                <div className="mb-4">
                    <h2 className="text-xl retro-title text-[#ffaa00]">🤝 ПОДДЕРЖКА ОТСТАЮЩИХ</h2>
                    <div className="text-[10px] text-[#aaa]">Конец этапа — спонсорская поддержка начислена</div>
                </div>
                <div className="pixel-card p-4 bg-[#0a0a14] border-[#333]">
                    <table className="w-full text-[10px]" style={{ borderCollapse: 'collapse' }}>
                        <tbody>
                            <tr className="border-b border-[#333]">
                                <td className="p-2 leading-relaxed">
                                    💰 Отстающий игрок <span className="text-[#44ff44] font-bold">{d.lastPlayer}</span> получает от спонсоров <span className="text-[#00ff00] font-bold">${(d.sponsorBonus || 0).toLocaleString()}</span>
                                </td>
                            </tr>
                            {d.leaderTax && (
                                <tr>
                                    <td className="p-2 leading-relaxed">
                                        👑 Лидирующий игрок <span className="text-[#ffdd00] font-bold">{d.leader}</span>{d.leaderStreak ? <> ({d.leaderStreak} этапа подряд)</> : null} выделяет последнему игроку <span className="text-[#44ff44] font-bold">{d.lastPlayer}</span> <span className="text-[#00ff00] font-bold">${(d.leaderToLast || 0).toLocaleString()}</span>
                                        {(d.leaderToSecondLast || 0) > 0 && <> и предпоследнему игроку <span className="text-[#44ff44] font-bold">{d.secondLastPlayer}</span> <span className="text-[#00ff00] font-bold">${(d.leaderToSecondLast || 0).toLocaleString()}</span></>}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                {rows.length > 0 && (
                    <div className="pixel-card p-0 mt-3 bg-[#0a0a14] border-[#333]">
                        <table className="w-full text-[10px]" style={{ borderCollapse: 'collapse' }}>
                            <thead>
                                <tr className="border-b border-[#333] text-[#aaa]">
                                    <th className="p-2 text-left font-normal">Игрок</th>
                                    <th className="p-2 text-center font-normal">Очки</th>
                                    <th className="p-2 text-right font-normal">Поддержка</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r: any, i: number) => {
                                    const role = r.username === d.leader ? '👑' : r.username === d.lastPlayer ? '💰' : r.username === d.secondLastPlayer ? '🤝' : '';
                                    return (
                                        <tr key={i} className="border-b border-[#222]">
                                            <td className="p-2">
                                                {role && <span className="mr-1">{role}</span>}
                                                <span className="text-white">{r.username}</span>
                                            </td>
                                            <td className="p-2 text-center text-[#888]">{r.points}</td>
                                            <td className="p-2 text-right font-bold" style={{ color: r.delta > 0 ? '#00ff00' : r.delta < 0 ? '#ff4444' : '#555' }}>
                                                {r.delta > 0 ? `+$${r.delta.toLocaleString()}` : r.delta < 0 ? `−$${Math.abs(r.delta).toLocaleString()}` : '—'}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
                <button onClick={onBack} className="mt-4 w-full retro-btn py-3 text-[14px]">ГОТОВО</button>
            </div>
        );
    }
    const isLastRace = currentIdx === results.length - 1;
    const isDrag = (currentRace.race_name || '').toLowerCase().includes('дрэг');

    // Награды дня копились в pending_rewards (не начислялись при запуске гонок).
    // Игрок досмотрел результаты — выдаём ему его награды; повторный просмотр уже ничего не даёт
    const claimPendingRewards = async () => {
        if (!playerId || mockResults) return;
        const { data: p } = await supabase.from('room_players').select('money, points, storage, pending_rewards').eq('id', playerId).single();
        const pend: any = p?.pending_rewards;
        if (!p || !pend || pend.day !== currentDay) return;
        const updates: any = {
            money: (p.money || 0) + (pend.money || 0),
            points: (p.points || 0) + (pend.points || 0),
            pending_rewards: null,
        };
        if (pend.prizes?.length) {
            updates.storage = [...(p.storage || []), ...pend.prizes];
        }
        await supabase.from('room_players').update(updates).eq('id', playerId);
    };

    if ((currentRace.race_id || '') === 'first-week-bonus') {
        const d: any = currentRace.results?.[0] || {};
        const bonusAmount: number = d.bonus || 10000;
        const bonusPlayers: { id?: string; username: string; raceEarnings?: number }[] = Array.isArray(d.players) ? d.players : [];
        const finishBonusScreen = async () => {
            stopLoop();
            await claimPendingRewards();
            if (finaleStandings) {
                setShowFinale(true);
            } else {
                onBack();
            }
        };
        return (
            <div className="p-4 max-w-2xl mx-auto text-white">
                <div
                    className="pixel-card p-5 space-y-4 text-center"
                    style={{
                        backgroundColor: '#101a14',
                        borderColor: '#00ff88',
                        borderWidth: '3px',
                        boxShadow: '0 0 28px rgba(0, 255, 136, 0.35)',
                    }}
                >
                    <div className="text-3xl">🎁</div>
                    <h2 className="text-sm sm:text-base retro-title leading-relaxed" style={{ color: '#00ff88' }}>
                        Вознаграждение за первую игровую неделю  +{bonusAmount}
                    </h2>
                    <div className="text-[9px] text-[#cfe8d8] leading-relaxed">
                        Единоразовый бонус начислен всем игрокам комнаты перед открытием Автосалона!
                    </div>

                    {bonusPlayers.length > 0 && (
                        <div className="pixel-card p-0 bg-[#0a0f12] border-[#264d36] text-left">
                            <table className="w-full text-[10px]" style={{ borderCollapse: 'collapse' }}>
                                <thead>
                                    <tr className="border-b border-[#264d36] text-[#88bba0]">
                                        <th className="p-2 text-left font-normal">Игрок</th>
                                        <th className="p-2 text-right font-normal">Бонус первой недели</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {bonusPlayers.map((pl, idx) => (
                                        <tr
                                            key={pl.id || idx}
                                            className={`border-b border-[#182c20] ${pl.id && pl.id === playerId ? 'bg-[#0e2e1d]' : ''}`}
                                        >
                                            <td className="p-2 text-white">
                                                {pl.username}
                                                {pl.id && pl.id === playerId && (
                                                    <span className="ml-1.5 text-[8px] text-[#00ffaa]">(Вы)</span>
                                                )}
                                            </td>
                                            <td className="p-2 text-right font-bold text-[#00ff88]">
                                                +${bonusAmount.toLocaleString()}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={finishBonusScreen}
                        className="mt-2 w-full retro-btn py-3 text-[12px] sm:text-[14px]"
                        style={{
                            backgroundColor: '#003820',
                            border: '2px solid #00ff88',
                            color: '#00ffaa',
                        }}
                    >
                        ЗАБРАТЬ +${bonusAmount.toLocaleString()} ▶
                    </button>
                </div>
            </div>
        );
    }

    const handleNext = async () => {
        if (viewStep === 'GRID') {
            setViewStep('ANIMATION');
            setAnimationProgress(0);
        } else if (viewStep === 'WINNERS') {
            if (!isLastRace) {
                setCurrentIdx(i => i + 1);
                setViewStep('GRID');
            } else {
                await claimPendingRewards();
                if (finaleStandings) {
                    setShowFinale(true);
                } else {
                    onBack();
                }
            }
        }
    };

    const handleSkip = async () => {
        stopLoop();
        // Если в конце субботы первой недели есть экран «Вознаграждение за первую игровую неделю +10000»,
        // при нажатии «ПРОПУСТИТЬ» во время заездов перекидываем сразу на него, чтобы игрок видел начисление!
        const bonusIdx = results.findIndex(r => r.race_id === 'first-week-bonus');
        if (bonusIdx !== -1 && currentIdx < bonusIdx) {
            setCurrentIdx(bonusIdx);
            setViewStep('WINNERS');
            return;
        }
        await claimPendingRewards();
        if (finaleStandings) {
            setShowFinale(true);
        } else {
            onBack();
        }
    };

    return (
        <div className="p-4 max-w-6xl mx-auto text-white">
            <div className="mb-4 flex flex-wrap justify-between items-end gap-2">
                <div>
                    <h2 className="text-xl retro-title text-[#00ffaa]">🏆 РЕЗУЛЬТАТЫ ДНЯ {currentDay}</h2>
                    <div className="text-[10px] text-[#aaa]">Гонка {currentIdx + 1} из {results.length}: <span className="text-white">{currentRace.race_name}</span></div>
                </div>
                <div className="flex items-center gap-2">
                    <div className="text-[12px] px-3 py-1 bg-[#1a1a2e] border border-[#333]">
                        Погода: {currentRace.weather === 'SUNNY' ? '☀️ ЯСНО' : currentRace.weather === 'RAIN' ? '🌧️ ДОЖДЬ' : '⛈ ШТОРМ'}
                    </div>
                    <button
                        type="button"
                        onClick={handleSkip}
                        className="retro-btn text-[8px] py-1.5 px-3"
                        style={{ backgroundColor: '#1a1a2e', border: '2px solid #888', color: '#ddd' }}
                        title="Пропустить оставшиеся повторы и забрать награды"
                    >
                        ⏭ ПРОПУСТИТЬ
                    </button>
                </div>
            </div>

            <div className="pixel-card p-4 bg-[#0a0a14] border-[#333]">
                {currentRace.results.some((r: any) => r.didNotStart) && (
                    <div
                        className="mb-4 p-3 border-2 space-y-1.5 text-[9px] leading-relaxed"
                        style={{
                            backgroundColor: '#2a0c0c',
                            borderColor: '#ff5555',
                            boxShadow: '0 0 14px rgba(255, 85, 85, 0.25)',
                        }}
                    >
                        {currentRace.results
                            .filter((r: any) => r.didNotStart)
                            .map((r: any) => (
                                <div key={`dns-note-${r.carId}`} className="text-[#ffd2d2]">
                                    <span className="text-[#ff7777] font-bold">
                                        🚫 {r.playerName ? `${r.playerName} (${r.carName})` : r.carName}:{' '}
                                    </span>
                                    <span>{getDnsNoticeText(r)}</span>
                                </div>
                            ))}
                    </div>
                )}

                {viewStep === 'GRID' && (
                    <div>
                        <h3 className="text-sm mb-2 text-center text-[#ffaa00]">СТАРТОВАЯ РЕШЕТКА</h3>
                        {raceWeights && (
                            <div className="text-center mb-3 text-[9px] flex flex-wrap justify-center gap-x-3 gap-y-0.5">
                                <span className="text-[#666]">КОЭФФИЦИЕНТЫ ТРАССЫ:</span>
                                {WEIGHT_STAT_KEYS.map(k => (
                                    <span key={k}>
                                        <span className="text-[#888]">{WEIGHT_STAT_LABELS[k]}</span>{' '}
                                        <span className="font-bold" style={{ color: weightColor(raceWeights[k] || 0) }}>{raceWeights[k] ?? 0}</span>
                                    </span>
                                ))}
                            </div>
                        )}
                        {raceRequirement !== null && (raceRequirement ? (
                            <div className="text-center mb-3 text-[9px] text-[#ffaa00] bg-[#1a1a00] border border-[#ffaa00] px-3 py-1.5">
                                Требование: <span className="text-white font-bold">{raceRequirement}</span>
                            </div>
                        ) : (
                            <div className="text-center mb-3 text-[9px] text-[#00ff88] bg-[#001a00] border border-[#00aa55] px-3 py-1.5">
                                <span className="font-bold">СВОБОДНАЯ ГОНКА</span> — без требований к машине
                            </div>
                        ))}
                        <div className="overflow-x-auto">
                            <table className="w-full text-[10px] text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-[#333] text-[#aaa]">
                                        <th className="p-2">#</th>
                                        <th className="p-2">Игрок / Машина</th>
                                        <th className="p-2 text-center">Мощн.</th>
                                        <th className="p-2 text-center">Кр.мом.</th>
                                        <th className="p-2 text-center">Скор.</th>
                                        <th className="p-2 text-center">Разг.</th>
                                        <th className="p-2 text-center">Упр.</th>
                                        <th className="p-2 text-center">Прох.</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {gridOrder.map((r, i) => (
                                        <tr key={r.carId} className="border-b border-[#222]">
                                            <td className="p-2 text-[#fff]">#{i + 1}</td>
                                            <td className="p-2">
                                                {r.playerName && <span className="text-[#44ff44] font-bold">{r.playerName}</span>}
                                                {r.playerName && <span className="text-[#555] mx-1">—</span>}
                                                <span className="text-[#aaa]">{r.carName}</span>
                                                {(r as any).didNotStart && <span className="text-[#ff6666] ml-1">{getDnsShortBadge(r)}</span>}
                                                {(r as any).rainAffected && !(r as any).didNotStart && <span className="text-[#88bbff] ml-1">⛈ Влияние осадков</span>}
                                            </td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.power || '—'}</td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.torque || '—'}</td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.topSpeed || '—'}</td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.acceleration?.toFixed(2) || '—'}</td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.handling || '—'}</td>
                                            <td className="p-2 text-center text-[#fff]">{(r as any).carStats?.offroad || '—'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <div className="text-center mt-4 text-[8px] text-[#555]">
                                В таблице показана стартовая расстановка. Погода и характеристики машин повлияют на итоговое время.
                            </div>
                        </div>

                        <button onClick={handleNext} className="mt-6 w-full retro-btn py-3 text-[14px] bg-[#004400] border-[#00ff00] text-[#00ff00] hover:bg-[#003300]">
                            СТАРТ ГОНКИ ▶
                        </button>
                    </div>
                )}

                {viewStep === 'ANIMATION' && (
                    <div className="py-6">
                        <h3 className="text-center text-sm mb-6 text-[#ff4444] animate-pulse">ГОНКА ИДЕТ...</h3>
                        
                        {/* Дорога */}
                        <div className="relative bg-[#1a1a1a] border-2 border-[#333] p-3" style={{ borderRadius: '4px' }}>
                            {/* Линия финиша */}
                            <div className="absolute right-[24px] top-0 bottom-0 w-[3px]" style={{
                                background: 'repeating-linear-gradient(to bottom, #fff 0px, #fff 6px, #000 6px, #000 12px)',
                                zIndex: 10
                            }} />
                            <div className="absolute right-[20px] top-[-2px] text-[7px] text-[#ffaa00]" style={{ zIndex: 11 }}>🏁</div>

                            <div className="flex flex-col gap-1">
                                {gridOrder.map((r, i) => {
                                    // Балльные гонки (слалом/дрифт): лучший результат — максимум,
                                    // секундные — минимум. Модификатор = доля от лучшего результата
                                    const ptsRace = currentRace.results.some((res: any) => res.pointsBased);
                                    const bestVal = ptsRace
                                        ? Math.max(...currentRace.results.map(res => res.time))
                                        : Math.min(...currentRace.results.map(res => res.time));
                                    const progressModifier = bestVal > 0 ? (ptsRace ? r.time / bestVal : bestVal / r.time) : 0;
                                    const currentProgress = Math.min(95, animationProgress * progressModifier * 0.95);
                                    const color = CAR_COLORS[i % CAR_COLORS.length];
                                    // «Не едет»: слики + дождь + тяжёлое покрытие — отъезжает и остаётся на месте
                                    const didNotStart = !!(r as any).didNotStart;
                                    const carLeft = didNotStart ? '-10px' : `${currentProgress}%`;

                                    return (
                                        <div key={r.carId} className="relative" style={{ height: '32px' }}>
                                            {/* Полоса дороги */}
                                            <div className="absolute inset-0 border-b border-dashed border-[#333]"
                                                style={{ background: i % 2 === 0 ? '#0d0d0d' : '#141414' }} />
                                            
                                            {/* Имя слева */}
                                            <div className="absolute left-1 top-1/2 -translate-y-1/2 text-[7px] z-[5]" style={{ color: didNotStart ? '#666' : color }}>
                                                {r.playerName ? `${r.playerName} | ${r.carName.length > 12 ? r.carName.substring(0, 12) + '…' : r.carName}` : (r.carName.length > 15 ? r.carName.substring(0, 15) + '…' : r.carName)}
                                            </div>

                                            {/* Грозовая тучка над машинкой, если дождь влияет из-за шин */}
                                            {(r as any).rainAffected && (
                                                <div
                                                    className="absolute top-0 text-[9px] z-[6]"
                                                    style={{ left: `calc(${carLeft} + 3px)`, transition: 'left 75ms linear' }}
                                                >⛈️</div>
                                            )}

                                            {/* Машинка */}
                                            <div
                                                className="absolute top-1/2 text-[16px] z-[5]"
                                                style={{
                                                    left: carLeft,
                                                    transition: 'left 75ms linear',
                                                    filter: didNotStart ? 'grayscale(1)' : `drop-shadow(0 0 4px ${color})`,
                                                    opacity: didNotStart ? 0.6 : 1,
                                                    transform: 'translateY(-50%) scaleX(-1)',
                                                }}
                                            >
                                                🏎️
                                            </div>

                                            {didNotStart && (
                                                <div className="absolute text-[6px] text-[#ff6666] z-[6]" style={{ left: '14px', top: '60%' }}>
                                                    не едет
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Прогресс-бар внизу */}
                        <div className="mt-3 h-1 bg-[#222] relative">
                            <div className="h-full bg-[#ff4444] transition-all duration-75" style={{ width: `${animationProgress}%` }} />
                        </div>
                    </div>
                )}

                {viewStep === 'WINNERS' && (
                    <div className="animate-fade-in">
                        <h3 className="text-sm mb-4 text-center text-[#00ffaa]">РЕЗУЛЬТАТЫ ЗАЕЗДА</h3>
                        <div className="flex flex-col gap-2">
                            {[...currentRace.results].sort((a, b) => a.position - b.position).map((r, idx) => (
                                <div key={r.carId} className={`flex justify-between items-center p-2 border ${idx === 0 ? 'border-[#ffdd00] bg-[#332200]' : idx === 1 ? 'border-[#aaaaaa] bg-[#222222]' : idx === 2 ? 'border-[#cd7f32] bg-[#331a00]' : 'border-[#333] bg-[#111]'}`}>
                                    <div className="flex items-center gap-3">
                                        <span className={`text-[12px] font-bold ${idx === 0 ? 'text-[#ffdd00]' : idx === 1 ? 'text-[#aaaaaa]' : idx === 2 ? 'text-[#cd7f32]' : 'text-[#777]'}`}>
                                            #{r.position}
                                        </span>
                                        <span className="text-[10px] text-white">
                                            {r.playerName && <span className="text-[#44ff44]">{r.playerName} — </span>}
                                            {r.carName}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        {r.earnings > 0 && <div className="text-[10px] text-[#ffaa00]">+${r.earnings.toLocaleString()}</div>}
                                        {r.points > 0 && <div className="text-[8px] text-[#00ffaa]">+{r.points} очк.</div>}
                                        {(r as any).prizes?.length > 0 && (
                                            <div className="text-[7px] text-[#aa44ff] mt-0.5">
                                                {(r as any).prizes.map((p: any, pi: number) => (
                                                    <span key={pi}>{p.icon || '🎁'} {p.name}{pi < (r as any).prizes.length - 1 ? ', ' : ''}</span>
                                                ))}
                                            </div>
                                        )}
                                        {(r as any).didNotStart ? (
                                            <div className="text-[8px] text-[#ff6666]">{getDnsShortBadge(r)}</div>
                                        ) : (r as any).pointsBased ? (
                                            <div className="text-[8px] text-[#aaa]">🎯 {formatScore(r.time)}</div>
                                        ) : (
                                            <div className="text-[8px] text-[#aaa]">⏱ {formatTime(r.time, currentRace.race_name)}</div>
                                        )}
                                        {(currentRace.race_id || '').startsWith('tournament-section-') && (r as any).totalTime > 0 && (
                                            <div className="text-[8px] text-[#aa44ff]">Σ по участкам: {formatTime((r as any).totalTime, currentRace.race_name)}</div>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {(currentRace.race_id || '').startsWith('tournament-section-') && (
                            <div className="text-center mt-2 text-[8px] text-[#888]">
                                Награждение — один раз в субботу, по сумме времени всех трёх участков
                            </div>
                        )}

                        {isLastRace && (
                            <div className="text-center mt-2 text-[8px] text-[#888]">
                                Награды за день начислятся, когда завершите просмотр результатов
                            </div>
                        )}

                        <button onClick={handleNext} className="mt-6 w-full retro-btn py-3 text-[14px]">
                            {isLastRace
                                ? (finaleStandings ? 'К НАГРАЖДЕНИЮ 🏆' : 'ЗАВЕРШИТЬ ДЕНЬ 🏁')
                                : results[currentIdx + 1]?.race_id === 'first-week-bonus'
                                    ? 'ДАЛЕЕ: ВОЗНАГРАЖДЕНИЕ НЕДЕЛИ 🎁'
                                    : 'СЛЕДУЮЩАЯ ГОНКА ▶'}
                        </button>
                    </div>
                )}

            </div>
        </div>
    );
}
