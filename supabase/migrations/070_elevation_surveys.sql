-- Migration 070: Elevation Survey & Terrain Profile Service
-- Adds isolated tables for elevation surveys and survey points with RLS policies.

CREATE TABLE IF NOT EXISTS public.elevation_surveys (
  id TEXT PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  survey_type TEXT NOT NULL DEFAULT 'longitudinal',
  datum TEXT NOT NULL DEFAULT 'MSL',
  benchmark_info TEXT,
  horizontal_scale TEXT NOT NULL DEFAULT '1:1000',
  vertical_scale TEXT NOT NULL DEFAULT '1:100',
  vertical_exaggeration NUMERIC NOT NULL DEFAULT 10,
  units TEXT NOT NULL DEFAULT 'metric',
  plot_config JSONB,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.elevation_survey_points (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL REFERENCES public.elevation_surveys(id) ON DELETE CASCADE,
  point_order INTEGER NOT NULL DEFAULT 0,
  station_number TEXT NOT NULL,
  point_name TEXT,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  elevation DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT 'gps',
  accuracy_meters DOUBLE PRECISION,
  dem_source TEXT,
  distance_from_prev_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  cumulative_distance_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  rise_fall_m DOUBLE PRECISION,
  notes TEXT,
  photo_uri TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  leveling_data JSONB
);

CREATE INDEX IF NOT EXISTS idx_elevation_surveys_user_id ON public.elevation_surveys(user_id);
CREATE INDEX IF NOT EXISTS idx_elevation_survey_points_survey_id ON public.elevation_survey_points(survey_id, point_order);

ALTER TABLE public.elevation_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elevation_survey_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own elevation surveys" ON public.elevation_surveys;
CREATE POLICY "Users can manage their own elevation surveys"
  ON public.elevation_surveys
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage their own survey points" ON public.elevation_survey_points;
CREATE POLICY "Users can manage their own survey points"
  ON public.elevation_survey_points
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.elevation_surveys s
      WHERE s.id = elevation_survey_points.survey_id AND s.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.elevation_surveys s
      WHERE s.id = elevation_survey_points.survey_id AND s.user_id = auth.uid()
    )
  );
