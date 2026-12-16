-- ============================================================================
-- 0014_private_playlists_jam_security.sql
-- Enforces strict private-by-default personal playlists, owner-only RLS policies
-- across playlist tables, and scoped RLS policies across Jam session tables.
-- Fully idempotent for both fresh and existing Supabase schemas.
-- ============================================================================

-- 1. Enforce private-by-default schema defaults on playlists & user_preferences
ALTER TABLE IF EXISTS public.playlists
  ALTER COLUMN is_public SET DEFAULT FALSE,
  ALTER COLUMN is_collaborative SET DEFAULT FALSE;

ALTER TABLE IF EXISTS public.user_preferences
  ALTER COLUMN public_playlists_default SET DEFAULT FALSE;

-- Safely convert any existing public or collaborative playlist rows to private
-- without modifying or deleting existing playlist ownership records.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'playlists'
  ) THEN
    UPDATE public.playlists
    SET is_public = FALSE,
        is_collaborative = FALSE
    WHERE is_public IS DISTINCT FROM FALSE
       OR is_collaborative IS DISTINCT FROM FALSE;
  END IF;
END $$;

-- 2. Lock down public.playlists RLS strictly to the playlist owner
ALTER TABLE IF EXISTS public.playlists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public playlists or own playlists readable" ON public.playlists;
DROP POLICY IF EXISTS "Users manage own playlists" ON public.playlists;
DROP POLICY IF EXISTS "playlists_service_role_all" ON public.playlists;
DROP POLICY IF EXISTS "Owner reads own private playlists" ON public.playlists;
DROP POLICY IF EXISTS "Owner inserts own private playlists" ON public.playlists;
DROP POLICY IF EXISTS "Owner updates own private playlists" ON public.playlists;
DROP POLICY IF EXISTS "Owner deletes own private playlists" ON public.playlists;

CREATE POLICY "playlists_service_role_all"
  ON public.playlists
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Owner reads own private playlists"
  ON public.playlists
  FOR SELECT
  USING (auth.uid()::text = owner_id::text);

CREATE POLICY "Owner inserts own private playlists"
  ON public.playlists
  FOR INSERT
  WITH CHECK (
    auth.uid()::text = owner_id::text
    AND is_public = FALSE
    AND is_collaborative = FALSE
  );

CREATE POLICY "Owner updates own private playlists"
  ON public.playlists
  FOR UPDATE
  USING (auth.uid()::text = owner_id::text)
  WITH CHECK (
    auth.uid()::text = owner_id::text
    AND is_public = FALSE
    AND is_collaborative = FALSE
  );

CREATE POLICY "Owner deletes own private playlists"
  ON public.playlists
  FOR DELETE
  USING (auth.uid()::text = owner_id::text);

-- 3. Lock down public.playlist_tracks strictly to the playlist owner
ALTER TABLE IF EXISTS public.playlist_tracks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "playlist_tracks_service_role_all" ON public.playlist_tracks;
DROP POLICY IF EXISTS "Owner manages own playlist tracks" ON public.playlist_tracks;

CREATE POLICY "playlist_tracks_service_role_all"
  ON public.playlist_tracks
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Owner manages own playlist tracks"
  ON public.playlist_tracks
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.playlists p
      WHERE p.id::text = playlist_tracks.playlist_id::text
        AND p.owner_id::text = auth.uid()::text
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.playlists p
      WHERE p.id::text = playlist_tracks.playlist_id::text
        AND p.owner_id::text = auth.uid()::text
    )
  );

-- 4. Lock down playlist_track_entries, playlist_collaborators, playlist_invite_links (owner-only)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'playlist_collaborators'
  ) THEN
    ALTER TABLE public.playlist_collaborators ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Members read playlist collaborators" ON public.playlist_collaborators;
    DROP POLICY IF EXISTS "Owner manages playlist collaborators" ON public.playlist_collaborators;
    DROP POLICY IF EXISTS "playlist_collaborators_service_role_all" ON public.playlist_collaborators;

    CREATE POLICY "playlist_collaborators_service_role_all"
      ON public.playlist_collaborators
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);

    CREATE POLICY "Owner manages playlist collaborators"
      ON public.playlist_collaborators
      FOR ALL
      USING (auth.uid()::text = user_id::text AND role = 'owner')
      WITH CHECK (auth.uid()::text = user_id::text AND role = 'owner');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'playlist_invite_links'
  ) THEN
    ALTER TABLE public.playlist_invite_links ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Owner manages playlist invite links" ON public.playlist_invite_links;
    DROP POLICY IF EXISTS "playlist_invite_links_service_role_all" ON public.playlist_invite_links;

    CREATE POLICY "playlist_invite_links_service_role_all"
      ON public.playlist_invite_links
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);

    CREATE POLICY "Owner manages playlist invite links"
      ON public.playlist_invite_links
      FOR ALL
      USING (auth.uid()::text = created_by::text)
      WITH CHECK (auth.uid()::text = created_by::text);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'playlist_track_entries'
  ) THEN
    ALTER TABLE public.playlist_track_entries ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Members read collaborative playlist tracks" ON public.playlist_track_entries;
    DROP POLICY IF EXISTS "Collaborators manage playlist tracks" ON public.playlist_track_entries;
    DROP POLICY IF EXISTS "Owner manages own playlist track entries" ON public.playlist_track_entries;
    DROP POLICY IF EXISTS "playlist_track_entries_service_role_all" ON public.playlist_track_entries;

    CREATE POLICY "playlist_track_entries_service_role_all"
      ON public.playlist_track_entries
      FOR ALL
      TO service_role
      USING (true)
      WITH CHECK (true);

    CREATE POLICY "Owner manages own playlist track entries"
      ON public.playlist_track_entries
      FOR ALL
      USING (
        EXISTS (
          SELECT 1
          FROM public.playlists p
          WHERE p.id::text = playlist_track_entries.playlist_id::text
            AND p.owner_id::text = auth.uid()::text
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.playlists p
          WHERE p.id::text = playlist_track_entries.playlist_id::text
            AND p.owner_id::text = auth.uid()::text
        )
      );
  END IF;
END $$;

-- 5. Enable & scope Row Level Security on all Jam session tables
-- Jam sessions remain the ONLY sharing exception for explicitly shared songs while active.
ALTER TABLE IF EXISTS public.jam_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.jam_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.jam_playback_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.jam_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.jam_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.jam_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "jam_rooms_service_role_all" ON public.jam_rooms;
DROP POLICY IF EXISTS "Authorized users read active jam rooms" ON public.jam_rooms;
DROP POLICY IF EXISTS "Host manages own jam rooms" ON public.jam_rooms;

CREATE POLICY "jam_rooms_service_role_all"
  ON public.jam_rooms
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Authorized users read active jam rooms"
  ON public.jam_rooms
  FOR SELECT
  USING (
    auth.uid()::text = host_id::text
    OR (
      is_active = TRUE
      AND EXISTS (
        SELECT 1
        FROM public.jam_participants jp
        WHERE jp.room_id::text = jam_rooms.id::text
          AND jp.user_id::text = auth.uid()::text
      )
    )
  );

CREATE POLICY "Host manages own jam rooms"
  ON public.jam_rooms
  FOR ALL
  USING (auth.uid()::text = host_id::text)
  WITH CHECK (auth.uid()::text = host_id::text);

DROP POLICY IF EXISTS "jam_participants_service_role_all" ON public.jam_participants;
DROP POLICY IF EXISTS "Jam participants read room roster" ON public.jam_participants;
DROP POLICY IF EXISTS "Users manage own jam participation" ON public.jam_participants;

CREATE POLICY "jam_participants_service_role_all"
  ON public.jam_participants
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Jam participants read room roster"
  ON public.jam_participants
  FOR SELECT
  USING (
    auth.uid()::text = user_id::text
    OR EXISTS (
      SELECT 1
      FROM public.jam_rooms r
      WHERE r.id::text = jam_participants.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1
            FROM public.jam_participants jp2
            WHERE jp2.room_id::text = jam_participants.room_id::text
              AND jp2.user_id::text = auth.uid()::text
          )
        )
    )
  );

CREATE POLICY "Users manage own jam participation"
  ON public.jam_participants
  FOR ALL
  USING (
    auth.uid()::text = user_id::text
    OR EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_participants.room_id::text
        AND r.host_id::text = auth.uid()::text
    )
  )
  WITH CHECK (
    auth.uid()::text = user_id::text
    AND EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_participants.room_id::text
        AND r.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS "jam_playback_state_service_role_all" ON public.jam_playback_state;
DROP POLICY IF EXISTS "Active jam members read playback state" ON public.jam_playback_state;
DROP POLICY IF EXISTS "Host updates jam playback state" ON public.jam_playback_state;

CREATE POLICY "jam_playback_state_service_role_all"
  ON public.jam_playback_state
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Active jam members read playback state"
  ON public.jam_playback_state
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_playback_state.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = jam_playback_state.room_id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  );

CREATE POLICY "Host updates jam playback state"
  ON public.jam_playback_state
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_playback_state.room_id::text
        AND r.is_active = TRUE
        AND r.host_id::text = auth.uid()::text
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_playback_state.room_id::text
        AND r.is_active = TRUE
        AND r.host_id::text = auth.uid()::text
    )
  );

DROP POLICY IF EXISTS "jam_queue_service_role_all" ON public.jam_queue;
DROP POLICY IF EXISTS "Active jam members access queue" ON public.jam_queue;

CREATE POLICY "jam_queue_service_role_all"
  ON public.jam_queue
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Active jam members access queue"
  ON public.jam_queue
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_queue.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = jam_queue.room_id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  )
  WITH CHECK (
    auth.uid()::text = added_by::text
    AND EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_queue.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = jam_queue.room_id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  );

DROP POLICY IF EXISTS "jam_votes_service_role_all" ON public.jam_votes;
DROP POLICY IF EXISTS "Active jam members manage queue votes" ON public.jam_votes;

CREATE POLICY "jam_votes_service_role_all"
  ON public.jam_votes
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Active jam members manage queue votes"
  ON public.jam_votes
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.jam_queue jq
      JOIN public.jam_rooms r ON r.id::text = jq.room_id::text
      WHERE jq.id::text = jam_votes.queue_item_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = r.id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  )
  WITH CHECK (
    auth.uid()::text = user_id::text
    AND EXISTS (
      SELECT 1
      FROM public.jam_queue jq
      JOIN public.jam_rooms r ON r.id::text = jq.room_id::text
      WHERE jq.id::text = jam_votes.queue_item_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = r.id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  );

DROP POLICY IF EXISTS "jam_messages_service_role_all" ON public.jam_messages;
DROP POLICY IF EXISTS "Active jam members read and send messages" ON public.jam_messages;

CREATE POLICY "jam_messages_service_role_all"
  ON public.jam_messages
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Active jam members read and send messages"
  ON public.jam_messages
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_messages.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = jam_messages.room_id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  )
  WITH CHECK (
    auth.uid()::text = user_id::text
    AND EXISTS (
      SELECT 1 FROM public.jam_rooms r
      WHERE r.id::text = jam_messages.room_id::text
        AND r.is_active = TRUE
        AND (
          r.host_id::text = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.jam_participants jp
            WHERE jp.room_id::text = jam_messages.room_id::text
              AND jp.user_id::text = auth.uid()::text
          )
        )
    )
  );
