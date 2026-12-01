import { Router } from 'express';
import {
  listSurveysHandler,
  getSurveyHandler,
  createSurveyHandler,
  updateSurveyHandler,
  deleteSurveyHandler,
  listPointsHandler,
  createPointHandler,
  updatePointHandler,
  reorderPointsHandler,
  deletePointHandler,
  syncBatchHandler,
} from '../controllers/elevation-survey.controller.js';
import { requireUser } from '../utils/user-auth.js';

export const elevationSurveyRouter = Router();

// Static/specific sub-routes MUST precede parameterized /:id routes
elevationSurveyRouter.get('/api/elevation-surveys', requireUser, listSurveysHandler);
elevationSurveyRouter.post('/api/elevation-surveys', requireUser, createSurveyHandler);
elevationSurveyRouter.post('/api/elevation-surveys/sync', requireUser, syncBatchHandler);

elevationSurveyRouter.get('/api/elevation-surveys/points', requireUser, listPointsHandler);
elevationSurveyRouter.post('/api/elevation-surveys/points', requireUser, createPointHandler);
elevationSurveyRouter.patch('/api/elevation-surveys/points/:id', requireUser, updatePointHandler);
elevationSurveyRouter.delete('/api/elevation-surveys/points/:id', requireUser, deletePointHandler);

elevationSurveyRouter.post('/api/elevation-surveys/:id/reorder', requireUser, reorderPointsHandler);
elevationSurveyRouter.get('/api/elevation-surveys/:id', requireUser, getSurveyHandler);
elevationSurveyRouter.patch('/api/elevation-surveys/:id', requireUser, updateSurveyHandler);
elevationSurveyRouter.delete('/api/elevation-surveys/:id', requireUser, deleteSurveyHandler);
