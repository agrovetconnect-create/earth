import { Router } from 'express';
import {
  listProjectsHandler,
  getProjectHandler,
  createProjectHandler,
  updateProjectHandler,
  deleteProjectHandler,
  listRecordsHandler,
  getRecordHandler,
  createRecordHandler,
  updateRecordHandler,
  deleteRecordHandler,
  syncBatchHandler,
} from '../controllers/field-tools.controller.js';
import { requireUser } from '../utils/user-auth.js';

export const fieldToolsRouter = Router();

/**
 * Mining & Geological Field Tools Routes.
 * All endpoints enforce `requireUser` to guarantee strict privacy and ownership.
 * Guest users work entirely offline locally without ever hitting these endpoints.
 */

fieldToolsRouter.get('/api/field-tools/projects', requireUser, listProjectsHandler);
fieldToolsRouter.post('/api/field-tools/projects', requireUser, createProjectHandler);
fieldToolsRouter.get('/api/field-tools/projects/:id', requireUser, getProjectHandler);
fieldToolsRouter.patch('/api/field-tools/projects/:id', requireUser, updateProjectHandler);
fieldToolsRouter.delete('/api/field-tools/projects/:id', requireUser, deleteProjectHandler);

fieldToolsRouter.get('/api/field-tools/records', requireUser, listRecordsHandler);
fieldToolsRouter.post('/api/field-tools/records', requireUser, createRecordHandler);
fieldToolsRouter.get('/api/field-tools/records/:id', requireUser, getRecordHandler);
fieldToolsRouter.patch('/api/field-tools/records/:id', requireUser, updateRecordHandler);
fieldToolsRouter.delete('/api/field-tools/records/:id', requireUser, deleteRecordHandler);

fieldToolsRouter.post('/api/field-tools/sync', requireUser, syncBatchHandler);
