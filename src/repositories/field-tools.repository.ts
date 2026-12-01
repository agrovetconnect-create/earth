import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { supabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';
import { isDatabaseConfigured } from '../utils/admin-auth.js';
import { ServiceUnavailableError } from '../utils/service-error.js';
import { nowIso } from '../utils/time.js';
import type {
  FieldToolProject,
  FieldToolRecord,
} from '../types/field-tools.types.js';

const memoryProjects = new Map<string, FieldToolProject>();
const memoryRecords = new Map<string, FieldToolRecord>();

export class FieldToolsRepository {
  private get ready(): boolean {
    return isDatabaseConfigured();
  }

  private requireDatabase(operation: string): void {
    if (!this.ready && env.IS_PRODUCTION) {
      throw new ServiceUnavailableError(
        operation,
        undefined,
        `${operation} requires a configured database. Set SUPABASE_URL and SUPABASE_SECRET_KEY and apply migration 060_mining_field_tools.sql.`
      );
    }
  }

  private databaseFailure(operation: string, err: unknown): ServiceUnavailableError {
    logger.error('FieldTools database operation failed', {
      operation,
      error: err instanceof Error ? err.message : String(err),
    });
    return new ServiceUnavailableError(operation, err);
  }

  async listProjectsForUser(userId: string): Promise<FieldToolProject[]> {
    if (!userId) return [];

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_projects') as any)
          .select('*')
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .order('updated_at', { ascending: false });
        if (error) throw new Error(error.message);
        return Array.isArray(data) ? (data as FieldToolProject[]) : [];
      } catch (err) {
        throw this.databaseFailure('list projects', err);
      }
    }

    return Array.from(memoryProjects.values())
      .filter((p) => p.user_id === userId && !p.is_deleted)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async getProjectById(userId: string, projectId: string): Promise<FieldToolProject | null> {
    if (!userId || !projectId) return null;

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_projects') as any)
          .select('*')
          .eq('id', projectId)
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as FieldToolProject) ?? null;
      } catch (err) {
        throw this.databaseFailure('get project', err);
      }
    }

    const p = memoryProjects.get(projectId);
    if (!p || p.user_id !== userId || p.is_deleted) return null;
    return p;
  }

  async upsertProject(project: FieldToolProject): Promise<FieldToolProject> {
    this.requireDatabase('upsert project');
    const now = nowIso();
    const item: FieldToolProject = {
      ...project,
      id: project.id || crypto.randomUUID(),
      created_at: project.created_at || now,
      updated_at: project.updated_at || now,
      is_deleted: Boolean(project.is_deleted),
    };

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_projects') as any)
          .upsert(
            {
              id: item.id,
              user_id: item.user_id,
              name: item.name,
              description: item.description,
              project_type: item.project_type,
              location_name: item.location_name,
              latitude: item.latitude,
              longitude: item.longitude,
              units: item.units,
              status: item.status,
              created_at: item.created_at,
              updated_at: item.updated_at,
              is_deleted: item.is_deleted,
            },
            { onConflict: 'id' }
          )
          .select('*')
          .single();
        if (error || !data) throw new Error(error?.message || 'Failed to save project');
        return data as FieldToolProject;
      } catch (err) {
        throw this.databaseFailure('upsert project', err);
      }
    }

    memoryProjects.set(item.id, item);
    return item;
  }

  async deleteProject(userId: string, projectId: string): Promise<boolean> {
    if (!userId || !projectId) return false;
    this.requireDatabase('delete project');

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_projects') as any)
          .update({ is_deleted: true, updated_at: nowIso() })
          .eq('id', projectId)
          .eq('user_id', userId)
          .select('id');
        if (error) throw new Error(error.message);
        return Array.isArray(data) && data.length > 0;
      } catch (err) {
        throw this.databaseFailure('delete project', err);
      }
    }

    const p = memoryProjects.get(projectId);
    if (!p || p.user_id !== userId) return false;
    p.is_deleted = true;
    p.updated_at = nowIso();
    memoryProjects.set(projectId, p);
    return true;
  }

  async listRecordsForProject(
    userId: string,
    projectId: string,
    recordType?: string
  ): Promise<FieldToolRecord[]> {
    if (!userId || !projectId) return [];

    if (this.ready) {
      try {
        let query = (supabase.from('field_tool_records') as any)
          .select('*')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false });

        if (recordType) {
          query = query.eq('record_type', recordType);
        }

        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return Array.isArray(data) ? (data as FieldToolRecord[]) : [];
      } catch (err) {
        throw this.databaseFailure('list records', err);
      }
    }

    return Array.from(memoryRecords.values())
      .filter(
        (r) =>
          r.project_id === projectId &&
          r.user_id === userId &&
          !r.is_deleted &&
          (!recordType || r.record_type === recordType)
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async getRecordById(userId: string, recordId: string): Promise<FieldToolRecord | null> {
    if (!userId || !recordId) return null;

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_records') as any)
          .select('*')
          .eq('id', recordId)
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return (data as FieldToolRecord) ?? null;
      } catch (err) {
        throw this.databaseFailure('get record', err);
      }
    }

    const r = memoryRecords.get(recordId);
    if (!r || r.user_id !== userId || r.is_deleted) return null;
    return r;
  }

  async upsertRecord(record: FieldToolRecord): Promise<FieldToolRecord> {
    this.requireDatabase('upsert record');
    const now = nowIso();
    const item: FieldToolRecord = {
      ...record,
      id: record.id || crypto.randomUUID(),
      created_at: record.created_at || now,
      updated_at: record.updated_at || now,
      is_deleted: Boolean(record.is_deleted),
    };

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_records') as any)
          .upsert(
            {
              id: item.id,
              project_id: item.project_id,
              user_id: item.user_id,
              record_type: item.record_type,
              data: item.data,
              photos: item.photos || [],
              created_at: item.created_at,
              updated_at: item.updated_at,
              is_deleted: item.is_deleted,
            },
            { onConflict: 'id' }
          )
          .select('*')
          .single();
        if (error || !data) throw new Error(error?.message || 'Failed to save record');
        return data as FieldToolRecord;
      } catch (err) {
        throw this.databaseFailure('upsert record', err);
      }
    }

    memoryRecords.set(item.id, item);
    return item;
  }

  async deleteRecord(userId: string, recordId: string): Promise<boolean> {
    if (!userId || !recordId) return false;
    this.requireDatabase('delete record');

    if (this.ready) {
      try {
        const { data, error } = await (supabase.from('field_tool_records') as any)
          .update({ is_deleted: true, updated_at: nowIso() })
          .eq('id', recordId)
          .eq('user_id', userId)
          .select('id');
        if (error) throw new Error(error.message);
        return Array.isArray(data) && data.length > 0;
      } catch (err) {
        throw this.databaseFailure('delete record', err);
      }
    }

    const r = memoryRecords.get(recordId);
    if (!r || r.user_id !== userId) return false;
    r.is_deleted = true;
    r.updated_at = nowIso();
    memoryRecords.set(recordId, r);
    return true;
  }

  async syncBatch(
    userId: string,
    projects: FieldToolProject[],
    records: FieldToolRecord[]
  ): Promise<{ projects: FieldToolProject[]; records: FieldToolRecord[] }> {
    const syncedProjects: FieldToolProject[] = [];
    const syncedRecords: FieldToolRecord[] = [];

    // 1. Upsert incoming client projects
    for (const p of projects) {
      const existing = await this.getProjectById(userId, p.id);
      // Conflict resolution: compare updated_at
      if (!existing || new Date(p.updated_at).getTime() >= new Date(existing.updated_at).getTime()) {
        const saved = await this.upsertProject({ ...p, user_id: userId });
        syncedProjects.push(saved);
      } else {
        syncedProjects.push(existing);
      }
    }

    // 2. Upsert incoming client records
    for (const r of records) {
      const existing = await this.getRecordById(userId, r.id);
      if (!existing || new Date(r.updated_at).getTime() >= new Date(existing.updated_at).getTime()) {
        const saved = await this.upsertRecord({ ...r, user_id: userId });
        syncedRecords.push(saved);
      } else {
        syncedRecords.push(existing);
      }
    }

    // 3. Retrieve all user projects & records to return complete synced state
    const allUserProjects = await this.listProjectsForUser(userId);
    const allUserRecords: FieldToolRecord[] = [];
    for (const proj of allUserProjects) {
      const recs = await this.listRecordsForProject(userId, proj.id);
      allUserRecords.push(...recs);
    }

    return {
      projects: allUserProjects,
      records: allUserRecords,
    };
  }

  clearMemoryForTesting(): void {
    memoryProjects.clear();
    memoryRecords.clear();
  }
}

export const fieldToolsRepository = new FieldToolsRepository();
