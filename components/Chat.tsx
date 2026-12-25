import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../services/supabase';
import { ChatMessage } from '../types';
import { sendChatMessage, fetchChatMessages } from '../services/multiplayer';

interface ChatProps {
  roomId: string;
  playerId: string;
  username: string;
}

const Chat: React.FC<ChatProps> = ({ roomId, playerId, username }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [collapsed, setCollapsed] = useState(true); // Свёрнут по умолчанию
  const [unread, setUnread] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const collapsedRef = useRef(collapsed);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    collapsedRef.current = collapsed;
    if (!collapsed) {
      setUnread(0);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
    }
  }, [collapsed]);

  useEffect(() => {
    initializedRef.current = false;
    knownIdsRef.current = new Set();

    const syncMessages = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const fresh = await fetchChatMessages(roomId);
      if (!fresh) return;
      if (!initializedRef.current) {
        fresh.forEach(m => knownIdsRef.current.add(m.id));
        initializedRef.current = true;
        setMessages(fresh);
        return;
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
      setMessages(prev => {
        // Сохраняем локальные оптимистичные сообщения, если сервер ещё не вернул их
        const pendingOpt = prev.filter(
          m => m.id.startsWith('opt-') && !fresh.some(f => f.player_id === m.player_id && f.message === m.message),
        );
        const next = pendingOpt.length > 0 ? [...fresh, ...pendingOpt] : fresh;
        if (next.length === prev.length && next.every((m, i) => m.id === prev[i]?.id)) return prev;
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
        setMessages(prev => {
          if (prev.some(m => m.id === msg.id)) return prev;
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

    // Страховочный поллинг раз в 3 сек — сообщения придут даже если WebSocket отвалился
    const poll = setInterval(syncMessages, 3000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [roomId, playerId]);

  useEffect(() => {
    if (!collapsed) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, collapsed]);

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
      <div className="flex justify-between items-center px-3 py-2 border-b border-[#333]"
        style={{ backgroundColor: '#111' }}>
        <span className="text-[13px] text-[#5555ff]">💬 ЧАТ</span>
        <button onClick={() => setCollapsed(true)} className="text-[14px] text-[#555] hover:text-[#aaa] px-1">✕</button>
      </div>

      {/* Messages */}
      <div className="flex-grow overflow-y-auto px-3 py-2 break-words" style={{ fontSize: '12px', lineHeight: 1.45 }}>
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
