-- Migration 060: Mining & Geological Field Tools
-- Independent schema for private field engineering and geological measurement workspaces.
-- Completely isolated from public observation streams, passports, and public maps.

CREATE TABLE IF NOT EXISTS public.field_tool_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE NULL,
  name text NOT NULL,
  description text NULL,
  project_type text NOT NULL DEFAULT 'general',
  location_name text NULL,
  latitude double precision NULL,
  longitude double precision NULL,
  units text NOT NULL DEFAULT 'metric',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.field_tool_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid REFERENCES public.field_tool_projects(id) ON DELETE CASCADE NOT NULL,
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE NULL,
  record_type text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false
);

-- Constraints
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'field_tool_projects_status_check'
      AND conrelid = 'public.field_tool_projects'::regclass
  ) THEN
    ALTER TABLE public.field_tool_projects
      ADD CONSTRAINT field_tool_projects_status_check
      CHECK (status IN ('active', 'archived'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'field_tool_projects_units_check'
      AND conrelid = 'public.field_tool_projects'::regclass
  ) THEN
    ALTER TABLE public.field_tool_projects
      ADD CONSTRAINT field_tool_projects_units_check
      CHECK (units IN ('metric', 'imperial'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'field_tool_records_type_check'
      AND conrelid = 'public.field_tool_records'::regclass
  ) THEN
    ALTER TABLE public.field_tool_records
      ADD CONSTRAINT field_tool_records_type_check
      CHECK (record_type IN (
        'underground_mapping',
        'compass_measurement',
        'rock_mass',
        'ground_condition',
        'drillhole',
        'stereonet',
        'general'
      ));
  END IF;
END $$;

-- Indexes for efficient private queries and sync
CREATE INDEX IF NOT EXISTS idx_field_tool_projects_user_id
  ON public.field_tool_projects(user_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_field_tool_projects_updated_at
  ON public.field_tool_projects(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_field_tool_records_project_id
  ON public.field_tool_records(project_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_field_tool_records_user_id
  ON public.field_tool_records(user_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_field_tool_records_type
  ON public.field_tool_records(record_type);

CREATE INDEX IF NOT EXISTS idx_field_tool_records_updated_at
  ON public.field_tool_records(updated_at DESC);

-- Row Level Security: strictly private, never exposed to public or anon roles
ALTER TABLE public.field_tool_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_tool_records ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'field_tool_projects'
      AND policyname = 'field_tool_projects_owner_all'
  ) THEN
    CREATE POLICY field_tool_projects_owner_all ON public.field_tool_projects
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'field_tool_records'
      AND policyname = 'field_tool_records_owner_all'
  ) THEN
    CREATE POLICY field_tool_records_owner_all ON public.field_tool_records
      FOR ALL
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;
