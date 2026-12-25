-- ============================================================================
-- IGRUPER — Полное закрытие базы Supabase (Row Level Security / RLS)
-- Выполнить целиком в Supabase Dashboard -> SQL Editor -> Run
-- ============================================================================
-- Что делает скрипт:
-- 1. Полностью закрывает доступ анонимному ключу (anon) ко всем игровым таблицам:
--    ссылка вида /rest/v1/rooms?select=*&apikey=... перестаёт сливать комнаты/игроков.
-- 2. Авторизованный игрок видит ТОЛЬКО те комнаты, в которых он сам состоит (или создал).
--    Слить чужие коды комнат, чужие гаражи или чужие заявки на гонки через select=* невозможно.
-- 3. Вход в комнату по 4-буквенному коду идёт через безопасную функцию find_room_by_code(),
--    которая проверяет точное совпадение кода и не позволяет перечислить список всех комнат.
-- 4. Баг-репорты может отправить любой (даже с экрана входа), но читать/удалять их могут
--    ТОЛЬКО администраторы (Lexeialexei@yandex.ru, nikmaltcev98@gmail.com).
-- ============================================================================

BEGIN;

-- 0. Дозаполняем auth_uid у старых записей игроков по совпадению никнейма в auth.users
UPDATE public.room_players rp
SET auth_uid = u.id
FROM auth.users u
WHERE rp.auth_uid IS NULL
  AND lower(coalesce(u.raw_user_meta_data ->> 'username', '')) = lower(rp.username);

-- 1. Колонка автора комнаты (нужна, чтобы создатель комнаты видел её сразу в момент INSERT до вставки в room_players)
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS creator_auth_uid uuid DEFAULT auth.uid();

-- Привязываем creator_auth_uid для уже существующих комнат по хосту
UPDATE public.rooms r
SET creator_auth_uid = rp.auth_uid
FROM public.room_players rp
WHERE rp.room_id = r.id
  AND rp.is_host = true
  AND r.creator_auth_uid IS NULL
  AND rp.auth_uid IS NOT NULL;

-- 2. Вспомогательные SECURITY DEFINER функции (избегают рекурсии RLS при проверке участия в комнате)
CREATE OR REPLACE FUNCTION public.is_igruper_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(auth.jwt() ->> 'email', '')) IN (
    'lexeialexei@yandex.ru',
    'nikmaltcev98@gmail.com'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.room_players rp
    WHERE rp.room_id = p_room_id
      AND rp.auth_uid = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_room_host(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.room_players rp
    WHERE rp.room_id = p_room_id
      AND rp.auth_uid = auth.uid()
      AND rp.is_host = true
  );
$$;

CREATE OR REPLACE FUNCTION public.can_join_room(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.rooms r
    WHERE r.id = p_room_id
      AND (r.status = 'WAITING' OR r.creator_auth_uid = auth.uid())
  );
$$;

-- 3. Безопасный поиск комнаты по точному коду для входа (только для авторизованных пользователей)
CREATE OR REPLACE FUNCTION public.find_room_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room public.rooms%ROWTYPE;
  v_players jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Требуется авторизация';
  END IF;

  SELECT *
  INTO v_room
  FROM public.rooms
  WHERE code = upper(trim(coalesce(p_code, '')))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('not_found', true);
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', rp.id,
        'username', rp.username,
        'auth_uid', rp.auth_uid
      )
    ),
    '[]'::jsonb
  )
  INTO v_players
  FROM public.room_players rp
  WHERE rp.room_id = v_room.id;

  RETURN jsonb_build_object(
    'room', to_jsonb(v_room),
    'players', v_players
  );
END;
$$;

REVOKE ALL ON FUNCTION public.find_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_room_by_code(text) TO authenticated;

-- 4. Включаем RLS на всех 6 таблицах и сбрасываем старые открытые политики
DO $$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['rooms', 'room_players', 'race_entries', 'race_day_results', 'chat_messages', 'purchase_log']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, t);
    END LOOP;
  END LOOP;
END;
$$;

-- ============================================================================
-- ТАБЛИЦА: rooms
-- ============================================================================
CREATE POLICY rooms_select_member
  ON public.rooms FOR SELECT TO authenticated
  USING (creator_auth_uid = auth.uid() OR public.is_room_member(id));

CREATE POLICY rooms_insert_authenticated
  ON public.rooms FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND (creator_auth_uid IS NULL OR creator_auth_uid = auth.uid()));

CREATE POLICY rooms_update_member
  ON public.rooms FOR UPDATE TO authenticated
  USING (creator_auth_uid = auth.uid() OR public.is_room_member(id))
  WITH CHECK (creator_auth_uid = auth.uid() OR public.is_room_member(id));

CREATE POLICY rooms_delete_host
  ON public.rooms FOR DELETE TO authenticated
  USING (creator_auth_uid = auth.uid() OR public.is_room_host(id) OR public.is_room_member(id));

-- ============================================================================
-- ТАБЛИЦА: room_players
-- ============================================================================
CREATE POLICY room_players_select_member
  ON public.room_players FOR SELECT TO authenticated
  USING (auth_uid = auth.uid() OR public.is_room_member(room_id));

CREATE POLICY room_players_insert_self
  ON public.room_players FOR INSERT TO authenticated
  WITH CHECK (
    auth_uid = auth.uid()
    AND public.can_join_room(room_id)
  );

CREATE POLICY room_players_update_member
  ON public.room_players FOR UPDATE TO authenticated
  USING (auth_uid = auth.uid() OR public.is_room_member(room_id))
  WITH CHECK (auth_uid = auth.uid() OR public.is_room_member(room_id));

CREATE POLICY room_players_delete_self_or_host
  ON public.room_players FOR DELETE TO authenticated
  USING (auth_uid = auth.uid() OR public.is_room_host(room_id));

-- ============================================================================
-- ТАБЛИЦА: race_entries (никто снаружи не видит заявки, аноним закрыт полностью)
-- ============================================================================
CREATE POLICY race_entries_all_member
  ON public.race_entries FOR ALL TO authenticated
  USING (public.is_room_member(room_id))
  WITH CHECK (public.is_room_member(room_id));

-- ============================================================================
-- ТАБЛИЦА: race_day_results (результаты, торговля, ачивки, поддержка отстающих)
-- ============================================================================
CREATE POLICY race_day_results_all_member
  ON public.race_day_results FOR ALL TO authenticated
  USING (public.is_room_member(room_id))
  WITH CHECK (public.is_room_member(room_id));

-- ============================================================================
-- ТАБЛИЦА: purchase_log
-- ============================================================================
CREATE POLICY purchase_log_all_member
  ON public.purchase_log FOR ALL TO authenticated
  USING (public.is_room_member(room_id))
  WITH CHECK (public.is_room_member(room_id));

-- ============================================================================
-- ТАБЛИЦА: chat_messages (чат комнаты + глобальные баг-репорты)
-- ============================================================================
-- Чтение чата своей комнаты ИЛИ чтение баг-репортов только для админов
CREATE POLICY chat_messages_select
  ON public.chat_messages FOR SELECT TO authenticated
  USING (
    (room_id IS NOT NULL AND public.is_room_member(room_id))
    OR (room_id IS NULL AND type = 'bug_report' AND public.is_igruper_admin())
  );

-- Запись в чат своей комнаты (только участники)
CREATE POLICY chat_messages_insert_room
  ON public.chat_messages FOR INSERT TO authenticated
  WITH CHECK (room_id IS NOT NULL AND public.is_room_member(room_id));

-- Отправка баг-репорта (доступна и гостям на экране входа, и авторизованным игрокам)
CREATE POLICY chat_messages_insert_bug_report
  ON public.chat_messages FOR INSERT TO anon, authenticated
  WITH CHECK (room_id IS NULL AND type = 'bug_report');

-- Смена статуса / удаление баг-репортов — только админы
CREATE POLICY chat_messages_update_admin_bugs
  ON public.chat_messages FOR UPDATE TO authenticated
  USING (room_id IS NULL AND type = 'bug_report' AND public.is_igruper_admin())
  WITH CHECK (room_id IS NULL AND type = 'bug_report' AND public.is_igruper_admin());

CREATE POLICY chat_messages_delete_admin_bugs
  ON public.chat_messages FOR DELETE TO authenticated
  USING (room_id IS NULL AND type = 'bug_report' AND public.is_igruper_admin());

COMMIT;
