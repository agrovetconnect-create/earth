import { fieldToolsRepository } from '../repositories/field-tools.repository.js';
import { nowIso } from '../utils/time.js';
export class FieldToolsValidationError extends Error {
    status = 400;
    code = 'VALIDATION_ERROR';
    constructor(message) {
        super(message);
        this.name = 'FieldToolsValidationError';
    }
}
export class FieldToolsService {
    /**
     * Geological calculation helpers:
     * Bieniawski (1989) RMR Basic calculation from field parameters.
     */
    calculateRMRBasic(data) {
        let score = 0;
        // 1. Intact rock strength (UCS)
        const ucsMap = {
            R0: 1, // Extremely weak (< 1 MPa)
            R1: 2, // Very weak (1-5 MPa)
            R2: 4, // Weak (5-25 MPa)
            R3: 7, // Medium strong (25-50 MPa)
            R4: 12, // Strong (50-100 MPa)
            R5: 15, // Very strong (100-250 MPa)
            R6: 15, // Extremely strong (> 250 MPa)
        };
        score += ucsMap[data.ucs_strength || 'R3'] ?? 7;
        // 2. RQD rating
        const rqd = Math.max(0, Math.min(100, data.rqd_percent ?? 50));
        if (rqd >= 90)
            score += 20;
        else if (rqd >= 75)
            score += 17;
        else if (rqd >= 50)
            score += 13;
        else if (rqd >= 25)
            score += 8;
        else
            score += 3;
        // 3. Discontinuity spacing (meters)
        const spacing = Math.max(0.01, data.discontinuity_spacing_m ?? 0.3);
        if (spacing > 2.0)
            score += 20;
        else if (spacing >= 0.6)
            score += 15;
        else if (spacing >= 0.2)
            score += 10;
        else if (spacing >= 0.06)
            score += 8;
        else
            score += 5;
        // 4. Condition of discontinuities (Roughness + Aperture + Weathering + Infilling)
        let conditionScore = 0;
        // Roughness
        if (data.roughness === 'rough')
            conditionScore += 5;
        else if (data.roughness === 'undulating')
            conditionScore += 4;
        else if (data.roughness === 'smooth')
            conditionScore += 2;
        else
            conditionScore += 0; // slickensided
        // Aperture
        const aperture = data.aperture_mm ?? 1.0;
        if (aperture <= 0.1)
            conditionScore += 5;
        else if (aperture <= 1.0)
            conditionScore += 4;
        else if (aperture <= 5.0)
            conditionScore += 1;
        else
            conditionScore += 0;
        // Weathering
        if (data.weathering === 'unweathered')
            conditionScore += 6;
        else if (data.weathering === 'slightly')
            conditionScore += 5;
        else if (data.weathering === 'moderately')
            conditionScore += 3;
        else if (data.weathering === 'highly')
            conditionScore += 1;
        else
            conditionScore += 0;
        // Infilling
        if (data.infilling === 'none')
            conditionScore += 6;
        else if (data.infilling === 'hard')
            conditionScore += 3;
        else
            conditionScore += 0; // soft
        score += Math.min(30, conditionScore);
        // 5. Groundwater condition
        const gwMap = {
            dry: 15,
            damp: 10,
            wet: 7,
            dripping: 4,
            flowing: 0,
        };
        score += gwMap[data.groundwater || 'dry'] ?? 10;
        const rmr = Math.min(100, Math.max(0, score));
        let rockClass = 'Class III — Fair Rock';
        if (rmr >= 81)
            rockClass = 'Class I — Very Good Rock';
        else if (rmr >= 61)
            rockClass = 'Class II — Good Rock';
        else if (rmr >= 41)
            rockClass = 'Class III — Fair Rock';
        else if (rmr >= 21)
            rockClass = 'Class IV — Poor Rock';
        else
            rockClass = 'Class V — Very Poor Rock';
        return { rmr, rockClass };
    }
    /**
     * Barton's Q-System rough field estimator:
     * Q = (RQD / Jn) * (Jr / Ja) * (Jw / SRF)
     */
    calculateQEstimate(data) {
        const rqd = Math.max(10, Math.min(100, data.rqd_percent ?? 50));
        const jn = 9; // average 3 joint sets
        let jr = 2; // smooth undulating
        if (data.roughness === 'rough')
            jr = 3;
        else if (data.roughness === 'slickensided')
            jr = 0.5;
        let ja = 2; // slightly altered walls
        if (data.infilling === 'soft')
            ja = 4;
        else if (data.infilling === 'none')
            ja = 1;
        let jw = 1.0; // dry
        if (data.groundwater === 'wet')
            jw = 0.66;
        else if (data.groundwater === 'flowing')
            jw = 0.33;
        const srf = 2.5; // medium stress / competent rock
        const q = (rqd / jn) * (jr / ja) * (jw / srf);
        return Math.round(q * 100) / 100;
    }
    /**
     * Stereonet conversion:
     * Converts strike (0-360) and dip (0-90) into pole trend and plunge on lower hemisphere.
     */
    calculatePlanePole(strike, dip, dipDirection) {
        const normStrike = ((strike % 360) + 360) % 360;
        const normDip = Math.max(0, Math.min(90, dip));
        const computedDipDir = dipDirection != null
            ? ((dipDirection % 360) + 360) % 360
            : (normStrike + 90) % 360;
        const poleTrend = (computedDipDir + 180) % 360;
        const polePlunge = 90 - normDip;
        return { poleTrend, polePlunge };
    }
    /**
     * Equal-area (Schmidt) lower hemisphere stereonet projection point:
     * Normalized coordinates (x, y) where x,y are in range [-1, 1].
     */
    projectToSchmidt(trendDeg, plungeDeg) {
        const normTrend = ((trendDeg % 360) + 360) % 360;
        const normPlunge = Math.max(0, Math.min(90, plungeDeg));
        const trendRad = (normTrend * Math.PI) / 180;
        const r = Math.SQRT2 * Math.sin(((90 - normPlunge) * Math.PI) / 360);
        const x = r * Math.sin(trendRad);
        const y = r * Math.cos(trendRad);
        return { x, y };
    }
    // --- Validation Methods ---
    validateCompassMeasurement(data) {
        if (typeof data.strike !== 'number' || data.strike < 0 || data.strike > 360) {
            throw new FieldToolsValidationError('Strike angle must be a number between 0° and 360°.');
        }
        if (typeof data.dip !== 'number' || data.dip < 0 || data.dip > 90) {
            throw new FieldToolsValidationError('Dip angle must be a number between 0° and 90°.');
        }
        if (data.dip_direction != null &&
            (typeof data.dip_direction !== 'number' || data.dip_direction < 0 || data.dip_direction > 360)) {
            throw new FieldToolsValidationError('Dip direction must be between 0° and 360°.');
        }
    }
    validateDrillholeData(data) {
        if (!data.drillhole_id || !data.drillhole_id.trim()) {
            throw new FieldToolsValidationError('Drillhole identifier is required.');
        }
        if (data.total_depth != null && data.total_depth <= 0) {
            throw new FieldToolsValidationError('Total depth must be greater than zero.');
        }
        if (Array.isArray(data.intervals)) {
            for (let i = 0; i < data.intervals.length; i++) {
                const int = data.intervals[i];
                if (typeof int.from_depth !== 'number' || typeof int.to_depth !== 'number') {
                    throw new FieldToolsValidationError(`Interval ${i + 1} must specify valid depth numbers.`);
                }
                if (int.from_depth < 0) {
                    throw new FieldToolsValidationError(`Interval ${i + 1} from-depth cannot be negative.`);
                }
                if (int.to_depth <= int.from_depth) {
                    throw new FieldToolsValidationError(`Interval ${i + 1} from-depth (${int.from_depth}m) must be strictly less than to-depth (${int.to_depth}m).`);
                }
                if (int.recovery_percent < 0 || int.recovery_percent > 100) {
                    throw new FieldToolsValidationError(`Interval ${i + 1} recovery must be between 0% and 100%.`);
                }
                if (int.rqd_percent < 0 || int.rqd_percent > 100) {
                    throw new FieldToolsValidationError(`Interval ${i + 1} RQD must be between 0% and 100%.`);
                }
                if (int.sample_from != null && int.sample_to != null) {
                    if (int.sample_from < int.from_depth || int.sample_to > int.to_depth) {
                        throw new FieldToolsValidationError(`Sample interval in #${i + 1} must fall within interval depths.`);
                    }
                }
            }
        }
    }
    // --- CRUD Project Operations ---
    async listProjects(userId) {
        return fieldToolsRepository.listProjectsForUser(userId);
    }
    async getProject(userId, projectId) {
        return fieldToolsRepository.getProjectById(userId, projectId);
    }
    async createProject(userId, input) {
        if (!input.name || !input.name.trim()) {
            throw new FieldToolsValidationError('Project name is required.');
        }
        const project = {
            id: input.id || crypto.randomUUID(),
            user_id: userId,
            name: input.name.trim(),
            description: input.description?.trim() || null,
            project_type: input.project_type || 'general',
            location_name: input.location_name?.trim() || null,
            latitude: input.latitude ?? null,
            longitude: input.longitude ?? null,
            units: input.units || 'metric',
            status: input.status || 'active',
            created_at: input.created_at || nowIso(),
            updated_at: input.updated_at || nowIso(),
            is_deleted: false,
        };
        return fieldToolsRepository.upsertProject(project);
    }
    async updateProject(userId, projectId, updates) {
        const existing = await fieldToolsRepository.getProjectById(userId, projectId);
        if (!existing)
            return null;
        const merged = {
            ...existing,
            ...updates,
            id: existing.id,
            user_id: userId,
            updated_at: nowIso(),
        };
        return fieldToolsRepository.upsertProject(merged);
    }
    async deleteProject(userId, projectId) {
        return fieldToolsRepository.deleteProject(userId, projectId);
    }
    // --- CRUD Record Operations ---
    async listRecords(userId, projectId, recordType) {
        return fieldToolsRepository.listRecordsForProject(userId, projectId, recordType);
    }
    async getRecord(userId, recordId) {
        return fieldToolsRepository.getRecordById(userId, recordId);
    }
    async createRecord(userId, input) {
        if (!input.project_id) {
            throw new FieldToolsValidationError('Project ID is required.');
        }
        if (!input.record_type) {
            throw new FieldToolsValidationError('Record type is required.');
        }
        // Verify project belongs to user
        const project = await fieldToolsRepository.getProjectById(userId, input.project_id);
        if (!project) {
            throw new FieldToolsValidationError('Target project not found or unauthorized.');
        }
        // Validate type-specific payloads
        if (input.record_type === 'compass_measurement') {
            this.validateCompassMeasurement(input.data || {});
        }
        else if (input.record_type === 'drillhole') {
            this.validateDrillholeData(input.data || {});
        }
        else if (input.record_type === 'rock_mass') {
            const rm = input.data || {};
            const { rmr, rockClass } = this.calculateRMRBasic(rm);
            const q = this.calculateQEstimate(rm);
            input.data = {
                ...rm,
                calculated_rmr: rmr,
                calculated_q: q,
                rock_mass_class: rockClass,
            };
        }
        const record = {
            id: input.id || crypto.randomUUID(),
            project_id: input.project_id,
            user_id: userId,
            record_type: input.record_type,
            data: input.data || {},
            photos: input.photos || [],
            created_at: input.created_at || nowIso(),
            updated_at: input.updated_at || nowIso(),
            is_deleted: false,
        };
        return fieldToolsRepository.upsertRecord(record);
    }
    async updateRecord(userId, recordId, updates) {
        const existing = await fieldToolsRepository.getRecordById(userId, recordId);
        if (!existing)
            return null;
        if (existing.record_type === 'compass_measurement' && updates.data) {
            this.validateCompassMeasurement(updates.data || {});
        }
        else if (existing.record_type === 'drillhole' && updates.data) {
            this.validateDrillholeData(updates.data || {});
        }
        else if (existing.record_type === 'rock_mass' && updates.data) {
            const rm = updates.data || {};
            const { rmr, rockClass } = this.calculateRMRBasic(rm);
            const q = this.calculateQEstimate(rm);
            updates.data = {
                ...rm,
                calculated_rmr: rmr,
                calculated_q: q,
                rock_mass_class: rockClass,
            };
        }
        const merged = {
            ...existing,
            ...updates,
            id: existing.id,
            user_id: userId,
            updated_at: nowIso(),
        };
        return fieldToolsRepository.upsertRecord(merged);
    }
    async deleteRecord(userId, recordId) {
        return fieldToolsRepository.deleteRecord(userId, recordId);
    }
    // --- Sync Batch Operation ---
    async syncBatch(userId, payload) {
        const { projects = [], records = [] } = payload;
        const result = await fieldToolsRepository.syncBatch(userId, projects, records);
        return {
            synced_projects_count: projects.length,
            synced_records_count: records.length,
            server_timestamp: nowIso(),
            projects: result.projects,
            records: result.records,
        };
    }
}
export const fieldToolsService = new FieldToolsService();
