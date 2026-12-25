import { supabase } from './supabase';

export interface BugReport {
  id: string;
  username: string;
  email?: string;
  text: string;
  roomCode?: string;
  day?: number;
  year?: number;
  phase?: string;
  view?: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

const BUG_TYPE = 'bug_report';

function rowToBugReport(row: any): BugReport {
  let parsed: any = {};
  try {
    parsed = JSON.parse(row.message || '{}');
  } catch {
    parsed = { text: String(row.message || '') };
  }
  return {
    id: row.id,
    username: row.username || 'Гость',
    email: parsed.email || undefined,
    text: parsed.text || '',
    roomCode: parsed.roomCode || undefined,
    day: typeof parsed.day === 'number' ? parsed.day : undefined,
    year: typeof parsed.year === 'number' ? parsed.year : undefined,
    phase: parsed.phase || undefined,
    view: parsed.view || undefined,
    status: parsed.status === 'resolved' ? 'resolved' : 'open',
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function submitBugReport(params: {
  username: string;
  email?: string;
  text: string;
  roomCode?: string;
  day?: number;
  year?: number;
  phase?: string;
  view?: string;
}): Promise<{ report?: BugReport; error?: string }> {
  const cleanText = params.text.trim();
  if (cleanText.length < 3) {
    return { error: 'Опишите проблему (хотя бы пару слов).' };
  }

  const payload = {
    text: cleanText,
    email: params.email || undefined,
    roomCode: params.roomCode || undefined,
    day: params.day,
    year: params.year,
    phase: params.phase || undefined,
    view: params.view || undefined,
    status: 'open',
  };

  // Храним в chat_messages с room_id = null и type = 'bug_report':
  // не попадает ни в один игровой чат, не удаляется при удалении комнаты, не требует SQL-миграций.
  // Не вызываем .select() после insert, чтобы при включённом RLS гость/игрок мог отправить репорт,
  // но не имел права читать чужие баг-репорты (SELECT разрешён только админам).
  const senderName = params.username || 'Гость';
  const { error } = await supabase
    .from('chat_messages')
    .insert({
      room_id: null,
      player_id: null,
      username: senderName,
      message: JSON.stringify(payload),
      type: BUG_TYPE,
    });

  if (error) {
    return { error: error.message || 'Не удалось отправить сообщение.' };
  }
  return {
    report: rowToBugReport({
      id: `local-${Date.now()}`,
      username: senderName,
      message: JSON.stringify(payload),
      created_at: new Date().toISOString(),
    }),
  };
}

export async function fetchBugReports(limit = 50): Promise<BugReport[]> {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('id, username, message, created_at')
    .eq('type', BUG_TYPE)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data.map(rowToBugReport);
}

export async function toggleBugReportStatus(report: BugReport): Promise<{ error?: string }> {
  const nextStatus = report.status === 'resolved' ? 'open' : 'resolved';
  const payload = {
    text: report.text,
    email: report.email,
    roomCode: report.roomCode,
    day: report.day,
    year: report.year,
    phase: report.phase,
    view: report.view,
    status: nextStatus,
  };
  const { error } = await supabase
    .from('chat_messages')
    .update({ message: JSON.stringify(payload) })
    .eq('id', report.id);
  return error ? { error: error.message } : {};
}

export async function deleteBugReport(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('chat_messages').delete().eq('id', id);
  return error ? { error: error.message } : {};
}
