/**
 * Mining & Geological Field Tools Types.
 *
 * Dedicated data structures for field engineering and geological measurement workspaces:
 * - Underground mapping
 * - Geological compass & structural data
 * - Stereonet configurations and plotting
 * - Rock mass characterization (RMR / Q / GSI)
 * - Ground condition & geotechnical hazard observations
 * - Drillhole and core logging
 * - Projects, offline synchronization, and reporting
 *
 * Completely isolated from public observation streams, passports, and public maps.
 */

export type ProjectStatus = 'active' | 'archived';
export type ProjectUnits = 'metric' | 'imperial';

export type ProjectType =
  | 'underground_mapping'
  | 'geological_survey'
  | 'structural_geology'
  | 'drillhole_logging'
  | 'geotechnical'
  | 'mineral_exploration'
  | 'general';

export interface FieldToolProject {
  id: string;
  user_id: string | null;
  name: string;
  description: string | null;
  project_type: ProjectType;
  location_name: string | null;
  latitude: number | null;
  longitude: number | null;
  units: ProjectUnits;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
  is_deleted?: boolean;
  local_only?: boolean;
}

export type FieldToolRecordType =
  | 'underground_mapping'
  | 'compass_measurement'
  | 'rock_mass'
  | 'ground_condition'
  | 'drillhole'
  | 'stereonet'
  | 'general';

export interface RecordPhoto {
  id?: string;
  uri: string;
  fileName: string;
  caption?: string;
  base64?: string;
  timestamp?: string;
}

export interface UndergroundMappingData {
  mine_name: string;
  level: string;
  tunnel_drive: string;
  station_chainage: string;
  feature_type:
    | 'fault'
    | 'joint'
    | 'vein'
    | 'lithology'
    | 'contact'
    | 'shear_zone'
    | 'alteration'
    | 'other';
  lithology: string;
  strike?: number | null;
  dip?: number | null;
  dip_direction?: number | null;
  description: string;
  structural_notes?: string;
  notes?: string;
  local_x?: number | null;
  local_y?: number | null;
  local_z?: number | null;
}

export type CompassMeasurementType =
  | 'bedding'
  | 'foliation'
  | 'joint'
  | 'fault'
  | 'vein'
  | 'lineation'
  | 'geological_contact'
  | 'cleavage'
  | 'other';

export interface CompassMeasurementData {
  strike: number;
  dip: number;
  dip_direction: number;
  measurement_type: CompassMeasurementType;
  measurement_method: 'sensor' | 'manual';
  confidence: 'high' | 'moderate' | 'low';
  trend?: number | null;
  plunge?: number | null;
  notes?: string;
  location_name?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface StereonetMeasurementItem {
  id: string;
  label: string;
  strike: number;
  dip: number;
  dip_direction: number;
  measurement_type: CompassMeasurementType;
  color?: string;
  selected?: boolean;
}

export interface StereonetConfigData {
  projection: 'equal_area_schmidt' | 'equal_angle_wulff';
  hemisphere: 'lower';
  title: string;
  plot_mode: 'planes_and_poles' | 'great_circles_only' | 'poles_only';
  measurements: StereonetMeasurementItem[];
  notes?: string;
}

export interface RockMassData {
  lithology: string;
  ucs_strength: 'R0' | 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6';
  ucs_estimate_mpa?: number | null;
  discontinuity_spacing_m: number;
  discontinuity_persistence: 'very_low' | 'low' | 'medium' | 'high' | 'very_high';
  roughness: 'rough' | 'smooth' | 'slickensided' | 'undulating';
  aperture_mm: number;
  infilling: 'none' | 'hard' | 'soft';
  weathering: 'unweathered' | 'slightly' | 'moderately' | 'highly' | 'completely';
  groundwater: 'dry' | 'damp' | 'wet' | 'dripping' | 'flowing';
  rqd_percent: number;
  calculated_rmr?: number | null;
  calculated_q?: number | null;
  calculated_gsi?: number | null;
  rock_mass_class?: string | null;
  station_or_location?: string;
  description?: string;
  notes?: string;
}

export type GroundConditionCategory =
  | 'loose_blocks'
  | 'rockfall_evidence'
  | 'cracking'
  | 'fractured_rock'
  | 'water_inflow'
  | 'deterioration'
  | 'faulted_zone'
  | 'support_condition'
  | 'other';

export type GroundConditionSeverity = 'low' | 'medium' | 'high' | 'critical';
export type GroundConditionStatus = 'draft' | 'recorded' | 'reviewed' | 'resolved' | 'archived';

export interface GroundConditionData {
  category: GroundConditionCategory;
  severity: GroundConditionSeverity;
  status: GroundConditionStatus;
  site_location: string;
  level_chainage?: string;
  description: string;
  follow_up_notes?: string;
  resolved_at?: string | null;
  notes?: string;
}

export interface DrillholeInterval {
  id: string;
  from_depth: number;
  to_depth: number;
  lithology: string;
  mineralization?: string;
  alteration?: string;
  weathering?: string;
  recovery_percent: number;
  rqd_percent: number;
  sample_id?: string | null;
  sample_from?: number | null;
  sample_to?: number | null;
  notes?: string;
}

export interface DrillholeData {
  drillhole_id: string;
  hole_type:
    | 'diamond_core'
    | 'rc_percussion'
    | 'rotary_air_blast'
    | 'sonic'
    | 'geotechnical'
    | 'other';
  collar_elevation?: number | null;
  collar_azimuth?: number | null;
  collar_dip?: number | null;
  total_depth: number;
  latitude?: number | null;
  longitude?: number | null;
  intervals: DrillholeInterval[];
  notes?: string;
}

export interface FieldToolRecord {
  id: string;
  project_id: string;
  user_id: string | null;
  record_type: FieldToolRecordType;
  data:
    | UndergroundMappingData
    | CompassMeasurementData
    | StereonetConfigData
    | RockMassData
    | GroundConditionData
    | DrillholeData
    | Record<string, unknown>;
  photos: RecordPhoto[];
  created_at: string;
  updated_at: string;
  is_deleted?: boolean;
  local_only?: boolean;
}

export interface SyncFieldToolsPayload {
  projects: FieldToolProject[];
  records: FieldToolRecord[];
  client_timestamp: string;
}

export interface SyncFieldToolsResult {
  synced_projects_count: number;
  synced_records_count: number;
  server_timestamp: string;
  projects: FieldToolProject[];
  records: FieldToolRecord[];
}
