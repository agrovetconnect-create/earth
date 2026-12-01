import type { Response } from 'express';
import { fieldToolsService, FieldToolsValidationError } from '../services/field-tools.service.js';
import { bodyOf, fail, sendError } from '../utils/http.js';
import type { AuthenticatedUserRequest } from '../utils/user-auth.js';
import type {
  FieldToolProject,
  FieldToolRecord,
  SyncFieldToolsPayload,
} from '../types/field-tools.types.js';

export async function listProjectsHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access your field projects.');
      return;
    }
    const projects = await fieldToolsService.listProjects(req.viewer.userId);
    res.status(200).json({ data: projects });
  } catch (err) {
    sendError(res, err);
  }
}

export async function getProjectHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access this field project.');
      return;
    }
    const project = await fieldToolsService.getProject(req.viewer.userId, req.params.id);
    if (!project) {
      fail(res, 404, 'PROJECT_NOT_FOUND', 'Field project not found.');
      return;
    }
    res.status(200).json({ data: project });
  } catch (err) {
    sendError(res, err);
  }
}

export async function createProjectHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to create a field project.');
      return;
    }
    const body = bodyOf(req) as Partial<FieldToolProject>;
    const created = await fieldToolsService.createProject(req.viewer.userId, body);
    res.status(201).json({ data: created });
  } catch (err) {
    if (err instanceof FieldToolsValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function updateProjectHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to edit this field project.');
      return;
    }
    const body = bodyOf(req) as Partial<FieldToolProject>;
    const updated = await fieldToolsService.updateProject(
      req.viewer.userId,
      req.params.id,
      body
    );
    if (!updated) {
      fail(res, 404, 'PROJECT_NOT_FOUND', 'Field project not found.');
      return;
    }
    res.status(200).json({ data: updated });
  } catch (err) {
    if (err instanceof FieldToolsValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function deleteProjectHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to delete this field project.');
      return;
    }
    const deleted = await fieldToolsService.deleteProject(req.viewer.userId, req.params.id);
    if (!deleted) {
      fail(res, 404, 'PROJECT_NOT_FOUND', 'Field project not found.');
      return;
    }
    res.status(200).json({ deleted: true });
  } catch (err) {
    sendError(res, err);
  }
}

export async function listRecordsHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access field records.');
      return;
    }
    const projectId = String(req.query.projectId || '');
    if (!projectId) {
      fail(res, 400, 'PARAM_REQUIRED', 'projectId query parameter is required.');
      return;
    }
    const recordType = req.query.recordType ? String(req.query.recordType) : undefined;
    const records = await fieldToolsService.listRecords(
      req.viewer.userId,
      projectId,
      recordType
    );
    res.status(200).json({ data: records });
  } catch (err) {
    sendError(res, err);
  }
}

export async function getRecordHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to view this record.');
      return;
    }
    const record = await fieldToolsService.getRecord(req.viewer.userId, req.params.id);
    if (!record) {
      fail(res, 404, 'RECORD_NOT_FOUND', 'Field record not found.');
      return;
    }
    res.status(200).json({ data: record });
  } catch (err) {
    sendError(res, err);
  }
}

export async function createRecordHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to record field observations.');
      return;
    }
    const body = bodyOf(req) as Partial<FieldToolRecord>;
    const created = await fieldToolsService.createRecord(req.viewer.userId, body);
    res.status(201).json({ data: created });
  } catch (err) {
    if (err instanceof FieldToolsValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function updateRecordHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to edit this field record.');
      return;
    }
    const body = bodyOf(req) as Partial<FieldToolRecord>;
    const updated = await fieldToolsService.updateRecord(
      req.viewer.userId,
      req.params.id,
      body
    );
    if (!updated) {
      fail(res, 404, 'RECORD_NOT_FOUND', 'Field record not found.');
      return;
    }
    res.status(200).json({ data: updated });
  } catch (err) {
    if (err instanceof FieldToolsValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function deleteRecordHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to delete this record.');
      return;
    }
    const deleted = await fieldToolsService.deleteRecord(req.viewer.userId, req.params.id);
    if (!deleted) {
      fail(res, 404, 'RECORD_NOT_FOUND', 'Field record not found.');
      return;
    }
    res.status(200).json({ deleted: true });
  } catch (err) {
    sendError(res, err);
  }
}

export async function syncBatchHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to sync your field projects.');
      return;
    }
    const body = bodyOf(req) as unknown as SyncFieldToolsPayload;
    const result = await fieldToolsService.syncBatch(req.viewer.userId, body);
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}
