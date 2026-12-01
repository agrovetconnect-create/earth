import crypto from 'node:crypto';
import { elevationSurveyRepository } from '../repositories/elevation-survey.repository.js';
import type {
  ElevationSource,
  ElevationSurvey,
  HeightDatum,
  SurveyPoint,
  SurveyType,
  SyncElevationPayload,
  SyncElevationResult,
} from '../types/elevation-survey.types.js';
import {
  calculateVerticalExaggeration,
  recalculateSurveyPoints,
  reorderSurveyPoints,
} from '../utils/elevation-math.js';
import { nowIso } from '../utils/time.js';

const VALID_SURVEY_TYPES = new Set<SurveyType>([
  'longitudinal',
  'cross_section',
  'point_survey',
  'level_book',
]);

const VALID_SOURCES = new Set<ElevationSource>([
  'gps',
  'dem',
  'manual',
  'leveling',
  'unavailable',
]);

const VALID_DATUMS = new Set<HeightDatum>([
  'MSL',
  'EGM96',
  'WGS84_ELLIPSOID',
  'LOCAL_BENCHMARK',
]);

export class ElevationSurveyValidationError extends Error {
  status = 400;
  code = 'VALIDATION_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'ElevationSurveyValidationError';
  }
}

export class ElevationSurveyService {
  async listSurveys(userId: string): Promise<ElevationSurvey[]> {
    return elevationSurveyRepository.listSurveysForUser(userId);
  }

  async getSurvey(userId: string, surveyId: string): Promise<ElevationSurvey | null> {
    return elevationSurveyRepository.getSurveyById(userId, surveyId);
  }

  async createSurvey(userId: string, input: Partial<ElevationSurvey>): Promise<ElevationSurvey> {
    if (!input.name || !input.name.trim()) {
      throw new ElevationSurveyValidationError('Survey name is required.');
    }
    const surveyType: SurveyType =
      input.survey_type && VALID_SURVEY_TYPES.has(input.survey_type)
        ? input.survey_type
        : 'longitudinal';
    const datum: HeightDatum =
      input.datum && VALID_DATUMS.has(input.datum) ? input.datum : 'MSL';
    const horizontalScale = input.horizontal_scale?.trim() || '1:1000';
    const verticalScale = input.vertical_scale?.trim() || '1:100';
    const ve =
      input.vertical_exaggeration != null && Number.isFinite(input.vertical_exaggeration)
        ? input.vertical_exaggeration
        : calculateVerticalExaggeration(horizontalScale, verticalScale);

    const survey: ElevationSurvey = {
      id: input.id || crypto.randomUUID(),
      user_id: userId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      survey_type: surveyType,
      datum,
      benchmark_info: input.benchmark_info?.trim() || null,
      horizontal_scale: horizontalScale,
      vertical_scale: verticalScale,
      vertical_exaggeration: ve,
      units: input.units === 'imperial' ? 'imperial' : 'metric',
      plot_config: input.plot_config ?? null,
      status: input.status === 'archived' ? 'archived' : 'active',
      created_at: input.created_at || nowIso(),
      updated_at: input.updated_at || nowIso(),
      is_deleted: false,
    };
    return elevationSurveyRepository.upsertSurvey(survey);
  }

  async updateSurvey(
    userId: string,
    surveyId: string,
    updates: Partial<ElevationSurvey>
  ): Promise<ElevationSurvey | null> {
    const existing = await elevationSurveyRepository.getSurveyById(userId, surveyId);
    if (!existing) return null;

    const horizontalScale = updates.horizontal_scale?.trim() || existing.horizontal_scale;
    const verticalScale = updates.vertical_scale?.trim() || existing.vertical_scale;
    const ve =
      updates.vertical_exaggeration != null && Number.isFinite(updates.vertical_exaggeration)
        ? updates.vertical_exaggeration
        : calculateVerticalExaggeration(horizontalScale, verticalScale);

    const merged: ElevationSurvey = {
      ...existing,
      ...updates,
      id: existing.id,
      user_id: userId,
      horizontal_scale: horizontalScale,
      vertical_scale: verticalScale,
      vertical_exaggeration: ve,
      updated_at: nowIso(),
    };
    return elevationSurveyRepository.upsertSurvey(merged);
  }

  async deleteSurvey(userId: string, surveyId: string): Promise<boolean> {
    return elevationSurveyRepository.deleteSurvey(userId, surveyId);
  }

  async listPoints(userId: string, surveyId: string): Promise<SurveyPoint[]> {
    const raw = await elevationSurveyRepository.listPointsForSurvey(userId, surveyId);
    return recalculateSurveyPoints(raw);
  }

  private validateCoordinates(latitude: number | undefined, longitude: number | undefined): {
    lat: number;
    lon: number;
  } {
    const lat = latitude ?? 0;
    const lon = longitude ?? 0;
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      throw new ElevationSurveyValidationError('Latitude must be between -90 and 90.');
    }
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
      throw new ElevationSurveyValidationError('Longitude must be between -180 and 180.');
    }
    return { lat, lon };
  }

  async createPoint(userId: string, input: Partial<SurveyPoint>): Promise<SurveyPoint[]> {
    if (!input.survey_id) {
      throw new ElevationSurveyValidationError('Survey ID is required.');
    }
    const survey = await elevationSurveyRepository.getSurveyById(userId, input.survey_id);
    if (!survey) {
      throw new ElevationSurveyValidationError('Target survey not found or unauthorized.');
    }

    const { lat, lon } = this.validateCoordinates(input.latitude, input.longitude);

    let elevation: number | null = null;
    if (input.elevation !== undefined && input.elevation !== null) {
      if (typeof input.elevation !== 'number' || !Number.isFinite(input.elevation)) {
        throw new ElevationSurveyValidationError('Elevation must be a valid finite number or null.');
      }
      elevation = input.elevation;
    }

    const source: ElevationSource =
      input.source && VALID_SOURCES.has(input.source)
        ? input.source
        : elevation === null
        ? 'unavailable'
        : 'gps';

    const existingPoints = await elevationSurveyRepository.listPointsForSurvey(userId, input.survey_id);
    const point: SurveyPoint = {
      id: input.id || crypto.randomUUID(),
      survey_id: input.survey_id,
      point_order: input.point_order ?? existingPoints.length + 1,
      station_number: input.station_number || `STN-${String(existingPoints.length + 1).padStart(3, '0')}`,
      point_name: input.point_name?.trim() || null,
      latitude: lat,
      longitude: lon,
      elevation,
      source,
      accuracy_meters: input.accuracy_meters ?? null,
      dem_source: input.dem_source ?? null,
      distance_from_prev_m: input.distance_from_prev_m ?? 0,
      cumulative_distance_m: input.cumulative_distance_m ?? 0,
      rise_fall_m: input.rise_fall_m ?? null,
      notes: input.notes?.trim() || null,
      photo_uri: input.photo_uri || null,
      timestamp: input.timestamp || nowIso(),
      updated_at: nowIso(),
      leveling_data: input.leveling_data || null,
    };

    await elevationSurveyRepository.upsertPoint(userId, point);
    const all = await elevationSurveyRepository.listPointsForSurvey(userId, input.survey_id);
    const recalculated = recalculateSurveyPoints(all);
    for (const p of recalculated) {
      await elevationSurveyRepository.upsertPoint(userId, p);
    }
    return recalculated;
  }

  async updatePoint(
    userId: string,
    pointId: string,
    updates: Partial<SurveyPoint>
  ): Promise<SurveyPoint[] | null> {
    const existing = await elevationSurveyRepository.getPointById(userId, pointId);
    if (!existing) return null;

    const { lat, lon } = this.validateCoordinates(
      updates.latitude ?? existing.latitude,
      updates.longitude ?? existing.longitude
    );

    let nextElevation: number | null = existing.elevation;
    if (updates.elevation !== undefined) {
      if (updates.elevation === null) {
        nextElevation = null;
      } else if (typeof updates.elevation === 'number' && Number.isFinite(updates.elevation)) {
        nextElevation = updates.elevation;
      } else {
        throw new ElevationSurveyValidationError('Elevation must be a finite number or null.');
      }
    }

    const updatedPoint: SurveyPoint = {
      ...existing,
      ...updates,
      id: existing.id,
      survey_id: existing.survey_id,
      latitude: lat,
      longitude: lon,
      elevation: nextElevation,
      updated_at: nowIso(),
    };

    await elevationSurveyRepository.upsertPoint(userId, updatedPoint);
    const all = await elevationSurveyRepository.listPointsForSurvey(userId, existing.survey_id);
    const recalculated = recalculateSurveyPoints(all);
    for (const p of recalculated) {
      await elevationSurveyRepository.upsertPoint(userId, p);
    }
    return recalculated;
  }

  async reorderPoints(
    userId: string,
    surveyId: string,
    fromIndex: number,
    toIndex: number
  ): Promise<SurveyPoint[] | null> {
    const survey = await elevationSurveyRepository.getSurveyById(userId, surveyId);
    if (!survey) return null;
    const all = await elevationSurveyRepository.listPointsForSurvey(userId, surveyId);
    const reordered = reorderSurveyPoints(all, fromIndex, toIndex);
    for (const p of reordered) {
      await elevationSurveyRepository.upsertPoint(userId, p);
    }
    return reordered;
  }

  async deletePoint(userId: string, pointId: string, surveyId: string): Promise<SurveyPoint[]> {
    await elevationSurveyRepository.deletePoint(userId, pointId);
    const all = await elevationSurveyRepository.listPointsForSurvey(userId, surveyId);
    const recalculated = recalculateSurveyPoints(all);
    for (const p of recalculated) {
      await elevationSurveyRepository.upsertPoint(userId, p);
    }
    return recalculated;
  }

  async syncBatch(userId: string, payload: SyncElevationPayload): Promise<SyncElevationResult> {
    const surveys = Array.isArray(payload?.surveys) ? payload.surveys : [];
    const points = Array.isArray(payload?.points) ? payload.points : [];
    return elevationSurveyRepository.syncBatch(userId, surveys, points);
  }
}

export const elevationSurveyService = new ElevationSurveyService();
