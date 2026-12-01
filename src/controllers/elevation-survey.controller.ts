import { elevationSurveyService, ElevationSurveyValidationError } from '../services/elevation-survey.service.js';
import { bodyOf, fail, sendError } from '../utils/http.js';
import type { AuthenticatedUserRequest } from '../utils/user-auth.js';
import type { ElevationSurvey, SurveyPoint, SyncElevationPayload } from '../types/elevation-survey.types.js';
import type { Response } from 'express';

export async function listSurveysHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access elevation surveys.');
      return;
    }
    const surveys = await elevationSurveyService.listSurveys(req.viewer.userId);
    res.status(200).json({ data: surveys });
  } catch (err) {
    sendError(res, err);
  }
}

export async function getSurveyHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to access this survey.');
      return;
    }
    const survey = await elevationSurveyService.getSurvey(req.viewer.userId, req.params.id);
    if (!survey) {
      fail(res, 404, 'SURVEY_NOT_FOUND', 'Elevation survey not found.');
      return;
    }
    const points = await elevationSurveyService.listPoints(req.viewer.userId, survey.id);
    res.status(200).json({ data: { survey, points } });
  } catch (err) {
    sendError(res, err);
  }
}

export async function createSurveyHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to create an elevation survey.');
      return;
    }
    const body = bodyOf(req) as Partial<ElevationSurvey>;
    const created = await elevationSurveyService.createSurvey(req.viewer.userId, body);
    res.status(201).json({ data: created });
  } catch (err) {
    if (err instanceof ElevationSurveyValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function updateSurveyHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to update this survey.');
      return;
    }
    const body = bodyOf(req) as Partial<ElevationSurvey>;
    const updated = await elevationSurveyService.updateSurvey(req.viewer.userId, req.params.id, body);
    if (!updated) {
      fail(res, 404, 'SURVEY_NOT_FOUND', 'Elevation survey not found.');
      return;
    }
    res.status(200).json({ data: updated });
  } catch (err) {
    if (err instanceof ElevationSurveyValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function deleteSurveyHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to delete this survey.');
      return;
    }
    await elevationSurveyService.deleteSurvey(req.viewer.userId, req.params.id);
    res.status(200).json({ deleted: true });
  } catch (err) {
    sendError(res, err);
  }
}

export async function listPointsHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to view survey points.');
      return;
    }
    const surveyId = req.query.surveyId as string;
    if (!surveyId) {
      fail(res, 400, 'MISSING_SURVEY_ID', 'Survey ID query parameter is required.');
      return;
    }
    const points = await elevationSurveyService.listPoints(req.viewer.userId, surveyId);
    res.status(200).json({ data: points });
  } catch (err) {
    sendError(res, err);
  }
}

export async function createPointHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to record survey points.');
      return;
    }
    const body = bodyOf(req) as Partial<SurveyPoint>;
    const points = await elevationSurveyService.createPoint(req.viewer.userId, body);
    res.status(201).json({ data: points });
  } catch (err) {
    if (err instanceof ElevationSurveyValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function updatePointHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to update survey points.');
      return;
    }
    const body = bodyOf(req) as Partial<SurveyPoint>;
    const points = await elevationSurveyService.updatePoint(req.viewer.userId, req.params.id, body);
    if (!points) {
      fail(res, 404, 'POINT_NOT_FOUND', 'Survey point not found.');
      return;
    }
    res.status(200).json({ data: points });
  } catch (err) {
    if (err instanceof ElevationSurveyValidationError) {
      fail(res, err.status, err.code, err.message);
      return;
    }
    sendError(res, err);
  }
}

export async function reorderPointsHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to reorder survey points.');
      return;
    }
    const body = bodyOf(req) as { fromIndex?: number; toIndex?: number };
    const fromIndex = Number(body.fromIndex);
    const toIndex = Number(body.toIndex);
    if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) {
      fail(res, 400, 'INVALID_REORDER', 'Valid fromIndex and toIndex integers are required.');
      return;
    }
    const points = await elevationSurveyService.reorderPoints(
      req.viewer.userId,
      req.params.id,
      fromIndex,
      toIndex
    );
    if (!points) {
      fail(res, 404, 'SURVEY_NOT_FOUND', 'Elevation survey not found.');
      return;
    }
    res.status(200).json({ data: points });
  } catch (err) {
    sendError(res, err);
  }
}

export async function deletePointHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to delete survey points.');
      return;
    }
    const surveyId = req.query.surveyId as string;
    const points = await elevationSurveyService.deletePoint(req.viewer.userId, req.params.id, surveyId);
    res.status(200).json({ data: points });
  } catch (err) {
    sendError(res, err);
  }
}

export async function syncBatchHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    if (!req.viewer) {
      fail(res, 401, 'AUTH_REQUIRED', 'Sign in to sync elevation surveys.');
      return;
    }
    const body = bodyOf(req) as unknown as SyncElevationPayload;
    const result = await elevationSurveyService.syncBatch(req.viewer.userId, body);
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}
