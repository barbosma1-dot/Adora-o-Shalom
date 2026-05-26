-- 1. Create tables with IF NOT EXISTS
CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  responsible_ids TEXT[]
);

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  display_name TEXT,
  email TEXT UNIQUE,
  role TEXT DEFAULT 'user',
  status TEXT DEFAULT 'pending',
  mission_id TEXT REFERENCES missions(id),
  phone TEXT,
  engagement TEXT,
  formative_level TEXT,
  full_name TEXT,
  photo_url TEXT
);

CREATE TABLE IF NOT EXISTS adoration_series (
  id TEXT PRIMARY KEY,
  mission_id TEXT REFERENCES missions(id) ON DELETE CASCADE,
  name TEXT,
  type TEXT,
  start_time TEXT,
  end_time TEXT,
  active BOOLEAN DEFAULT true,
  selected_days INTEGER[],
  weekly_participants JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS adoration_slots (
  id TEXT PRIMARY KEY,
  mission_id TEXT REFERENCES missions(id) ON DELETE CASCADE,
  series_id TEXT REFERENCES adoration_series(id) ON DELETE SET NULL,
  name TEXT,
  start_time TIMESTAMP WITH TIME ZONE NOT NULL,
  end_time TIMESTAMP WITH TIME ZONE,
  participants JSONB,
  participant_ids TEXT[],
  is_mass BOOLEAN DEFAULT false,
  is_cancelled BOOLEAN DEFAULT false,
  type TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(uid) ON DELETE CASCADE,
  title TEXT,
  body TEXT,
  type TEXT,
  is_read BOOLEAN DEFAULT false,
  link TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Setup Realtime safely
-- First, ensure the publication exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        CREATE PUBLICATION supabase_realtime;
    END IF;
END $$;

-- Then add tables to publication only if they are not already members
DO $$
DECLARE
    table_name TEXT;
    tables_to_add TEXT[] := ARRAY['missions', 'users', 'adoration_series', 'adoration_slots', 'notifications'];
BEGIN
    FOREACH table_name IN ARRAY tables_to_add
    LOOP
        IF NOT EXISTS (
            SELECT 1 
            FROM pg_publication_tables 
            WHERE pubname = 'supabase_realtime' 
            AND schemaname = 'public' 
            AND tablename = table_name
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE %I', table_name);
        END IF;
    END LOOP;
END $$;
