export type SurveyType =
  | 'longitudinal'
  | 'cross_section'
  | 'point_survey'
  | 'level_book';

export type ElevationSource =
  | 'gps'
  | 'dem'
  | 'manual'
  | 'leveling'
  | 'unavailable';

export type HeightDatum =
  | 'MSL'
  | 'EGM96'
  | 'WGS84_ELLIPSOID'
  | 'LOCAL_BENCHMARK';

export interface LevelingPointData {
  point_role?: 'BM' | 'BS' | 'IS' | 'FS' | 'CP';
  backsight_m?: number | null;
  intermediatesight_m?: number | null;
  foresight_m?: number | null;
  height_of_instrument_m?: number | null;
  reduced_level_m?: number | null;
  rise_m?: number | null;
  fall_m?: number | null;
  is_change_point?: boolean;
}

export interface SurveyPlotConfig {
  profile_title?: string | null;
  horizontal_grid_m?: number | null;
  vertical_grid_m?: number | null;
  min_distance_m?: number | null;
  max_distance_m?: number | null;
  min_elevation_m?: number | null;
  max_elevation_m?: number | null;
  show_station_labels?: boolean;
  show_elevation_labels?: boolean;
  leveling_method?: 'hi' | 'rise_fall';
  benchmark_rl_m?: number | null;
}

export interface SurveyPoint {
  id: string;
  survey_id: string;
  point_order?: number;
  station_number: string;
  point_name?: string | null;
  latitude: number;
  longitude: number;
  /** Null when elevation could not be obtained and user marked it unavailable */
  elevation: number | null;
  source: ElevationSource;
  accuracy_meters?: number | null;
  dem_source?: string | null;
  distance_from_prev_m: number;
  cumulative_distance_m: number;
  rise_fall_m?: number | null;
  notes?: string | null;
  photo_uri?: string | null;
  timestamp: string;
  updated_at?: string;

  // Differential Leveling specific fields (when survey_type === 'level_book' or source === 'leveling')
  leveling_data?: LevelingPointData | null;
}

export interface ElevationSurvey {
  id: string;
  user_id: string | null;
  name: string;
  description?: string | null;
  survey_type: SurveyType;
  datum: HeightDatum;
  benchmark_info?: string | null;
  horizontal_scale: string; // e.g. "1:1000"
  vertical_scale: string; // e.g. "1:100"
  vertical_exaggeration: number; // e.g. 10
  units: 'metric' | 'imperial';
  plot_config?: SurveyPlotConfig | null;
  status: 'active' | 'archived';
  created_at: string;
  updated_at: string;
  is_deleted?: boolean;
}

export interface SyncElevationPayload {
  client_timestamp: string;
  surveys: ElevationSurvey[];
  points: SurveyPoint[];
}

export interface SyncElevationResult {
  synced_surveys_count: number;
  synced_points_count: number;
  server_timestamp: string;
  surveys: ElevationSurvey[];
  points: SurveyPoint[];
}
