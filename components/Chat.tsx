import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../services/supabase';
import { ChatMessage } from '../types';
import { sendChatMessage, fetchChatMessages } from '../services/multiplayer';

interface ChatProps {
  roomId: string;
  playerId: string;
  username: string;
}

const PAGE_SIZE = 100;

const Chat: React.FC<ChatProps> = ({ roomId, playerId, username }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [collapsed, setCollapsed] = useState(true); // Свёрнут по умолчанию
  const [unread, setUnread] = useState(0);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const collapsedRef = useRef(collapsed);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const latestPolledTsRef = useRef<string | null>(null);
  const skipNextAutoScrollRef = useRef(false);

  const isNearBottom = () => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 110;
  };

  useEffect(() => {
    collapsedRef.current = collapsed;
    if (!collapsed) {
      setUnread(0);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }), 30);
    }
  }, [collapsed]);

  useEffect(() => {
    initializedRef.current = false;
    knownIdsRef.current = new Set();
    latestPolledTsRef.current = null;
    setHasMoreOlder(false);

    const syncMessages = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      let fresh: ChatMessage[];
      try {
        if (!initializedRef.current || !latestPolledTsRef.current) {
          fresh = await fetchChatMessages(roomId, { limit: PAGE_SIZE });
        } else {
          // Качаем ТОЛЬКО новые сообщения после последнего курсора — 0 лишнего трафика даже при 50 000 сообщений в БД
          fresh = await fetchChatMessages(roomId, { after: latestPolledTsRef.current, limit: PAGE_SIZE });
        }
      } catch {
        // При временной ошибке сети не затираем уже отображённые сообщения
        return;
      }
      if (!fresh) return;

      if (!initializedRef.current) {
        fresh.forEach(m => knownIdsRef.current.add(m.id));
        initializedRef.current = true;
        setHasMoreOlder(fresh.length >= PAGE_SIZE);
        if (fresh.length > 0) {
          latestPolledTsRef.current = fresh[fresh.length - 1].created_at;
          setMessages(fresh);
        }
        return;
      }

      if (fresh.length === 0) return;

      const newestTs = fresh[fresh.length - 1]?.created_at;
      if (newestTs && (!latestPolledTsRef.current || newestTs > latestPolledTsRef.current)) {
        latestPolledTsRef.current = newestTs;
      }

      let newFromOthers = 0;
      for (const m of fresh) {
        if (!knownIdsRef.current.has(m.id)) {
          knownIdsRef.current.add(m.id);
          if (m.player_id !== playerId) newFromOthers++;
        }
      }
      if (newFromOthers > 0 && collapsedRef.current) {
        setUnread(prev => prev + newFromOthers);
      }

      const stickToBottom = isNearBottom();

      setMessages(prev => {
        const byId = new Map<string, ChatMessage>();
        for (const m of prev) {
          if (!m.id.startsWith('opt-')) {
            byId.set(m.id, m);
          }
        }
        for (const m of fresh) {
          byId.set(m.id, m);
        }
        const mergedReal = Array.from(byId.values()).sort((a, b) =>
          (a.created_at || '').localeCompare(b.created_at || ''),
        );

        const pendingOpt = prev.filter((m) => {
          if (!m.id.startsWith('opt-')) return false;
          const optTs = new Date(m.created_at).getTime();
          return !mergedReal.some(
            (f) =>
              f.player_id === m.player_id &&
              f.message === m.message &&
              Math.abs(new Date(f.created_at).getTime() - optTs) < 60000,
          );
        });

        const next = pendingOpt.length > 0 ? [...mergedReal, ...pendingOpt] : mergedReal;
        if (next.length === prev.length && next.every((m, i) => m.id === prev[i]?.id)) return prev;
        if (!stickToBottom) {
          skipNextAutoScrollRef.current = true;
        }
        return next;
      });
    };

    syncMessages();

    const channel = supabase
      .channel(`chat:${roomId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages',
        filter: `room_id=eq.${roomId}`,
      }, (payload) => {
        const msg = payload.new as ChatMessage;
        const alreadyKnown = knownIdsRef.current.has(msg.id);
        knownIdsRef.current.add(msg.id);
        const stickToBottom = isNearBottom();
        setMessages(prev => {
          if (prev.some(m => m.id === msg.id)) return prev;
          if (!stickToBottom && msg.player_id !== playerId) {
            skipNextAutoScrollRef.current = true;
          }
          const optIdx = prev.findIndex(m =>
            m.id.startsWith('opt-') && m.player_id === msg.player_id && m.message === msg.message
          );
          if (optIdx !== -1) {
            const updated = [...prev];
            updated[optIdx] = msg;
            return updated;
          }
          return [...prev, msg];
        });
        if (!alreadyKnown && collapsedRef.current && msg.player_id !== playerId) {
          setUnread(prev => prev + 1);
        }
      })
      .subscribe();

    // Инкрементальный поллинг раз в 3 сек — догружает только дельту новых сообщений
    const poll = setInterval(syncMessages, 3000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [roomId, playerId]);

  useEffect(() => {
    if (collapsed) return;
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, collapsed]);

  const handleLoadOlder = async () => {
    if (loadingOlder || !hasMoreOlder) return;
    const oldestReal = messages.find(m => !m.id.startsWith('opt-') && !!m.created_at);
    if (!oldestReal) {
      setHasMoreOlder(false);
      return;
    }
    const container = scrollContainerRef.current;
    const prevScrollHeight = container?.scrollHeight || 0;
    const prevScrollTop = container?.scrollTop || 0;

    setLoadingOlder(true);
    try {
      const older = await fetchChatMessages(roomId, { before: oldestReal.created_at, limit: PAGE_SIZE });
      if (older.length < PAGE_SIZE) {
        setHasMoreOlder(false);
      }
      if (older.length > 0) {
        older.forEach(m => knownIdsRef.current.add(m.id));
        skipNextAutoScrollRef.current = true;
        setMessages(prev => {
          const byId = new Map<string, ChatMessage>();
          for (const m of older) byId.set(m.id, m);
          for (const m of prev) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => {
            if (a.id.startsWith('opt-') && !b.id.startsWith('opt-')) return 1;
            if (!a.id.startsWith('opt-') && b.id.startsWith('opt-')) return -1;
            return (a.created_at || '').localeCompare(b.created_at || '');
          });
        });
        requestAnimationFrame(() => {
          if (container) {
            container.scrollTop = container.scrollHeight - prevScrollHeight + prevScrollTop;
          }
        });
      }
    } catch {
      // ignore transient network error
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleLoadAll = async () => {
    if (loadingOlder || !hasMoreOlder) return;
    let cursor = messages.find(m => !m.id.startsWith('opt-') && !!m.created_at)?.created_at || null;
    if (!cursor) {
      setHasMoreOlder(false);
      return;
    }

    const container = scrollContainerRef.current;
    const prevScrollHeight = container?.scrollHeight || 0;
    const prevScrollTop = container?.scrollTop || 0;

    setLoadingOlder(true);
    try {
      const collected: ChatMessage[] = [];
      const BATCH = 1000;
      // Выгружаем всю историю до самого первого сообщения комнаты пачками по 1000 (лимит PostgREST на 1 запрос)
      for (let guard = 0; guard < 50 && cursor; guard++) {
        const batch = await fetchChatMessages(roomId, { before: cursor, limit: BATCH });
        if (batch.length === 0) break;
        collected.push(...batch);
        if (batch.length < BATCH) break;
        cursor = batch[0]?.created_at || null;
      }

      setHasMoreOlder(false);

      if (collected.length > 0) {
        collected.forEach(m => knownIdsRef.current.add(m.id));
        skipNextAutoScrollRef.current = true;
        setMessages(prev => {
          const byId = new Map<string, ChatMessage>();
          for (const m of collected) byId.set(m.id, m);
          for (const m of prev) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => {
            if (a.id.startsWith('opt-') && !b.id.startsWith('opt-')) return 1;
            if (!a.id.startsWith('opt-') && b.id.startsWith('opt-')) return -1;
            return (a.created_at || '').localeCompare(b.created_at || '');
          });
        });
        requestAnimationFrame(() => {
          if (container) {
            container.scrollTop = container.scrollHeight - prevScrollHeight + prevScrollTop;
          }
        });
      }
    } catch {
      // ignore transient network error
    } finally {
      setLoadingOlder(false);
    }
  };

  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 124)}px`;
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    const optimistic: ChatMessage = {
      id: `opt-${Date.now()}`,
      room_id: roomId,
      player_id: playerId,
      username,
      message: text,
      type: 'user',
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimistic]);
    await sendChatMessage(roomId, playerId, username, text);
  };

  if (collapsed) {
    return (
      <button
        onClick={() => { setCollapsed(false); setUnread(0); }}
        className="fixed bottom-2.5 right-2.5 sm:bottom-4 sm:right-4 z-50 px-3 sm:px-4 py-2 sm:py-2.5 text-[8px] sm:text-[9px]"
        style={{
          backgroundColor: '#1a1a2e',
          border: '2px solid #5555ff',
          color: '#5555ff',
          fontFamily: "'Press Start 2P', monospace",
          boxShadow: '3px 3px 0 #000',
        }}
      >
        💬 ЧАТ {unread > 0 && <span className="text-[#ff4444] ml-1">({unread})</span>}
      </button>
    );
  }

  return (
    <div className="fixed bottom-2.5 right-2 sm:bottom-4 sm:right-4 z-50 flex flex-col"
      style={{ width: 'min(380px, calc(100vw - 16px))', height: 'min(480px, calc(100vh - 80px))', backgroundColor: '#0d0d20', border: '2px solid #5555ff', boxShadow: '4px 4px 0 #000' }}>
      {/* Header */}
      <div className="flex justify-between items-center gap-2 px-3 py-2 border-b border-[#333]"
        style={{ backgroundColor: '#111' }}>
        <span className="text-[12px] text-[#5555ff]">💬 ЧАТ</span>
        <div className="flex items-center gap-2">
          {hasMoreOlder && (
            <button
              type="button"
              onClick={handleLoadAll}
              disabled={loadingOlder}
              className="text-[7px] px-2 py-1 border border-[#4444aa] bg-[#14142b] text-[#99bbff] hover:border-[#7777ff]"
              title="Подгрузить всю историю переписки с начала игры"
            >
              {loadingOlder ? 'ЗАГРУЗКА...' : '📜 ПОКАЗАТЬ ВСЕ'}
            </button>
          )}
          <button onClick={() => setCollapsed(true)} className="text-[14px] text-[#555] hover:text-[#aaa] px-1">✕</button>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          if (e.currentTarget.scrollTop <= 8 && hasMoreOlder && !loadingOlder) {
            handleLoadOlder();
          }
        }}
        className="flex-grow overflow-y-auto px-3 py-2 break-words"
        style={{ fontSize: '12px', lineHeight: 1.45 }}
      >
        {hasMoreOlder && (
          <div className="flex flex-wrap justify-center gap-1.5 mb-2">
            <button
              type="button"
              onClick={handleLoadOlder}
              disabled={loadingOlder}
              className="text-[7px] px-2 py-1 border border-[#333] bg-[#14142b] text-[#88aaff] hover:border-[#5555ff]"
            >
              {loadingOlder ? 'ЗАГРУЗКА...' : '⬆ ЕЩЁ 100'}
            </button>
            <button
              type="button"
              onClick={handleLoadAll}
              disabled={loadingOlder}
              className="text-[7px] px-2 py-1 border border-[#4444aa] bg-[#181838] text-[#bbddff] hover:border-[#7777ff]"
            >
              {loadingOlder ? 'ЗАГРУЗКА...' : '📜 ПОКАЗАТЬ ВСЕ СООБЩЕНИЯ'}
            </button>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} className="mb-2">
            {msg.type === 'system' ? (
              <div className="text-[#555] italic">⚙ {msg.message}</div>
            ) : (
              <div>
                <span style={{ color: msg.player_id === playerId ? '#5555ff' : '#ffaa00' }}>
                  {msg.username}:
                </span>{' '}
                <span className="text-[#ccc] whitespace-pre-wrap break-words">{msg.message}</span>
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Auto-expanding multi-line input */}
      <div className="flex items-end border-t border-[#333] bg-[#111]">
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            resizeTextarea(e.currentTarget);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder="Сообщение..."
          className="flex-grow bg-[#111] text-[#ccc] text-[11px] leading-relaxed px-3 py-2.5 outline-none resize-none overflow-y-auto"
          style={{ fontFamily: "'Press Start 2P', monospace", maxHeight: '124px' }}
        />
        <button
          type="button"
          onClick={handleSend}
          className="px-3 py-2.5 text-[16px] text-[#5555ff] hover:text-[#7777ff] self-stretch flex items-end"
          style={{ backgroundColor: '#111' }}
          title="Отправить (Enter)"
        >
          ▶
        </button>
      </div>
    </div>
  );
};

export default Chat;
