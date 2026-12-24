import React, { useState, useEffect, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { Room, View } from '../types';
import { getUserName, isAdminUser } from '../services/auth';
import {
  BugReport,
  deleteBugReport,
  fetchBugReports,
  submitBugReport,
  toggleBugReportStatus,
} from '../services/bugReport';

interface BugReportWidgetProps {
  authUser: User | null;
  playerName?: string;
  room: Room | null;
  currentView: View;
}

const BugReportWidget: React.FC<BugReportWidgetProps> = ({
  authUser,
  playerName,
  room,
  currentView,
}) => {
  const isAdmin = isAdminUser(authUser);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'form' | 'admin'>('form');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [reports, setReports] = useState<BugReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);

  const loadReports = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingReports(true);
    try {
      const list = await fetchBugReports(60);
      setReports(list);
    } finally {
      setLoadingReports(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (open && isAdmin && tab === 'admin') {
      loadReports();
    }
  }, [open, isAdmin, tab, loadReports]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSending(true);
    try {
      const username = playerName || (authUser ? getUserName(authUser) : 'Гость');
      const res = await submitBugReport({
        username,
        email: authUser?.email || undefined,
        text,
        roomCode: room?.code,
        day: room?.current_day,
        year: room?.current_year,
        phase: room?.phase,
        view: currentView,
      });
      if (res.error) {
        setFeedback({ type: 'err', msg: res.error });
      } else {
        setText('');
        setFeedback({ type: 'ok', msg: 'Спасибо! Сообщение отправлено разработчикам.' });
        if (isAdmin) loadReports();
      }
    } finally {
      setSending(false);
    }
  };

  const openCount = reports.filter(r => r.status === 'open').length;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setFeedback(null);
          if (isAdmin) loadReports();
        }}
        className="retro-btn text-[8px] py-1.5 px-2.5 sm:px-3 flex items-center gap-1.5"
        style={{
          position: 'fixed',
          bottom: 10,
          left: 10,
          zIndex: 60,
          backgroundColor: '#1b1026',
          border: '2px solid #ff5599',
          color: '#ff99cc',
          boxShadow: '0 0 12px rgba(255, 85, 153, 0.45)',
        }}
        title="Сообщить об ошибке или предложить улучшение"
      >
        <span>🐛</span>
        <span className="hidden sm:inline">Нашли багу? Сообщите нам!</span>
        <span className="sm:hidden">Баг?</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center p-4"
          style={{ zIndex: 120 }}
          onClick={() => setOpen(false)}
        >
          <div
            className="pixel-card p-4 w-full max-w-lg max-h-[85vh] overflow-y-auto space-y-3 text-[8px]"
            style={{ backgroundColor: '#0e0e22', borderColor: '#ff5599', borderWidth: '2px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[10px] text-[#ff99cc]">🐛 СООБЩИТЬ О БАГЕ</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="retro-btn text-[8px] py-1 px-2"
                style={{ backgroundColor: '#1a1a2e', border: '1px solid #666', color: '#ccc' }}
              >
                ✕
              </button>
            </div>

            {isAdmin && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTab('form')}
                  className="retro-btn text-[8px] py-1 px-2.5"
                  style={{
                    backgroundColor: tab === 'form' ? '#2a1638' : '#121226',
                    borderColor: tab === 'form' ? '#ff5599' : '#333',
                    color: tab === 'form' ? '#fff' : '#888',
                  }}
                >
                  ✍ НАПИСАТЬ
                </button>
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className="retro-btn text-[8px] py-1 px-2.5"
                  style={{
                    backgroundColor: tab === 'admin' ? '#2a1638' : '#121226',
                    borderColor: tab === 'admin' ? '#00ddff' : '#333',
                    color: tab === 'admin' ? '#00ddff' : '#888',
                  }}
                >
                  📋 БАГ-РЕПОРТЫ ({openCount}/{reports.length})
                </button>
              </div>
            )}

            {tab === 'form' && (
              <form onSubmit={handleSubmit} className="space-y-2.5">
                <div className="text-[7px] text-[#888] bg-[#080816] border border-[#222] p-2">
                  Контекст прикрепится автоматически:{' '}
                  <span className="text-[#aaa]">
                    {room ? `Комната ${room.code} · День ${room.current_day} · ${room.current_year} · ${room.phase}` : 'Меню'}
                    {' · '}Экран: {currentView}
                  </span>
                </div>

                <textarea
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Опишите, что произошло и на каком экране..."
                  maxLength={1000}
                  className="w-full bg-[#090918] border border-[#444] p-2 text-[#fff] text-[9px] resize-y"
                />

                {feedback && (
                  <div
                    className="p-2 border text-[8px]"
                    style={{
                      borderColor: feedback.type === 'ok' ? '#00ff88' : '#ff4444',
                      color: feedback.type === 'ok' ? '#00ff88' : '#ff6666',
                      backgroundColor: feedback.type === 'ok' ? '#0a2216' : '#260d0d',
                    }}
                  >
                    {feedback.msg}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="retro-btn text-[8px] py-1.5 px-3"
                    style={{ backgroundColor: '#1a1a2e', border: '1px solid #555', color: '#aaa' }}
                  >
                    ЗАКРЫТЬ
                  </button>
                  <button
                    type="submit"
                    disabled={sending || text.trim().length < 3}
                    className="retro-btn text-[8px] py-1.5 px-3"
                    style={{
                      backgroundColor: '#2d1230',
                      border: '2px solid #ff5599',
                      color: '#ff99cc',
                      opacity: sending || text.trim().length < 3 ? 0.5 : 1,
                    }}
                  >
                    {sending ? 'ОТПРАВКА...' : '📨 ОТПРАВИТЬ'}
                  </button>
                </div>
              </form>
            )}

            {tab === 'admin' && isAdmin && (
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[7px] text-[#888]">Все отправленные игроками репорты:</span>
                  <button
                    type="button"
                    onClick={loadReports}
                    className="retro-btn text-[7px] py-0.5 px-2"
                    style={{ borderColor: '#00aaff', color: '#00ddff' }}
                  >
                    ↻ ОБНОВИТЬ
                  </button>
                </div>

                {loadingReports ? (
                  <div className="text-center text-[#888] py-4">Загрузка...</div>
                ) : reports.length === 0 ? (
                  <div className="text-center text-[#666] py-4">Пока баг-репортов нет 🎉</div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {reports.map((r) => (
                      <div
                        key={r.id}
                        className="p-2 border space-y-1"
                        style={{
                          backgroundColor: r.status === 'resolved' ? '#0b1812' : '#161026',
                          borderColor: r.status === 'resolved' ? '#226644' : '#553366',
                          opacity: r.status === 'resolved' ? 0.7 : 1,
                        }}
                      >
                        <div className="flex flex-wrap justify-between gap-1 text-[7px] text-[#aaa]">
                          <span>
                            <b className="text-[#fff]">{r.username}</b>
                            {r.roomCode ? ` · Комната ${r.roomCode}` : ''}
                            {r.day ? ` · День ${r.day} (${r.year})` : ''}
                            {r.view ? ` · ${r.view}` : ''}
                          </span>
                          <span className="text-[#666]">
                            {new Date(r.createdAt).toLocaleString('ru-RU')}
                          </span>
                        </div>
                        <div className="text-[8px] text-[#eee] whitespace-pre-wrap break-words">
                          {r.text}
                        </div>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await toggleBugReportStatus(r);
                              loadReports();
                            }}
                            className="retro-btn text-[7px] py-0.5 px-2"
                            style={{
                              borderColor: r.status === 'resolved' ? '#ffaa00' : '#00ff88',
                              color: r.status === 'resolved' ? '#ffaa00' : '#00ff88',
                            }}
                          >
                            {r.status === 'resolved' ? '↩ ОТКРЫТЬ СНОВА' : '✅ РЕШЕНО'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteBugReport(r.id);
                              loadReports();
                            }}
                            className="retro-btn text-[7px] py-0.5 px-2"
                            style={{ borderColor: '#ff4444', color: '#ff7777' }}
                          >
                            🗑 УДАЛИТЬ
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default BugReportWidget;
