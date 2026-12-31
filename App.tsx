import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { View, Room, RoomPlayer, Car, Part, RaceEntry, RaceResult, TradeOffer, ClaimedAchievement } from './types';
import { supabase } from './services/supabase';
import { LAST_RACE_YEAR } from './constants';
import {
  fetchPlayer, fetchPlayers, fetchPurchaseCounts, fetchRaceEntries,
  buyPart, buyCar, removePart, removePartToStorage, installFromStorage,
  getScheduleDay, fetchRaceDayResults, consumeDiscountsForPlayer, leaveRoom,
  isPastAutoAdvanceDeadline, tryClaimAutoAdvanceLock, fetchLatestCompletedRaceDay, isFinalRaceDay,
} from './services/multiplayer';
import { advanceRoomDay } from './services/dayAdvancer';
import { findActiveSessions, signOut, getUserTrophies, updateAccountPassword, isAdminUser, ActiveRoomSession } from './services/auth';
import { isSoundEnabled, setSoundEnabled, startMusic, pauseMusic, playEffect } from './services/sound';
import { fetchTradeOffers } from './services/trade';
import { checkAndClaimPlayerAchievements, fetchClaimedAchievements } from './services/achievements';
import type { User } from '@supabase/supabase-js';
import Garage, { dayToStage } from './components/Garage';
import Dealer from './components/Dealer';
import Marketplace from './components/Marketplace';
import RaceCenter from './components/RaceCenter';
import Multiplayer from './components/Multiplayer';
import Rules from './components/Rules';
import RaceSchedule from './components/RaceSchedule';
import RaceResults from './components/RaceResults';
import Players from './components/Players';
import LoadingScreen from './components/LoadingScreen';
import CatchupSupportNotice from './components/CatchupSupportNotice';
import AchievementNotice from './components/AchievementNotice';
import Trade from './components/Trade';
import BugReportWidget from './components/BugReportWidget';
import OnboardingTour from './components/OnboardingTour';
import FirstWeekHint, { areFirstWeekHintsEnabled, setFirstWeekHintsEnabled } from './components/FirstWeekHint';
import AnimatedMoney from './components/AnimatedMoney';
import InteractiveTutorial from './components/InteractiveTutorial';
import NewYearTheme from './components/NewYearTheme';
import {
  isNewYearDecorEnabled,
  isNewYearThemeVisible,
  isSantaEventActiveForUser,
  setNewYearDecorEnabled,
} from './services/newYear';
import { computeDailyActionStatus } from './services/dailyStatus';

const App = () => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [room, setRoom] = useState<Room | null>(null);
  const [playerId, setPlayerId] = useState<string>('');
  const [player, setPlayer] = useState<RoomPlayer | null>(null);
  const [activeSessions, setActiveSessions] = useState<ActiveRoomSession[]>([]);
  const [currentView, setCurrentView] = useState<View>('MULTIPLAYER');
  const [purchaseCounts, setPurchaseCounts] = useState<Record<string, number>>({});
  const [todayRaceEntries, setTodayRaceEntries] = useState<RaceEntry[]>([]);
  const [roomPlayersForStatus, setRoomPlayersForStatus] = useState<RoomPlayer[]>([]);
  const [tradeOffers, setTradeOffers] = useState<TradeOffer[]>([]);
  const [claimedAchievements, setClaimedAchievements] = useState<ClaimedAchievement[]>([]);
  const [activeAchievementNotice, setActiveAchievementNotice] = useState<ClaimedAchievement | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [firstWeekHintsOn, setFirstWeekHintsOn] = useState<boolean>(() => areFirstWeekHintsEnabled());
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordRecoveryStatus, setPasswordRecoveryStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingNewPassword, setSavingNewPassword] = useState(false);
  const [latestCompletedRaceDay, setLatestCompletedRaceDay] = useState<number | null>(null);
  const [resultsTargetDay, setResultsTargetDay] = useState<number | null>(null);
  const [seenRaceDay, setSeenRaceDay] = useState<number>(0);
  const initialOfflineReplayRef = useRef<string | null>(null);
  const bootstrappedUidRef = useRef<string | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [nyDecorOn, setNyDecorOn] = useState<boolean>(() => isNewYearDecorEnabled());
  // Минимальное время показа загрузочного экрана, чтобы не мигал
  const [minBootDone, setMinBootDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMinBootDone(true), 2200);
    return () => clearTimeout(t);
  }, []);

  // Фоновая музыка: пауза на экранах стартовой решётки, визуализации гонки и наград
  // + при переключении любого экрана всегда сбрасываем прокрутку наверх (с учётом body zoom: 1.3)
  useEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    if (currentView === 'RACE_RESULTS') pauseMusic();
    else startMusic();
  }, [currentView]);

  // Браузеры блокируют автоплей до первого жеста — стартуем музыку на первый клик
  const currentViewRef = useRef<View>(currentView);
  useEffect(() => { currentViewRef.current = currentView; }, [currentView]);
  useEffect(() => {
    const unlock = () => { if (currentViewRef.current !== 'RACE_RESULTS') startMusic(); };
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
    return () => {
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
    };
  }, []);

  // Звук «десять вечера» при переходе игрового дня
  const prevDayRef = useRef<number | null>(null);
  useEffect(() => {
    if (!room) { prevDayRef.current = null; return; }
    if (prevDayRef.current !== null && room.current_day > prevDayRef.current) playEffect('midnight');
    prevDayRef.current = room.current_day;
  }, [room?.current_day]);

  // Табличка «Поддержка отстающих»: появляется при входе в день этапа (день 10 цикла),
  // когда начисляются спонсорская помощь и благотворительная выплата лидера.
  // Показывается поверх любого экрана; закрывается кнопкой «ПОНЯТНО» (один раз на день)
  const [catchupNotice, setCatchupNotice] = useState<any | null>(null);
  const prevCatchupDayRef = useRef<number | null>(null);
  useEffect(() => {
    if (!room || room.status !== 'PLAYING' || !playerId) { prevCatchupDayRef.current = null; return; }
    const day = room.current_day;
    if (prevCatchupDayRef.current === day) return;
    prevCatchupDayRef.current = day;
    if (!day || getScheduleDay(day).dayNum !== 10) return;
    const seen = localStorage.getItem(`catchup_seen_${playerId}`);
    if (seen === String(day)) return;
    // Строка 'catchup-support' пишется хостом ДО смены дня — к моменту смены дня она уже в БД
    fetchRaceDayResults(room.id, day).then((rows: any[]) => {
      const row = (rows || []).find(r => r.race_id === 'catchup-support');
      if (row?.results?.[0]) setCatchupNotice(row.results[0]);
    });
  }, [room?.current_day, room?.status, room?.id, playerId]);

  const handleToggleSound = () => {
    const next = !isSoundEnabled();
    setSoundEnabled(next);
    setSoundOn(next);
    if (next && currentViewRef.current !== 'RACE_RESULTS') startMusic();
  };

  const handleToggleNewYearDecor = () => {
    setNyDecorOn((prev) => {
      const next = !prev;
      setNewYearDecorEnabled(next);
      return next;
    });
  };

  // Значок кубка чемпиона в аккаунте (виден сбоку всегда, в т.ч. в других комнатах и новых играх)
  const trophies = getUserTrophies(authUser);
  const isAdmin = isAdminUser(authUser, player?.username);
  const showNewYearTheme = isNewYearThemeVisible(authUser);
  const showSantaEvent = isSantaEventActiveForUser(authUser, player?.username);
  const topRightControls = (
    <div
      className="flex items-center gap-1.5"
      style={{ position: 'fixed', top: 6, right: 8, zIndex: 50 }}
    >
      {showNewYearTheme && (
        <button
          type="button"
          onClick={handleToggleNewYearDecor}
          className="retro-btn text-[8px] py-1 px-2"
          style={{
            backgroundColor: nyDecorOn ? '#0c2618' : '#1a1a2e',
            border: `2px solid ${nyDecorOn ? '#00dd88' : '#555'}`,
            color: nyDecorOn ? '#66ffbb' : '#888',
          }}
          title="Новогодняя тема (ёлочки и шарики) вкл/выкл"
        >
          <span>🎄</span>
        </button>
      )}
      {authUser && trophies > 0 && (
        <div
          className="retro-btn text-[8px] py-1 px-2 flex items-center gap-1 select-none"
          style={{
            backgroundColor: '#261a00',
            border: '2px solid #ffdd00',
            color: '#ffdd00',
            boxShadow: '0 0 8px rgba(255, 221, 0, 0.35)',
          }}
          title={`Кубки чемпиона: ${trophies}`}
        >
          <span>🏆</span>
          <span className="font-bold">{trophies}</span>
        </div>
      )}
      <button
        onClick={handleToggleSound}
        className="retro-btn text-[8px] py-1 px-2"
        style={{ backgroundColor: '#1a1a2e', border: '2px solid #ffaa00', color: soundOn ? '#00ff00' : '#888' }}
        title="Звук вкл/выкл">
        <span>{soundOn ? '🔊' : '🔇'}</span>
        <span className="hidden sm:inline">{soundOn ? ' ЗВУК ВКЛ' : ' ЗВУК ВЫКЛ'}</span>
      </button>
    </div>
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setAuthUser(session?.user ?? null);
      setAuthLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((ev, session) => {
      setAuthUser(session?.user ?? null);
      if (ev === 'PASSWORD_RECOVERY') {
        setShowPasswordRecovery(true);
        setPasswordRecoveryStatus(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleAuthSuccess = useCallback((user: User) => { setAuthUser(user); }, []);

  const refreshActiveSessions = useCallback(async (uid?: string) => {
    const id = uid || authUser?.id;
    if (!id) { setActiveSessions([]); return []; }
    const list = await findActiveSessions(id);
    setActiveSessions(list);
    return list;
  }, [authUser?.id]);

  const openSessionRoom = useCallback(async (session: Pick<ActiveRoomSession, 'playerId' | 'roomId'>) => {
    const [{ data: p }, { data: r }] = await Promise.all([
      supabase.from('room_players').select('*').eq('id', session.playerId).single(),
      supabase.from('rooms').select('*').eq('id', session.roomId).single(),
    ]);
    if (p && r) {
      setPlayerId(session.playerId);
      setPlayer(p as any);
      setRoom(r as Room);
      setCurrentView('MULTIPLAYER');
      if (authUser?.id) {
        try { localStorage.setItem(`last_active_room_${authUser.id}`, session.roomId); } catch {}
      }
    }
  }, [authUser?.id]);

  useEffect(() => {
    if (authLoading) return;
    const uid = authUser?.id || null;
    if (!uid) {
      bootstrappedUidRef.current = null;
      setRoom(null); setPlayer(null); setPlayerId(''); setActiveSessions([]);
      setIsLoadingSession(false);
      return;
    }
    // ВАЖНО: при сворачивании/разворачивании браузера или смене приложения на телефоне
    // Supabase стреляет onAuthStateChange (SIGNED_IN / TOKEN_REFRESHED) с новым объектом user,
    // но тем же uid. Не перезапускаем openSessionRoom, чтобы не выбрасывать игрока с текущего экрана в меню!
    if (bootstrappedUidRef.current === uid) {
      return;
    }
    bootstrappedUidRef.current = uid;
    findActiveSessions(uid).then(async (sessions) => {
      setActiveSessions(sessions);
      if (sessions.length === 1) {
        await openSessionRoom(sessions[0]);
      } else if (sessions.length > 1) {
        let lastId: string | null = null;
        try { lastId = localStorage.getItem(`last_active_room_${uid}`); } catch {}
        const preferred = lastId ? sessions.find(s => s.roomId === lastId) : null;
        if (preferred) {
          await openSessionRoom(preferred);
        }
      }
      setIsLoadingSession(false);
    });
  }, [authUser?.id, authLoading, openSessionRoom]);

  const refreshPlayer = useCallback(async () => { if (!playerId) return; const p = await fetchPlayer(playerId); if (p) setPlayer(p); }, [playerId]);
  const refreshRoom = useCallback(async () => { if (!room) return; const { data } = await supabase.from('rooms').select('*').eq('id', room.id).single(); if (data) setRoom(data as Room); }, [room?.id]);

  // При возврате во вкладку/приложение тихо подтягиваем свежие данные комнаты и игрока, НЕ меняя текущий экран
  useEffect(() => {
    const onVis = () => {
      if (!document.hidden) {
        refreshRoom();
        refreshPlayer();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refreshRoom, refreshPlayer]);
  const refreshTradeOffers = useCallback(async () => {
    if (!room) { setTradeOffers([]); return; }
    const list = await fetchTradeOffers(room.id);
    setTradeOffers(list);
  }, [room?.id]);
  const refreshAchievements = useCallback(async () => {
    if (!room) { setClaimedAchievements([]); return; }
    const list = await fetchClaimedAchievements(room.id);
    setClaimedAchievements(list);
  }, [room?.id]);

  useEffect(() => { if (!playerId) return; refreshPlayer(); const ch = supabase.channel(`player:${playerId}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'room_players', filter: `id=eq.${playerId}` }, () => refreshPlayer()).subscribe(); return () => { supabase.removeChannel(ch); }; }, [playerId]);
  useEffect(() => { if (!room) return; const ch = supabase.channel(`room:${room.id}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: `id=eq.${room.id}` }, () => refreshRoom()).subscribe(); return () => { supabase.removeChannel(ch); }; }, [room?.id]);
  useEffect(() => { if (!room) return; fetchPurchaseCounts(room.id).then(setPurchaseCounts); const ch = supabase.channel(`purchases:${room.id}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'purchase_log', filter: `room_id=eq.${room.id}` }, () => fetchPurchaseCounts(room.id).then(setPurchaseCounts)).subscribe(); return () => { supabase.removeChannel(ch); }; }, [room?.id]);

  // Живая синхронизация заявок на гонки и списка игроков для счётчика «Что осталось сделать сегодня»
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') {
      setTodayRaceEntries([]);
      setRoomPlayersForStatus([]);
      return;
    }
    const loadStatusDeps = () => {
      if (room.phase === 'RACE_SETUP') {
        fetchRaceEntries(room.id, room.current_day).then(setTodayRaceEntries);
      } else {
        setTodayRaceEntries([]);
      }
      if (room.phase === 'DEALER') {
        fetchPlayers(room.id).then(setRoomPlayersForStatus);
      }
    };
    loadStatusDeps();
    const ch = supabase
      .channel(`daily-status:${room.id}:${room.current_day}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_entries', filter: `room_id=eq.${room.id}` }, loadStatusDeps)
      .subscribe();
    const poll = setInterval(loadStatusDeps, 4000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(ch);
    };
  }, [room?.id, room?.status, room?.phase, room?.current_day, currentView]);
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') { setTradeOffers([]); setClaimedAchievements([]); return; }
    refreshTradeOffers();
    refreshAchievements();
    const ch = supabase
      .channel(`trades:${room.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'race_day_results', filter: `room_id=eq.${room.id}` }, () => {
        refreshTradeOffers();
        refreshAchievements();
      })
      .subscribe();
    const poll = setInterval(() => {
      refreshTradeOffers();
      refreshAchievements();
    }, 5000);
    return () => { clearInterval(poll); supabase.removeChannel(ch); };
  }, [room?.id, room?.status, refreshTradeOffers, refreshAchievements]);

  // Автопроверка достижений 1–5 и 7–11 при любом изменении гаража или склада игрока
  useEffect(() => {
    if (!room || room.status !== 'PLAYING' || !player) return;
    let cancelled = false;
    checkAndClaimPlayerAchievements(room.id, player, claimedAchievements).then(newly => {
      if (cancelled || newly.length === 0) return;
      refreshAchievements();
      refreshPlayer();
    });
    return () => { cancelled = true; };
  }, [room?.id, room?.status, player?.garage, player?.storage, claimedAchievements, refreshAchievements, refreshPlayer]);

  // Автопоказ 8-шагового обучения для новых игроков при первом входе в игру
  useEffect(() => {
    if (!authUser || !room || room.status !== 'PLAYING') return;
    const key = `onboarding_done_${authUser.id}`;
    try {
      if (!localStorage.getItem(key)) setShowOnboarding(true);
    } catch { /* private mode */ }
  }, [authUser?.id, room?.status]);

  const closeOnboarding = useCallback(() => {
    setShowOnboarding(false);
    if (authUser?.id) {
      try { localStorage.setItem(`onboarding_done_${authUser.id}`, '1'); } catch { /* private mode */ }
    }
  }, [authUser?.id]);

  const handleToggleFirstWeekHints = useCallback((next?: boolean) => {
    setFirstWeekHintsOn((prev) => {
      const value = typeof next === 'boolean' ? next : !prev;
      setFirstWeekHintsEnabled(value);
      return value;
    });
  }, []);

  // Показ всплывающих уведомлений о полученных достижениях всем игрокам (в т.ч. оффлайн-игрокам при заходе)
  useEffect(() => {
    if (!playerId || !room || room.status !== 'PLAYING') {
      setActiveAchievementNotice(null);
      return;
    }
    const key = `achievements_seen_${room.id}_${playerId}`;
    let seen: string[] = [];
    try {
      const raw = localStorage.getItem(key);
      seen = raw ? JSON.parse(raw) : [];
    } catch { seen = []; }
    const nextUnseen = claimedAchievements.find(a => !seen.includes(a.achievementId)) || null;
    setActiveAchievementNotice(nextUnseen);
  }, [claimedAchievements, playerId, room?.id, room?.status]);

  const getStoredSeenRaceDay = useCallback((rid: string, pid: string): number => {
    try {
      const v1 = Number(localStorage.getItem(`last_seen_race_day_${rid}_${pid}`)) || 0;
      const v2 = Number(localStorage.getItem(`results_seen_${pid}`)) || 0;
      return Math.max(v1, v2);
    } catch {
      return 0;
    }
  }, []);

  const markRaceDaySeen = useCallback((rid: string, pid: string, day: number) => {
    const next = Math.max(getStoredSeenRaceDay(rid, pid), day);
    try {
      localStorage.setItem(`last_seen_race_day_${rid}_${pid}`, String(next));
      localStorage.setItem(`results_seen_${pid}`, String(next));
    } catch { /* private mode */ }
    setSeenRaceDay(next);
  }, [getStoredSeenRaceDay]);

  const checkAndRunAutoAdvance = useCallback(async (rid: string): Promise<boolean> => {
    const { data: fresh } = await supabase.from('rooms').select('*').eq('id', rid).single();
    if (!fresh || fresh.status !== 'PLAYING') return false;
    if (fresh.phase === 'RESULTS' && isFinalRaceDay(fresh.current_day, fresh.current_year)) return false;
    if (!isPastAutoAdvanceDeadline(fresh.day_started_at, new Date())) return false;

    const locked = await tryClaimAutoAdvanceLock(fresh.id, fresh.current_day, fresh.phase, fresh.day_started_at);
    if (!locked) return false;

    const ok = await advanceRoomDay(fresh as Room);
    if (ok) {
      await Promise.all([refreshRoom(), refreshPlayer()]);
    }
    return ok;
  }, [refreshRoom, refreshPlayer]);

  // При заходе в игру (оффлайн -> онлайн): сначала догоняем пропущенный дедлайн 22:00 (если все были оффлайн),
  // затем проверяем, есть ли непросмотренные результаты прошедшего гоночного дня — и сразу запускаем визуализацию!
  useEffect(() => {
    if (!room || room.status !== 'PLAYING' || !playerId) {
      setLatestCompletedRaceDay(null);
      setResultsTargetDay(null);
      initialOfflineReplayRef.current = null;
      return;
    }
    const key = `${room.id}:${playerId}`;
    const storedSeen = getStoredSeenRaceDay(room.id, playerId);
    setSeenRaceDay(storedSeen);

    if (initialOfflineReplayRef.current === key) return;
    initialOfflineReplayRef.current = key;

    let cancelled = false;
    (async () => {
      await checkAndRunAutoAdvance(room.id);
      const latestDay = await fetchLatestCompletedRaceDay(room.id);
      if (cancelled) return;
      setLatestCompletedRaceDay(latestDay);
      if (latestDay !== null && latestDay > storedSeen) {
        // Сразу помечаем день просмотренным, чтобы повтор показался ровно 1 раз
        // (даже если игрок обновит страницу или выйдет в меню до конца анимации).
        markRaceDaySeen(room.id, playerId, latestDay);
        setResultsTargetDay(latestDay);
        setCurrentView('RACE_RESULTS');
      }
    })();
    return () => { cancelled = true; };
  }, [room?.id, room?.status, playerId, getStoredSeenRaceDay, markRaceDaySeen, checkAndRunAutoAdvance]);

  // Глобальный таймер 22:00 (работает на любом экране и у любого онлайн-игрока с атомарным замком в БД)
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') return;
    const timer = setInterval(() => {
      checkAndRunAutoAdvance(room.id);
    }, 15000);
    return () => clearInterval(timer);
  }, [room?.id, room?.status, checkAndRunAutoAdvance]);

  // Обновляем последний завершённый гоночный день, когда комната переходит в RESULTS или меняет день
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') return;
    fetchLatestCompletedRaceDay(room.id).then(day => {
      if (day !== null) setLatestCompletedRaceDay(day);
    });
  }, [room?.id, room?.status, room?.phase, room?.current_day]);

  const openRaceResults = useCallback((day?: number) => {
    if (!room) return;
    const target = day ?? (
      latestCompletedRaceDay !== null && latestCompletedRaceDay > seenRaceDay
        ? latestCompletedRaceDay
        : (room.phase === 'RESULTS' ? room.current_day : (latestCompletedRaceDay ?? room.current_day))
    );
    setResultsTargetDay(target);
    setCurrentView('RACE_RESULTS');
  }, [room, latestCompletedRaceDay, seenRaceDay]);

  const handleRoomJoined = (r: Room, pid: string) => {
    setRoom(r);
    setPlayerId(pid);
    if (authUser?.id) {
      try { localStorage.setItem(`last_active_room_${authUser.id}`, r.id); } catch {}
      refreshActiveSessions(authUser.id);
    }
  };
  const handleRoomLeft = () => {
    if (authUser?.id) {
      try { localStorage.removeItem(`last_active_room_${authUser.id}`); } catch {}
      refreshActiveSessions(authUser.id);
    }
    setRoom(null); setPlayer(null); setPlayerId(''); setCurrentView('MULTIPLAYER');
  };
  // Переключение между комнатами без выхода из текущей игры (прогресс сохраняется!)
  const handleSwitchRoom = () => {
    if (authUser?.id) {
      try { localStorage.removeItem(`last_active_room_${authUser.id}`); } catch {}
      refreshActiveSessions(authUser.id);
    }
    setRoom(null); setPlayer(null); setPlayerId(''); setCurrentView('MULTIPLAYER');
  };
  // Выход после финального награждения: удаляем запись игрока из завершённой комнаты
  // и возвращаем его в аккаунт вне комнаты (LOBBY_SELECT)
  const handleExitFinishedGame = async () => {
    if (room && playerId) {
      await leaveRoom(room.id, playerId);
    }
    handleRoomLeft();
  };
  const handleLogout = async () => { await signOut(); handleRoomLeft(); setAuthUser(null); };
  const claimMyPendingRewards = useCallback(async () => {
    if (!playerId) return;
    const { data: p } = await supabase
      .from('room_players')
      .select('money, points, storage, pending_rewards')
      .eq('id', playerId)
      .single();
    const pend: any = p?.pending_rewards;
    if (!p || !pend) return;
    const updates: any = {
      money: (p.money || 0) + (pend.money || 0),
      points: (p.points || 0) + (pend.points || 0),
      pending_rewards: null,
    };
    if (pend.prizes?.length) {
      updates.storage = [...(p.storage || []), ...pend.prizes];
    }
    await supabase.from('room_players').update(updates).eq('id', playerId);
    await refreshPlayer();
  }, [playerId, refreshPlayer]);

  const navigate = (view: View) => {
    if (view !== 'RACE_RESULTS') playEffect('menu');
    // Если игрок уходит с экрана результатов гонок через верхнюю кнопку «← НАЗАД В МЕНЮ»
    // или сразу заходит в Автосалон, гарантированно зачисляем отложенные награды (вкл. +10000 за первую неделю)
    if ((currentView === 'RACE_RESULTS' || view === 'DEALER') && player?.pending_rewards) {
      if (room && playerId && player.pending_rewards.day) {
        markRaceDaySeen(room.id, playerId, player.pending_rewards.day);
      }
      claimMyPendingRewards();
    }
    setCurrentView(view);
  };

  // Списание скидок после покупки: применили N скидок — все N уходят со склада.
  // Читаем свежие данные игрока из БД: снапшот в интерфейсе может отстать,
  // и тогда часть применённых скидок осталась бы на складе
  const handleUseDiscount = async (dealerId: string, count: number = 1) => {
    if (!playerId) return;
    await consumeDiscountsForPlayer(playerId, dealerId, count);
    await refreshPlayer();
  };

  const handleMoneyChange = async (delta: number) => {
    if (!player) return;
    await supabase.from('room_players').update({ money: player.money + delta }).eq('id', playerId);
    await refreshPlayer();
  };

  const handleBuyCar = async (car: Car): Promise<boolean> => {
    if (!player || !room) return false;
    const result = await buyCar(player, car, room.id, room.current_day);
    if (result.error) { playEffect('buy-fail'); alert(result.error); return false; }
    playEffect('buy-car');
    await Promise.all([
      refreshPlayer(),
      fetchPurchaseCounts(room.id).then(setPurchaseCounts),
    ]);
    return true;
  };
  const handleBuyPart = async (carId: string, part: Part): Promise<boolean> => {
    if (!player) return false;
    const result = await buyPart(player, carId, part);
    if (result.error) { playEffect('buy-fail'); alert(result.error); return false; }
    playEffect('buy-part');
    await refreshPlayer();
    return true;
  };
  const handleRemovePart = async (carId: string, partIndex: number) => { if (!player) return; await removePart(player, carId, partIndex); await refreshPlayer(); };
  const handleRemovePartToStorage = async (carId: string, partIndex: number) => { if (!player) return; await removePartToStorage(player, carId, partIndex); await refreshPlayer(); };
  const handleInstallFromStorage = async (carId: string, storageIndex: number) => { if (!player) return; await installFromStorage(player, carId, storageIndex); await refreshPlayer(); };
  const handleRaceComplete = async (results: RaceResult[]) => { const t = results.filter(r => !r.carId.startsWith('bot')).reduce((s, r) => s + r.earnings, 0); if (player && t > 0) { await supabase.from('room_players').update({ money: player.money + t }).eq('id', playerId); await refreshPlayer(); } };
  const handleJamshutRemove = async (carId: string, partIndex: number) => {
    if (!player) return;
    const garage = [...player.garage]; const ci = garage.findIndex(c => c.id === carId); if (ci === -1) return;
    const srcCar = garage[ci];
    const part = srcCar.installedParts?.[partIndex];
    if (!part) return;
    // Интеркулер нельзя снять, пока на машине стоят турбина/компрессор —
    // они должны охлаждаться (страховка на случай обхода проверки интерфейса)
    if (part.slot === 'intercooler' && srcCar.installedParts.some((p: any) => p.slot === 'turbo' || p.slot === 'compressor')) {
      alert('Турбина и Компрессор должны охлаждаться интеркулером');
      return;
    }
    const car = { ...srcCar }; car.installedParts = srcCar.installedParts.filter((_: any, i: number) => i !== partIndex); garage[ci] = car;
    const sv = { ...player.shop_visits, [carId]: 'Jam Shoot' };
    await supabase.from('room_players').update({ garage, shop_visits: sv }).eq('id', playerId); await refreshPlayer();
  };
  const handleSellCar = async (carId: string, price: number) => { if (!player) return; const ng = player.garage.filter((c: Car) => c.id !== carId); await supabase.from('room_players').update({ garage: ng, money: player.money + price }).eq('id', playerId); await refreshPlayer(); };

  const gameYear = room?.current_year || 1960;
  const gameStage = dayToStage(room?.current_day || 0);
  const cars = player?.garage || [];
  const storage = player?.storage || [];
  const money = player?.money || 0;
  const shopVisits = player?.shop_visits || {};
  const incomingTradeCount = tradeOffers.filter(
    o => o.sellerId !== playerId && !o.declinedBy.includes(playerId),
  ).length;
  const unseenRaceDay =
    room && room.status === 'PLAYING' && latestCompletedRaceDay !== null && latestCompletedRaceDay > seenRaceDay
      ? latestCompletedRaceDay
      : null;
  const recentReplayDay =
    room && room.status === 'PLAYING' && latestCompletedRaceDay !== null && latestCompletedRaceDay >= (room.current_day || 1) - 1
      ? latestCompletedRaceDay
      : null;
  const hasRaceResultsReady = !!(room && room.status === 'PLAYING' && (room.phase === 'RESULTS' || unseenRaceDay !== null));
  const dailyStatus = useMemo(() => {
    if (!room || room.status !== 'PLAYING' || !player) return null;
    return computeDailyActionStatus({
      room,
      player,
      allPlayers: roomPlayersForStatus,
      raceEntries: todayRaceEntries,
      purchaseCounts,
    });
  }, [room, player, roomPlayersForStatus, todayRaceEntries, purchaseCounts]);

  if (authLoading || isLoadingSession || !minBootDone) {
    return <LoadingScreen ready={!authLoading && !isLoadingSession} />;
  }

  return (
    <div className="min-h-screen bg-[#0a0a1a] text-[#e0e0e0] flex flex-col">
      {showNewYearTheme && nyDecorOn && currentView !== 'RACE_RESULTS' && <NewYearTheme />}
      {topRightControls}
      {catchupNotice && room && currentView !== 'RACE_RESULTS' && (
        <CatchupSupportNotice
          data={catchupNotice}
          onClose={() => {
            localStorage.setItem(`catchup_seen_${playerId}`, String(room.current_day));
            setCatchupNotice(null);
          }}
        />
      )}
      {activeAchievementNotice && room && !catchupNotice && currentView !== 'RACE_RESULTS' && (
        <AchievementNotice
          achievement={activeAchievementNotice}
          isCurrentPlayer={activeAchievementNotice.winnerId === playerId}
          onClose={() => {
            const key = `achievements_seen_${room.id}_${playerId}`;
            let seen: string[] = [];
            try {
              const raw = localStorage.getItem(key);
              seen = raw ? JSON.parse(raw) : [];
            } catch { seen = []; }
            if (!seen.includes(activeAchievementNotice.achievementId)) {
              seen.push(activeAchievementNotice.achievementId);
              try { localStorage.setItem(key, JSON.stringify(seen)); } catch { /* private mode */ }
            }
            const nextUnseen = claimedAchievements.find(a => !seen.includes(a.achievementId)) || null;
            setActiveAchievementNotice(nextUnseen);
          }}
        />
      )}
      {room && room.status === 'PLAYING' && currentView !== 'MULTIPLAYER' && currentView !== 'TUTORIAL' && (
        <div className="bg-[#0d0d20] p-2 pr-14 sm:pr-40 text-[8px] flex flex-wrap justify-between items-center gap-2 border-b-2 border-[#222]" style={{ boxShadow: '0 2px 0 #000' }}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[#00aaff]">ЭПОХА: {gameYear >= LAST_RACE_YEAR ? 'ПОСЛЕДНИЙ ЗАЕЗД' : gameYear}</span>
            <AnimatedMoney value={money} className="text-[#00ff00]" />
            <span className="text-[#ffaa00]">🏆 {player?.points || 0} очков</span>
            <span className="text-[#888]">🚗 {cars.filter(c => !c.lockedForTournament).length} авто</span>
            <span className="text-[#888]">📦 {storage.length} на складе</span>
            {dailyStatus && (
              <span
                className="px-1.5 py-0.5 border font-bold"
                style={{
                  backgroundColor: dailyStatus.allDone ? '#0a2417' : '#241b06',
                  borderColor: dailyStatus.allDone ? '#00cc66' : '#ffbb33',
                  color: dailyStatus.allDone ? '#00ff88' : '#ffdd55',
                }}
                title={dailyStatus.lines.join('\n')}
              >
                {dailyStatus.shortBadge}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {hasRaceResultsReady && currentView !== 'RACE_RESULTS' ? (
              <button
                onClick={() => openRaceResults()}
                className="retro-btn text-[8px] py-1.5 px-2.5 sm:px-3 animate-pulse"
                style={{
                  backgroundColor: '#002c1e',
                  border: '2px solid #00ffaa',
                  color: '#00ffaa',
                  boxShadow: '0 0 10px rgba(0, 255, 170, 0.7)',
                }}
              >
                🏁 РЕЗУЛЬТАТЫ ГОНОК
              </button>
            ) : recentReplayDay !== null && currentView !== 'RACE_RESULTS' ? (
              <button
                onClick={() => openRaceResults(recentReplayDay)}
                className="retro-btn text-[8px] py-1.5 px-2.5 sm:px-3"
                style={{
                  backgroundColor: '#102430',
                  border: '2px solid #33bbdd',
                  color: '#88eeff',
                }}
                title="Посмотреть повтор прошедшей гонки"
              >
                🎬 ПОВТОР ГОНКИ
              </button>
            ) : null}
            {incomingTradeCount > 0 && currentView !== 'TRADE' && (
              <button
                onClick={() => navigate('TRADE')}
                className="retro-btn text-[8px] py-1.5 px-2.5 sm:px-3 animate-pulse"
                style={{
                  backgroundColor: '#2c2200',
                  border: '2px solid #ffdd00',
                  color: '#ffdd00',
                  boxShadow: '0 0 10px rgba(255, 221, 0, 0.7)',
                }}
              >
                🤝 ТОРГОВЛЯ ({incomingTradeCount}) 🔥
              </button>
            )}
            <button onClick={() => navigate('MULTIPLAYER')} className="retro-btn text-[#fff] text-[8px] sm:text-[9px] py-1.5 px-3 sm:px-4" style={{ backgroundColor: '#1a1a2e', border: '2px solid #ffaa00', color: '#ffaa00' }}>← НАЗАД В МЕНЮ</button>
          </div>
        </div>
      )}
      <main className="flex-grow relative overflow-x-hidden pb-16">
        {room && room.status === 'PLAYING' && firstWeekHintsOn && currentView !== 'RACE_RESULTS' && currentView !== 'TUTORIAL' && (
          <FirstWeekHint
            room={room}
            currentView={currentView}
            onDisable={() => handleToggleFirstWeekHints(false)}
          />
        )}
        {currentView === 'TUTORIAL' && isAdmin && (
          <InteractiveTutorial onBack={() => navigate('MULTIPLAYER')} />
        )}
        {currentView === 'MULTIPLAYER' && (<Multiplayer room={room} player={player} playerId={playerId} authUser={authUser} activeSessions={activeSessions} incomingTradeCount={incomingTradeCount} unseenRaceDay={unseenRaceDay} recentReplayDay={recentReplayDay} dailyStatus={dailyStatus} showNewYearBanner={showNewYearTheme && nyDecorOn} onOpenRaceResults={openRaceResults} onSelectSession={openSessionRoom} onSwitchRoom={handleSwitchRoom} onRoomJoined={handleRoomJoined} onRoomLeft={handleRoomLeft} onLogout={handleLogout} onAuthSuccess={handleAuthSuccess} onNavigate={navigate} onBack={() => {}} />)}
        {currentView === 'TRADE' && room && player && (
          <Trade
            roomId={room.id}
            playerId={playerId}
            username={player.username}
            money={money}
            cars={cars}
            storage={storage}
            offers={tradeOffers}
            onRefreshOffers={refreshTradeOffers}
            onRefreshPlayer={refreshPlayer}
            onBack={() => navigate('MULTIPLAYER')}
          />
        )}
        {currentView === 'GARAGE' && (
          <Garage
            cars={cars}
            storage={storage}
            gameStage={gameStage}
            currentDay={room?.current_day || 0}
            onBack={() => navigate('MULTIPLAYER')}
            onRemovePart={handleRemovePart}
            onRemovePartToStorage={handleRemovePartToStorage}
            onInstallFromStorage={handleInstallFromStorage}
            onSellCar={handleSellCar}
            santaConfig={
              showSantaEvent && room && player
                ? {
                    roomId: room.id,
                    playerId,
                    username: player.username,
                    isAdmin,
                    onBonusClaimed: async (_amt, testMode) => {
                      if (!testMode) await refreshPlayer();
                    },
                  }
                : undefined
            }
          />
        )}
        {currentView === 'DEALER' && (<Dealer money={money} gameYear={gameYear} purchaseCounts={purchaseCounts} ownedCars={cars} onBuyCar={handleBuyCar} onBack={() => navigate('MULTIPLAYER')} roomId={room?.id || ''} playerId={playerId} shopVisits={shopVisits} playerStorage={storage} onUseDiscount={handleUseDiscount} />)}
        {currentView === 'SHOP' && (<Marketplace money={money} gameYear={gameYear} cars={cars} shopVisits={shopVisits} onBuyPart={handleBuyPart} onRemovePart={handleJamshutRemove} onBack={() => navigate('MULTIPLAYER')} />)}
        {currentView === 'WORKLIST' && (<RaceCenter phase={room?.phase === 'RACE_SETUP' ? 'RACE_DAY' : 'PREPARATION'} epochRevealed={room?.current_day !== undefined && room.current_day > 3} cars={cars} gameYear={gameYear} roomId={room?.id} playerId={playerId} currentDay={room?.current_day} raceWeather={room?.race_weather} tournamentState={room?.tournament_state} onBack={() => navigate('MULTIPLAYER')} onRaceComplete={handleRaceComplete} playerMoney={money} onMoneyChange={handleMoneyChange} />)}
        {currentView === 'RULES' && <Rules onBack={() => navigate('MULTIPLAYER')} claimedAchievements={claimedAchievements} onStartOnboarding={() => setShowOnboarding(true)} onStartInteractiveTutorial={isAdmin ? () => navigate('TUTORIAL') : undefined} hintsEnabled={firstWeekHintsOn} onToggleHints={() => handleToggleFirstWeekHints()} />}
        {currentView === 'SCHEDULE' && (<RaceSchedule gameYear={gameYear} onBack={() => navigate('MULTIPLAYER')} />)}
        {currentView === 'PLAYERS' && room && (<Players roomId={room.id} onBack={() => navigate('MULTIPLAYER')} />)}
        {currentView === 'RACE_RESULTS' && room && (() => {
          const targetDay = resultsTargetDay ?? room.current_day;
          const targetYear =
            targetDay < room.current_day && getScheduleDay(room.current_day).dayNum === 10 && room.current_year > 1960
              ? room.current_year - 2
              : room.current_year;
          return (
            <RaceResults
              roomId={room.id}
              currentDay={targetDay}
              gameYear={targetYear}
              playerId={playerId}
              authUser={authUser}
              onTrophyAwarded={setAuthUser}
              onExitFinishedGame={handleExitFinishedGame}
              onBack={() => {
                if (playerId) markRaceDaySeen(room.id, playerId, targetDay);
                refreshPlayer();
                navigate('MULTIPLAYER');
              }}
            />
          );
        })()}
      </main>
      {showOnboarding && currentView !== 'RACE_RESULTS' && currentView !== 'TUTORIAL' && !catchupNotice && !activeAchievementNotice && (
        <OnboardingTour onClose={closeOnboarding} />
      )}
      {showPasswordRecovery && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center p-4" style={{ zIndex: 140 }}>
          <form
            className="pixel-card p-5 w-full max-w-sm space-y-3 text-[8px]"
            style={{ backgroundColor: '#0e0e24', borderColor: '#ffaa00', borderWidth: '2px' }}
            onSubmit={async (e) => {
              e.preventDefault();
              setPasswordRecoveryStatus(null);
              if (newPasswordInput.length < 6) {
                setPasswordRecoveryStatus({ type: 'err', text: 'Пароль должен быть минимум 6 символов.' });
                return;
              }
              setSavingNewPassword(true);
              try {
                const res = await updateAccountPassword(newPasswordInput);
                if (res.error) {
                  setPasswordRecoveryStatus({ type: 'err', text: res.error });
                } else {
                  setNewPasswordInput('');
                  setPasswordRecoveryStatus({ type: 'ok', text: 'Новый пароль сохранён! Можно продолжать игру.' });
                  setTimeout(() => setShowPasswordRecovery(false), 1200);
                }
              } finally {
                setSavingNewPassword(false);
              }
            }}
          >
            <h3 className="text-[10px] text-[#ffdd00]">🔑 ЗАДАЙТЕ НОВЫЙ ПАРОЛЬ</h3>
            <div className="relative flex items-center">
              <input
                type={showNewPassword ? 'text' : 'password'}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                placeholder="Новый пароль (от 6 символов)"
                className="w-full bg-[#090918] border border-[#444] p-2 pr-10 text-[#fff]"
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute right-2 text-[12px] text-[#aaa] hover:text-[#fff]"
                title={showNewPassword ? 'Скрыть пароль' : 'Показать пароль'}
              >
                {showNewPassword ? '🙈' : '👁'}
              </button>
            </div>
            {passwordRecoveryStatus && (
              <div
                className="p-2 border"
                style={{
                  borderColor: passwordRecoveryStatus.type === 'ok' ? '#00ff88' : '#ff4444',
                  color: passwordRecoveryStatus.type === 'ok' ? '#00ff88' : '#ff6666',
                  backgroundColor: passwordRecoveryStatus.type === 'ok' ? '#0a2216' : '#260d0d',
                }}
              >
                {passwordRecoveryStatus.text}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasswordRecovery(false)}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #555', color: '#aaa' }}
              >
                ЗАКРЫТЬ
              </button>
              <button
                type="submit"
                disabled={savingNewPassword}
                className="retro-btn text-[8px] py-1.5 px-3"
                style={{ backgroundColor: '#003818', border: '2px solid #00ff88', color: '#00ff88' }}
              >
                {savingNewPassword ? 'СОХРАНЕНИЕ...' : 'СОХРАНИТЬ'}
              </button>
            </div>
          </form>
        </div>
      )}
      <BugReportWidget authUser={authUser} playerName={player?.username} room={room} currentView={currentView} />
    </div>
  );
};

export default App;
