import React, { useState, useEffect, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { Room, RoomPlayer, View } from '../types';
import {
  createRoom, joinRoom, fetchPlayers, startGame,
  getScheduleDay, leaveRoom as apiLeaveRoom,
  isFinalRaceDay, getNextMoscow22Ms,
} from '../services/multiplayer';
import { advanceRoomDay } from '../services/dayAdvancer';
import { LAST_RACE_YEAR } from '../constants';
import { signIn, signUp, resetPassword, getUserName, getUserTrophies, getRemainingRoomCreations, consumeRoomCreationSlot, refundRoomCreationSlot, isAdminUser, ActiveRoomSession } from '../services/auth';
import type { User } from '@supabase/supabase-js';
import Chat from './Chat';
import DailyActionStatus from './DailyActionStatus';
import { NewYearMenuHeader } from './NewYearTheme';
import { DailyStatusSummary } from '../services/dailyStatus';

interface MultiplayerProps {
  room: Room | null;
  player: RoomPlayer | null;
  playerId: string;
  authUser: User | null;
  activeSessions?: ActiveRoomSession[];
  incomingTradeCount?: number;
  unseenRaceDay?: number | null;
  recentReplayDay?: number | null;
  dailyStatus?: DailyStatusSummary | null;
  showNewYearBanner?: boolean;
  onOpenRaceResults?: (day?: number) => void;
  onSelectSession?: (session: ActiveRoomSession) => void;
  onSwitchRoom?: () => void;
  onRoomJoined: (room: Room, playerId: string) => void;
  onRoomLeft: () => void;
  onLogout: () => void;
  onAuthSuccess: (user: User) => void;
  onNavigate: (view: View) => void;
  onBack: () => void;
}

type Step = 'AUTH' | 'LOBBY_SELECT' | 'ROOM' | 'GAME';

const Multiplayer: React.FC<MultiplayerProps> = ({
  room, player, playerId, authUser, activeSessions = [], incomingTradeCount = 0,
  unseenRaceDay = null, recentReplayDay = null, dailyStatus = null, showNewYearBanner = false, onOpenRaceResults, onSelectSession, onSwitchRoom,
  onRoomJoined, onRoomLeft, onLogout, onAuthSuccess, onNavigate, onBack,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [isResetMode, setIsResetMode] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [step, setStep] = useState<Step>(() => {
    if (room && room.status === 'PLAYING') return 'GAME';
    if (room) return 'ROOM';
    if (authUser) return 'LOBBY_SELECT';
    return 'AUTH';
  });
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [timeLeft, setTimeLeft] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [resultsSeen, setResultsSeen] = useState<boolean>(() => {
    const seen = localStorage.getItem(`results_seen_${playerId}`);
    return seen === String(room?.current_day);
  });

  // Sync step with room status and auth
  useEffect(() => {
    if (room?.status === 'PLAYING') setStep('GAME');
    else if (room?.status === 'WAITING') setStep('ROOM');
    else if (authUser && !room) { setStep('LOBBY_SELECT'); }
    else if (!authUser) setStep('AUTH');
  }, [room?.status, authUser]);

  // Reset resultsSeen when day changes
  useEffect(() => {
    if (!room || !playerId) return;
    const seen = localStorage.getItem(`results_seen_${playerId}`);
    setResultsSeen(seen === String(room.current_day));
  }, [room?.current_day, playerId]);

  if (!isSupabaseConfigured()) {
    return (
      <div className="p-4 max-w-2xl mx-auto text-center mt-8">
        <div className="pixel-card p-6 border-[#ff4444]">
          <div className="text-2xl mb-3">⚠</div>
          <h2 className="text-[10px] text-[#ff4444] mb-3">SUPABASE НЕ НАСТРОЕН</h2>
          <p className="text-[7px] text-[#666] mb-4">НАСТРОЙТЕ SUPABASE В services/supabase.ts</p>
          <button onClick={onBack} className="retro-btn text-[#aaa] text-[8px] py-1 px-3"
            style={{ backgroundColor: '#1a1a2e', border: '2px solid #555' }}>НАЗАД</button>
        </div>
      </div>
    );
  }

  // Realtime + страховочный поллинг списка игроков (чтобы новые участники появлялись даже без WebSocket)
  useEffect(() => {
    if (!room) return;
    const refresh = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchPlayers(room.id).then(setPlayers);
    };
    const channel = supabase
      .channel(`mp-players:${room.id}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'room_players',
        filter: `room_id=eq.${room.id}`,
      }, refresh)
      .subscribe();
    fetchPlayers(room.id).then(setPlayers);
    const poll = setInterval(refresh, room.status === 'WAITING' ? 3000 : 10000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [room?.id, room?.status]);

  // Timer to 22:00 MSK (UTC+3)
  useEffect(() => {
    if (!room || room.status !== 'PLAYING') return;
    const tick = () => {
      const now = new Date();
      const diff = Math.max(0, getNextMoscow22Ms(now) - now.getTime());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [room?.status]);

  // Ручной перевод дня (только для админов-хостов, с двойным подтверждением).
  // Авто-переход в 22:00 работает глобально в App.tsx для любого онлайн-игрока с атомарным замком.
  const advanceDay = useCallback(async () => {
    if (!room) return;
    const firstMsg = room.phase === 'RACE_SETUP'
      ? 'Запустить гонки и перейти к следующему дню сейчас? После запуска записаться будет нельзя.'
      : 'Переключить игровой день досрочно (не дожидаясь 22:00)?';
    if (!window.confirm(firstMsg)) return;
    if (!window.confirm('ВЫ ТОЧНО БЛИН УВЕРЕНЫ??')) return;
    await advanceRoomDay(room);
  }, [room]);

  // Выход из лобби ожидания ИЛИ полная капитуляция в идущей игре (с защитой от случайного клика)
  const handleLeaveGame = async () => {
    if (!room || !playerId) return;

    if (room.status === 'WAITING') {
      const isLastCreator =
        players.length <= 1 &&
        !!authUser &&
        Array.isArray(authUser.user_metadata?.created_room_ids) &&
        authUser.user_metadata.created_room_ids.includes(room.id);
      const msg = isLastCreator
        ? `Закрыть созданную комнату ${room.code}? Комната будет удалена, а ваша попытка создания комнаты вернётся.`
        : `Покинуть лобби ожидания комнаты ${room.code}?`;
      if (!window.confirm(msg)) return;

      await apiLeaveRoom(room.id, playerId);
      if (isLastCreator && authUser) {
        const { user: refundedUser } = await refundRoomCreationSlot(authUser, room.id);
        onAuthSuccess(refundedUser);
      }
      onRoomLeft();
      return;
    }

    // Идущая игра (PLAYING): тройная защита от путаницы с обычным выходом в меню
    const ok1 = window.confirm(
      `⚠ СТОП! НЕ ПУТАЙТЕ С ВЫХОДОМ В МЕНЮ!\n\n` +
      `Чтобы просто выйти из экрана комнаты, сменить комнату или зайти позже — НИЧЕГО нажимать не нужно (или нажмите голубую кнопку «⇄ МОИ КОМНАТЫ / В ЛОББИ» — ваш гараж и прогресс сохранятся!).\n\n` +
      `Эта кнопка НАВСЕГДА удалит вас и ваши машины из чемпионата ${room.code} без возможности вернуться!\n\n` +
      `Вы действительно хотите НАВСЕГДА СДАТЬСЯ?`
    );
    if (!ok1) return;

    const typed = window.prompt(
      `Для подтверждения полного удаления вашего гаража из комнаты ${room.code} введите слово СДАТЬСЯ:`
    );
    if (!typed || typed.trim().toUpperCase() !== 'СДАТЬСЯ') {
      if (typed !== null) {
        alert('Отменено: слово «СДАТЬСЯ» не введено. Ваш прогресс в безопасности!');
      }
      return;
    }

    await apiLeaveRoom(room.id, playerId);
    onRoomLeft();
  };

  if (!room && step === 'ROOM') return null;

  // Handlers
  const handleAuth = async () => {
    setError(null);
    setInfoMessage(null);
    if (!email.trim()) { setError('ВВЕДИТЕ EMAIL'); return; }

    if (isResetMode) {
      setAuthLoading(true);
      try {
        const res = await resetPassword(email.trim());
        if (res.error) { setError(res.error); return; }
        setInfoMessage('Письмо со ссылкой для сброса пароля отправлено на вашу почту! Проверьте «Входящие» и «Спам».');
      } catch (e: any) {
        setError(e.message || 'Неизвестная ошибка');
      } finally {
        setAuthLoading(false);
      }
      return;
    }

    if (!password) { setError('ВВЕДИТЕ ПАРОЛЬ'); return; }
    if (isRegister && password.length < 6) { setError('ПАРОЛЬ МИНИМУМ 6 СИМВОЛОВ'); return; }
    setAuthLoading(true);
    try {
      if (isRegister) {
        if (!username.trim()) { setError('ВВЕДИТЕ НИКНЕЙМ'); setAuthLoading(false); return; }
        const result = await signUp(email.trim(), password, username.trim());
        if (result.error) { setError(result.error); setAuthLoading(false); return; }
        if (result.user) onAuthSuccess(result.user);
      } else {
        const result = await signIn(email.trim(), password);
        if (result.error) { setError(result.error); setAuthLoading(false); return; }
        if (result.user) onAuthSuccess(result.user);
      }
    } catch (e: any) {
      setError(e.message || 'Неизвестная ошибка');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!authUser) return;
    setError(null);
    // Перечитываем актуального пользователя из Supabase (защита от обхода в двух вкладках)
    const { data: freshData } = await supabase.auth.getUser();
    const freshUser = freshData?.user ?? authUser;
    if (getRemainingRoomCreations(freshUser) <= 0) {
      setError('ЛИМИТ СОЗДАНИЯ КОМНАТ ИСЧЕРПАН. ПОБЕДИТЕ В ЧЕМПИОНАТЕ 🏆, ЧТОБЫ ПОЛУЧИТЬ ЕЩЁ ОДНУ ВОЗМОЖНОСТЬ!');
      return;
    }
    if (creatingRoom) return;
    setCreatingRoom(true);
    try {
      const displayName = getUserName(freshUser);
      const result = await createRoom(displayName, freshUser.id);
      if ('error' in result) { setError(result.error); return; }
      const { user: updatedUser } = await consumeRoomCreationSlot(freshUser, result.room.id);
      onAuthSuccess(updatedUser);
      onRoomJoined(result.room, result.playerId);
      setStep('ROOM');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoin = async () => {
    if (joiningRoom || !roomCodeInput.trim() || !authUser) return;
    setError(null);
    setJoiningRoom(true);
    try {
      const displayName = getUserName(authUser);
      const result = await joinRoom(roomCodeInput.trim(), displayName, authUser.id);
      if ('error' in result) { setError(result.error); return; }
      onRoomJoined(result.room, result.playerId);
      setStep('ROOM');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleKickPlayer = async (target: RoomPlayer) => {
    if (!room || !me?.is_host || room.status !== 'WAITING' || target.is_host) return;
    if (!window.confirm(`Удалить игрока «${target.username}» из комнаты?`)) return;
    await apiLeaveRoom(room.id, target.id);
    const updated = await fetchPlayers(room.id);
    setPlayers(updated);
  };

  const handleStartGame = async () => {
    if (!room || players.length < 3) return;
    await startGame(room.id);
  };

  const copyCode = () => {
    if (room) {
      navigator.clipboard.writeText(room.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const leaveLobby = () => {
    if (window.confirm('ПОКИНУТЬ КОМНАТУ?')) {
      onRoomLeft();
      setStep('LOBBY_SELECT');
    }
  };

  const currentSchedule = room ? getScheduleDay(room.current_day, room.current_year) : null;
  const isFinaleResults = !!(room && room.phase === 'RESULTS' && isFinalRaceDay(room.current_day, room.current_year));
  const me = player;
  const displayName = authUser ? getUserName(authUser) : '';
  const userTrophies = getUserTrophies(authUser);
  const remainingRoomCreations = getRemainingRoomCreations(authUser);
  return (
    <div className="p-3 max-w-4xl mx-auto text-[8px]">
      {showNewYearBanner && <NewYearMenuHeader />}
      <div className="pixel-card p-4 mb-3">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[10px] text-[#00aaff]">МУЛЬТИПЛЕЕР</h2>
          {room && <span className="text-[#888]">КОД: <b className="text-[#fff]">{room.code}</b></span>}
        </div>

        {step === 'AUTH' && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleAuth();
            }}
          >
            <p className="text-[#aaa]">
              {isResetMode ? 'Сброс пароля' : isRegister ? 'Регистрация' : 'Вход в аккаунт'}
            </p>
            <input
              className="w-full bg-[#0f0f1f] border border-[#333] p-2 text-[#fff]"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              type="email"
              autoComplete="email"
            />
            {!isResetMode && (
              <div className="relative flex items-center">
                <input
                  className="w-full bg-[#0f0f1f] border border-[#333] p-2 pr-10 text-[#fff]"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Пароль"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 text-[12px] text-[#aaa] hover:text-[#fff] select-none"
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                >
                  {showPassword ? '🙈' : '👁'}
                </button>
              </div>
            )}
            {isRegister && !isResetMode && (
              <input
                className="w-full bg-[#0f0f1f] border border-[#333] p-2 text-[#fff]"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Никнейм (будет виден в игре)"
                maxLength={20}
              />
            )}
            <div className="flex gap-2">
              <button type="submit" className="retro-btn" disabled={authLoading}>
                {authLoading
                  ? 'ЗАГРУЗКА...'
                  : isResetMode
                    ? 'ОТПРАВИТЬ ССЫЛКУ'
                    : isRegister
                      ? 'ЗАРЕГИСТРИРОВАТЬСЯ'
                      : 'ВОЙТИ'}
              </button>
            </div>
            {infoMessage && (
              <div className="p-2 border border-[#00ff88] bg-[#0a2216] text-[#00ff88] leading-relaxed">
                {infoMessage}
              </div>
            )}
            <div className="flex flex-wrap gap-4 pt-1">
              {!isResetMode ? (
                <>
                  <button
                    type="button"
                    className="text-[#888] hover:text-[#ccc] underline"
                    onClick={() => {
                      setIsRegister(!isRegister);
                      setError(null);
                      setInfoMessage(null);
                    }}
                  >
                    {isRegister ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Регистрация'}
                  </button>
                  {!isRegister && (
                    <button
                      type="button"
                      className="text-[#ffaa44] hover:text-[#ffdd88] underline"
                      onClick={() => {
                        setIsResetMode(true);
                        setError(null);
                        setInfoMessage(null);
                      }}
                    >
                      Забыли пароль?
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  className="text-[#888] hover:text-[#ccc] underline"
                  onClick={() => {
                    setIsResetMode(false);
                    setError(null);
                    setInfoMessage(null);
                  }}
                >
                  ← Вернуться ко входу
                </button>
              )}
            </div>
          </form>
        )}

        {step === 'LOBBY_SELECT' && authUser && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[#aaa] flex items-center gap-2">
                <span>Привет, <span className="text-[#fff]">{getUserName(authUser)}</span></span>
                {userTrophies > 0 && (
                  <span
                    className="px-1.5 py-0.5 text-[8px] font-bold border border-[#ffdd00] text-[#ffdd00] bg-[#261a00]"
                    title={`Кубки чемпиона: ${userTrophies}`}
                  >
                    🏆 {userTrophies}
                  </span>
                )}
              </p>
              <button className="text-[#888] text-[7px] underline" onClick={onLogout}>ВЫЙТИ ИЗ АККАУНТА</button>
            </div>

            {activeSessions.length > 0 && (
              <div className="pixel-card p-2.5 bg-[#0e1428] border-[#00aaff]/60 space-y-2">
                <div className="text-[8px] text-[#00ddff]">
                  📋 МОИ АКТИВНЫЕ КОМНАТЫ ({activeSessions.length})
                </div>
                <div className="space-y-1.5">
                  {activeSessions.map((s) => (
                    <div
                      key={s.roomId}
                      className="flex flex-wrap items-center justify-between gap-2 bg-[#0a0d1c] border border-[#2a3355] p-2"
                    >
                      <div className="space-y-0.5">
                        <div className="text-[9px] text-[#fff]">
                          Комната <b className="text-[#ffdd00]">{s.roomCode}</b>{' '}
                          {s.isHost && <span title="Хост">👑</span>}
                          <span className="ml-2 text-[7px] text-[#00ffaa]">
                            {s.status === 'PLAYING'
                              ? `В ИГРЕ · День ${s.currentDay} · ${s.currentYear >= LAST_RACE_YEAR ? 'ФИНАЛ' : s.currentYear}`
                              : s.status === 'WAITING'
                                ? 'ЛОББИ (ОЖИДАНИЕ)'
                                : 'ЗАВЕРШЕНА'}
                          </span>
                        </div>
                        <div className="text-[7px] text-[#888]">
                          💰 ${s.money.toLocaleString()} | 🏆 {s.points} очк.
                        </div>
                      </div>
                      <button
                        className="retro-btn text-[8px] py-1 px-3"
                        style={{ backgroundColor: '#003824', border: '2px solid #00ffaa', color: '#00ffaa' }}
                        onClick={() => onSelectSession?.(s)}
                      >
                        ▶ ВОЙТИ
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <button
                  className={`retro-btn ${remainingRoomCreations <= 0 ? 'opacity-50 cursor-not-allowed' : ''}`}
                  onClick={handleCreate}
                  disabled={remainingRoomCreations <= 0 || creatingRoom}
                >
                  {creatingRoom ? 'СОЗДАНИЕ...' : `СОЗДАТЬ КОМНАТУ (${remainingRoomCreations})`}
                </button>
              </div>
              {remainingRoomCreations <= 0 && (
                <p className="text-[7px] text-[#ffaa44]">
                  Лимит создания комнат исчерпан. Победите в чемпионате 🏆, чтобы получить +1 возможность!
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 bg-[#0f0f1f] border border-[#333] p-2 text-[#fff] uppercase"
                value={roomCodeInput}
                onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => { if (e.key === 'Enter') handleJoin(); }}
                placeholder="КОД КОМНАТЫ"
                maxLength={6}
                disabled={joiningRoom}
              />
              <button className="retro-btn" onClick={handleJoin} disabled={joiningRoom || !roomCodeInput.trim()}>
                {joiningRoom ? 'ВХОД...' : 'ВОЙТИ'}
              </button>
            </div>
            {isAdminUser(authUser) && (
              <div className="pt-1">
                <button
                  type="button"
                  className="retro-btn w-full text-[9px] py-2"
                  style={{
                    backgroundColor: '#121030',
                    border: '2px solid #00ddff',
                    color: '#00eeff',
                    boxShadow: '0 0 10px rgba(0, 221, 255, 0.25)',
                  }}
                  onClick={() => onNavigate('TUTORIAL')}
                >
                  🎓 ОБУЧЕНИЕ: УЧЕБНАЯ НЕДЕЛЯ (ADMIN)
                </button>
              </div>
            )}
          </div>
        )}

        {(step === 'ROOM' || step === 'GAME') && room && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[#aaa]">Комната: <b className="text-[#fff]">{room.code}</b></div>
                <div className="text-[#666]">Игроков: {players.length}/{room.max_players}</div>
              </div>
              <button className="retro-btn" onClick={copyCode}>{copied ? 'СКОПИРОВАНО' : 'КОПИРОВАТЬ КОД'}</button>
            </div>

            <div className="pixel-card p-2 bg-[#0f0f1f]">
              <div className="text-[#aaa] mb-1">Игроки:</div>
              {[...players].sort((a, b) => b.points - a.points).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 text-[#ddd] py-0.5">
                  <span>{p.username} {p.is_host ? '👑' : ''}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-[#888]">💰 {p.money.toLocaleString()} | 🏆 {p.points}</span>
                    {room.status === 'WAITING' && me?.is_host && !p.is_host && (
                      <button
                        type="button"
                        onClick={() => handleKickPlayer(p)}
                        className="text-[8px] px-1.5 py-0.5 border border-[#ff4444]/70 text-[#ff6666] hover:bg-[#330000]"
                        title={`Удалить ${p.username} из лобби`}
                      >
                        ✕
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>

            {room.status === 'WAITING' && (
              <div className="flex flex-wrap gap-2">
                {me?.is_host && (
                  <button className="retro-btn" onClick={handleStartGame} disabled={players.length < 3}>
                    СТАРТ ({players.length}/3+)
                  </button>
                )}
                {onSwitchRoom && (
                  <button
                    className="retro-btn"
                    style={{ borderColor: '#00aaff', color: '#00ddff' }}
                    onClick={onSwitchRoom}
                  >
                    ⇄ МОИ КОМНАТЫ
                  </button>
                )}
                <button className="retro-btn text-[#ff8888]" onClick={handleLeaveGame}>ВЫЙТИ</button>
              </div>
            )}

            {room.status === 'PLAYING' && (
              <>
                <div className="pixel-card p-2 bg-[#101026]">
                  <div>День: <b>{room.current_day}</b></div>
                  <div>Эпоха: <b>{room.current_year >= LAST_RACE_YEAR ? 'ПОСЛЕДНИЙ ЗАЕЗД' : room.current_year}</b></div>
                  <div>Фаза: <b>{room.phase}</b></div>
                  {currentSchedule && <div>Сегодня: <b>{currentSchedule.label}</b> ({currentSchedule.activity})</div>}
                  <div className="flex items-center gap-2">
                    До 22:00 МСК: <b>{timeLeft || '—'}</b>
                    {me?.is_host && isAdminUser(authUser) && !isFinaleResults && (
                      <button onClick={advanceDay} className="text-[8px] px-2 py-0.5 retro-btn" style={{ backgroundColor: '#663300', border: '1px solid #ffaa00', color: '#ffaa00' }}>
                        +12 ЧАСОВ ⏩
                      </button>
                    )}
                  </div>
                </div>

                {dailyStatus && (
                  <DailyActionStatus status={dailyStatus} onNavigate={onNavigate} />
                )}

                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  <button className="retro-btn" onClick={() => onNavigate('GARAGE')}>ГАРАЖ</button>
                  {/* МАГАЗИН: показываем только в фазе тюнинга */}
                  {room.phase === 'TUNING' && (
                    <button className="retro-btn" onClick={() => onNavigate('SHOP')}>МАГАЗИН</button>
                  )}
                  {/* АВТОСАЛОН: показываем только в фазе DEALER */}
                  {room.phase === 'DEALER' && (
                    <button className="retro-btn" onClick={() => onNavigate('DEALER')}>АВТОСАЛОН</button>
                  )}
                  <button className="retro-btn" style={{ borderColor: '#44ffaa', color: '#44ffaa' }} onClick={() => onNavigate('PLAYERS')}>СОПЕРНИКИ</button>
                  <button
                    className={`retro-btn ${incomingTradeCount > 0 ? 'animate-pulse' : ''}`}
                    style={
                      incomingTradeCount > 0
                        ? {
                            backgroundColor: '#2c2200',
                            border: '2px solid #ffdd00',
                            color: '#ffdd00',
                            boxShadow: '0 0 12px rgba(255, 221, 0, 0.75)',
                          }
                        : { borderColor: '#ffaa44', color: '#ffcc77' }
                    }
                    onClick={() => onNavigate('TRADE')}
                  >
                    {incomingTradeCount > 0 ? `🤝 ТОРГОВЛЯ (${incomingTradeCount}) 🔥` : '🤝 ТОРГОВЛЯ'}
                  </button>
                  <button
                    className="retro-btn"
                    disabled={room.phase === 'DEALER'}
                    title={room.phase === 'DEALER' ? 'В день Автосалона трассы новой недели ещё скрыты (откроются в 22:00 МСК)' : undefined}
                    onClick={() => {
                      if (room.phase !== 'DEALER') onNavigate('WORKLIST');
                    }}
                  >
                    ГОНОЧНЫЙ ЦЕНТР
                  </button>
                  {/* Task 13: скрываем РАСПИСАНИЕ во время квалификации (дни 1-3) */}
                  {room.current_day > 3 && room.phase !== 'DEALER' && (
                    <button className="retro-btn" onClick={() => onNavigate('SCHEDULE')}>РАСПИСАНИЕ</button>
                  )}
                  <button className="retro-btn" onClick={() => onNavigate('RULES')}>ПРАВИЛА</button>
                  {isAdminUser(authUser) && (
                    <button
                      className="retro-btn"
                      style={{
                        backgroundColor: '#121030',
                        border: '2px solid #00ddff',
                        color: '#00eeff',
                      }}
                      onClick={() => onNavigate('TUTORIAL')}
                    >
                      🎓 ОБУЧЕНИЕ
                    </button>
                  )}
                  {/* Кнопка результатов / повтора гонок — мигает пока не просмотрено, и остаётся доступной ещё сутки после 22:00 */}
                  {(room.phase === 'RESULTS' || unseenRaceDay !== null) ? (
                    <button
                      className="retro-btn text-[#00ffaa] animate-pulse"
                      style={{
                        backgroundColor: '#002c1e',
                        border: isFinaleResults ? '2px solid #ffdd00' : '2px solid #00ffaa',
                        color: isFinaleResults ? '#ffdd00' : '#00ffaa',
                        boxShadow: isFinaleResults ? '0 0 12px rgba(255, 221, 0, 0.7)' : '0 0 12px rgba(0, 255, 170, 0.7)',
                      }}
                      onClick={() => {
                        setResultsSeen(true);
                        localStorage.setItem(`results_seen_${playerId}`, String(unseenRaceDay ?? room.current_day));
                        if (onOpenRaceResults) onOpenRaceResults(unseenRaceDay ?? room.current_day);
                        else onNavigate('RACE_RESULTS');
                      }}
                    >
                      {isFinaleResults ? '🏆 РЕЗУЛЬТАТЫ И ФИНАЛ' : '🏁 РЕЗУЛЬТАТЫ ГОНОК'}
                    </button>
                  ) : recentReplayDay !== null ? (
                    <button
                      className="retro-btn"
                      style={{
                        backgroundColor: '#102430',
                        border: '2px solid #33bbdd',
                        color: '#88eeff',
                      }}
                      onClick={() => {
                        if (onOpenRaceResults) onOpenRaceResults(recentReplayDay);
                        else onNavigate('RACE_RESULTS');
                      }}
                    >
                      🎬 ПОСМОТРЕТЬ ПОВТОР ПРЕДЫДУЩЕЙ ГОНКИ
                    </button>
                  ) : null}
                  {/* Кнопка ручной перемотки дня — только для админов-хостов (с двойным подтверждением) */}
                  {me?.is_host && isAdminUser(authUser) && !isFinaleResults && (
                    <button className="retro-btn text-[#ffaa00]" style={{ border: '2px solid #ffaa00' }} onClick={advanceDay}>
                      {room.phase === 'RACE_SETUP' ? '▶ ЗАПУСТИТЬ ГОНКИ' : '⏩ СЛЕДУЮЩИЙ ДЕНЬ'}
                    </button>
                  )}
                  {/* Переключение между комнатами / возврат в лобби аккаунта без потери прогресса */}
                  {onSwitchRoom && (
                    <button
                      className="retro-btn"
                      style={{ border: '2px solid #00aaff', color: '#00ddff' }}
                      onClick={onSwitchRoom}
                      title="Вернуться в лобби аккаунта (прогресс в этой комнате полностью сохранится)"
                    >
                      ⇄ МОИ КОМНАТЫ / В ЛОББИ
                    </button>
                  )}
                </div>

                {/* Отдельно снизу — сдача партии, чтобы никто не путал с обычным выходом в меню */}
                <div className="pt-2 border-t border-[#222] flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[7px] text-[#666]">
                    💡 Игру можно просто закрыть — прогресс сохраняется автоматически.
                  </span>
                  <button
                    type="button"
                    className="text-[7px] px-2 py-1 border border-[#662222] text-[#aa5555] hover:text-[#ff6666] hover:border-[#ff4444]"
                    onClick={handleLeaveGame}
                  >
                    🏳 СДАТЬСЯ (ПОКИНУТЬ ЧЕМПИОНАТ НАВСЕГДА)
                  </button>
                </div>
              </>
            )}

            <Chat roomId={room.id} playerId={playerId} username={me?.username || displayName} />
          </div>
        )}

        {error && <div className="mt-2 text-[#ff6666]">{error}</div>}
      </div>
    </div>
  );
};

export default Multiplayer;
