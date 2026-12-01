import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { supabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { isDatabaseConfigured } from '../utils/admin-auth.js';
import { ServiceUnavailableError } from '../utils/service-error.js';
import { nowIso } from '../utils/time.js';
const memorySurveys = new Map();
const memoryPoints = new Map();
export class ElevationSurveyRepository {
    get ready() {
        return isDatabaseConfigured();
    }
    requireDatabase(operation) {
        if (!this.ready && env.IS_PRODUCTION) {
            throw new ServiceUnavailableError(operation, undefined, `${operation} requires a configured database. Set SUPABASE_URL and SUPABASE_SECRET_KEY and apply migration 070_elevation_surveys.sql.`);
        }
    }
    databaseFailure(operation, err) {
        logger.error('ElevationSurvey database operation failed', {
            operation,
            error: err instanceof Error ? err.message : String(err),
        });
        return new ServiceUnavailableError(operation, err);
    }
    async listSurveysForUser(userId) {
        if (!userId)
            return [];
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_surveys')
                    .select('*')
                    .eq('user_id', userId)
                    .eq('is_deleted', false)
                    .order('updated_at', { ascending: false });
                if (error)
                    throw new Error(error.message);
                return Array.isArray(data) ? data : [];
            }
            catch (err) {
                throw this.databaseFailure('list elevation surveys', err);
            }
        }
        return Array.from(memorySurveys.values())
            .filter((s) => s.user_id === userId && !s.is_deleted)
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }
    async getSurveyById(userId, surveyId) {
        if (!userId || !surveyId)
            return null;
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_surveys')
                    .select('*')
                    .eq('id', surveyId)
                    .eq('user_id', userId)
                    .eq('is_deleted', false)
                    .maybeSingle();
                if (error)
                    throw new Error(error.message);
                return data ?? null;
            }
            catch (err) {
                throw this.databaseFailure('get elevation survey', err);
            }
        }
        const s = memorySurveys.get(surveyId);
        if (!s || s.user_id !== userId || s.is_deleted)
            return null;
        return s;
    }
    async upsertSurvey(survey) {
        this.requireDatabase('upsert elevation survey');
        const now = nowIso();
        const item = {
            ...survey,
            id: survey.id || crypto.randomUUID(),
            created_at: survey.created_at || now,
            updated_at: survey.updated_at || now,
            is_deleted: Boolean(survey.is_deleted),
        };
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_surveys')
                    .upsert({
                    id: item.id,
                    user_id: item.user_id,
                    name: item.name,
                    description: item.description ?? null,
                    survey_type: item.survey_type,
                    datum: item.datum,
                    benchmark_info: item.benchmark_info ?? null,
                    horizontal_scale: item.horizontal_scale,
                    vertical_scale: item.vertical_scale,
                    vertical_exaggeration: item.vertical_exaggeration,
                    units: item.units,
                    plot_config: item.plot_config ?? null,
                    status: item.status,
                    created_at: item.created_at,
                    updated_at: item.updated_at,
                    is_deleted: item.is_deleted,
                }, { onConflict: 'id' })
                    .select('*')
                    .single();
                if (error || !data)
                    throw new Error(error?.message || 'Failed to save elevation survey');
                return data;
            }
            catch (err) {
                throw this.databaseFailure('upsert elevation survey', err);
            }
        }
        memorySurveys.set(item.id, item);
        return item;
    }
    async deleteSurvey(userId, surveyId) {
        if (!userId || !surveyId)
            return false;
        this.requireDatabase('delete elevation survey');
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_surveys')
                    .update({ is_deleted: true, updated_at: nowIso() })
                    .eq('id', surveyId)
                    .eq('user_id', userId)
                    .select('id');
                if (error)
                    throw new Error(error.message);
                return Array.isArray(data) && data.length > 0;
            }
            catch (err) {
                throw this.databaseFailure('delete elevation survey', err);
            }
        }
        const s = memorySurveys.get(surveyId);
        if (!s || s.user_id !== userId)
            return false;
        s.is_deleted = true;
        s.updated_at = nowIso();
        memorySurveys.set(surveyId, s);
        return true;
    }
    async listPointsForSurvey(userId, surveyId) {
        if (!userId || !surveyId)
            return [];
        const ownerSurvey = await this.getSurveyById(userId, surveyId);
        if (!ownerSurvey)
            return [];
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_survey_points')
                    .select('*')
                    .eq('survey_id', surveyId)
                    .order('point_order', { ascending: true })
                    .order('timestamp', { ascending: true });
                if (error)
                    throw new Error(error.message);
                return Array.isArray(data) ? data : [];
            }
            catch (err) {
                throw this.databaseFailure('list elevation survey points', err);
            }
        }
        return Array.from(memoryPoints.values())
            .filter((p) => p.survey_id === surveyId)
            .sort((a, b) => {
            const orderA = a.point_order ?? Number.MAX_SAFE_INTEGER;
            const orderB = b.point_order ?? Number.MAX_SAFE_INTEGER;
            if (orderA !== orderB)
                return orderA - orderB;
            return a.timestamp.localeCompare(b.timestamp);
        });
    }
    async getPointById(userId, pointId) {
        if (!userId || !pointId)
            return null;
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_survey_points')
                    .select('*')
                    .eq('id', pointId)
                    .maybeSingle();
                if (error)
                    throw new Error(error.message);
                if (!data)
                    return null;
                const survey = await this.getSurveyById(userId, data.survey_id);
                return survey ? data : null;
            }
            catch (err) {
                throw this.databaseFailure('get elevation survey point', err);
            }
        }
        const pt = memoryPoints.get(pointId);
        if (!pt)
            return null;
        const survey = await this.getSurveyById(userId, pt.survey_id);
        return survey ? pt : null;
    }
    async upsertPoint(userId, point) {
        this.requireDatabase('upsert elevation survey point');
        const survey = await this.getSurveyById(userId, point.survey_id);
        if (!survey) {
            throw new Error('Survey not found or unauthorized.');
        }
        const item = {
            ...point,
            id: point.id || crypto.randomUUID(),
            point_order: point.point_order ?? 0,
            timestamp: point.timestamp || nowIso(),
            updated_at: point.updated_at || nowIso(),
        };
        if (this.ready) {
            try {
                const { data, error } = await supabase.from('elevation_survey_points')
                    .upsert({
                    id: item.id,
                    survey_id: item.survey_id,
                    point_order: item.point_order,
                    station_number: item.station_number,
                    point_name: item.point_name ?? null,
                    latitude: item.latitude,
                    longitude: item.longitude,
                    elevation: item.elevation,
                    source: item.source,
                    accuracy_meters: item.accuracy_meters ?? null,
                    dem_source: item.dem_source ?? null,
                    distance_from_prev_m: item.distance_from_prev_m,
                    cumulative_distance_m: item.cumulative_distance_m,
                    rise_fall_m: item.rise_fall_m ?? null,
                    notes: item.notes ?? null,
                    photo_uri: item.photo_uri ?? null,
                    timestamp: item.timestamp,
                    updated_at: item.updated_at,
                    leveling_data: item.leveling_data ?? null,
                }, { onConflict: 'id' })
                    .select('*')
                    .single();
                if (error || !data)
                    throw new Error(error?.message || 'Failed to save elevation survey point');
                return data;
            }
            catch (err) {
                throw this.databaseFailure('upsert elevation survey point', err);
            }
        }
        memoryPoints.set(item.id, item);
        return item;
    }
    async deletePoint(userId, pointId) {
        if (!userId || !pointId)
            return false;
        this.requireDatabase('delete elevation survey point');
        const existing = await this.getPointById(userId, pointId);
        if (!existing)
            return false;
        if (this.ready) {
            try {
                const { error } = await supabase.from('elevation_survey_points')
                    .delete()
                    .eq('id', pointId);
                if (error)
                    throw new Error(error.message);
                return true;
            }
            catch (err) {
                throw this.databaseFailure('delete elevation survey point', err);
            }
        }
        return memoryPoints.delete(pointId);
    }
    async syncBatch(userId, surveys, points) {
        let syncedSurveysCount = 0;
        let syncedPointsCount = 0;
        // 1. Upsert incoming client surveys (idempotent, newer updated_at wins)
        const allowedSurveyIds = new Set();
        for (const incoming of surveys) {
            if (!incoming?.id)
                continue;
            const existing = await this.getSurveyById(userId, incoming.id);
            if (!existing ||
                new Date(incoming.updated_at).getTime() >= new Date(existing.updated_at).getTime()) {
                const saved = await this.upsertSurvey({
                    ...incoming,
                    user_id: userId,
                    is_deleted: Boolean(incoming.is_deleted),
                });
                allowedSurveyIds.add(saved.id);
                syncedSurveysCount += 1;
            }
            else {
                allowedSurveyIds.add(existing.id);
            }
        }
        // Also include already-owned surveys on server so incoming points to existing surveys succeed
        const userSurveys = await this.listSurveysForUser(userId);
        for (const s of userSurveys) {
            allowedSurveyIds.add(s.id);
        }
        // 2. Upsert incoming client points belonging to this user's surveys
        const seenPointIds = new Set();
        for (const pt of points) {
            if (!pt?.id || !pt.survey_id || seenPointIds.has(pt.id))
                continue;
            if (!allowedSurveyIds.has(pt.survey_id))
                continue;
            seenPointIds.add(pt.id);
            const existingPt = await this.getPointById(userId, pt.id);
            const incomingTime = new Date(pt.updated_at || pt.timestamp || 0).getTime();
            const existingTime = existingPt
                ? new Date(existingPt.updated_at || existingPt.timestamp || 0).getTime()
                : 0;
            if (!existingPt || incomingTime >= existingTime) {
                await this.upsertPoint(userId, pt);
                syncedPointsCount += 1;
            }
        }
        // 3. Collect full synchronized dataset for this user
        const finalSurveys = await this.listSurveysForUser(userId);
        const finalPoints = [];
        for (const s of finalSurveys) {
            const pts = await this.listPointsForSurvey(userId, s.id);
            finalPoints.push(...pts);
        }
        return {
            synced_surveys_count: syncedSurveysCount,
            synced_points_count: syncedPointsCount,
            server_timestamp: nowIso(),
            surveys: finalSurveys,
            points: finalPoints,
        };
    }
    clearMemoryForTesting() {
        memorySurveys.clear();
        memoryPoints.clear();
    }
}
export const elevationSurveyRepository = new ElevationSurveyRepository();
