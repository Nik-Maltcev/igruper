import { createClient } from '@supabase/supabase-js';

// ВСТАВЬТЕ СЮДА ВАШИ ДАННЫЕ ИЗ SUPABASE DASHBOARD -> SETTINGS -> API
const DIRECT_SUPABASE_URL = 'https://yyadrgpenmtqqvorekly.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl5YWRyZ3Blbm10cXF2b3Jla2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA3MDk0OTQsImV4cCI6MjA4NjI4NTQ5NH0.XPhSLyndGQjQoBK7asBEw37J6ZUvFG7EDsvUxPS0Ixw';

// На проде (igruper.online) проксируем запросы к Supabase через наш московский Nginx (/sb),
// чтобы обойти троттлинг Cloudflare/supabase.co у российских провайдеров.
// storageKey оставляем прежним, чтобы уже авторизованных игроков не разлогинило.
const isProdOrigin =
    typeof window !== 'undefined' &&
    /(^|\.)igruper\.online$/i.test(window.location.hostname);

const SUPABASE_URL = isProdOrigin
    ? `${window.location.origin}/sb`
    : DIRECT_SUPABASE_URL;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        storageKey: 'sb-yyadrgpenmtqqvorekly-auth-token',
    },
});

// Helper для проверки, настроил ли пользователь ключи
export const isSupabaseConfigured = () => {
    return (SUPABASE_URL as string) !== 'https://your-project-url.supabase.co';
};