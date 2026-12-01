import type { Response } from 'express';
import { communityPostService } from '../services/community-post.service.js';
import { resolveVerifiedContributorTokenFromRequest } from '../utils/contributor.js';
import { bodyOf, sendError } from '../utils/http.js';
import type { AuthenticatedUserRequest, Viewer } from '../utils/user-auth.js';

/**
 * Community post endpoints (Stage 12 + contributor-token parity).
 *
 * Handlers never build a response from request data: every field in a reply is
 * produced by the service, which decides what this caller may see. Both
 * verified account session owners (`req.viewer`) and pseudonymous contributor
 * session owners (`et_contributor_token` cookie or `X-Contributor-Token` mobile
 * header) can edit, unpin, privatise, or attach/remove supporting field media
 * on their own posts.
 */

function viewerOf(req: AuthenticatedUserRequest): Viewer | null {
  return req.viewer ?? null;
}

async function contributorTokenOf(req: AuthenticatedUserRequest): Promise<string | null> {
  return resolveVerifiedContributorTokenFromRequest(req);
}

/**
 * GET /api/posts/:passportId
 */
export async function getPostHandler(req: AuthenticatedUserRequest, res: Response): Promise<void> {
  try {
    const post = await communityPostService.getPost(
      String(req.params.passportId ?? ''),
      viewerOf(req),
      await contributorTokenOf(req)
    );
    if (!post) {
      res.status(404).json({
        error: { code: 'POST_NOT_FOUND', message: 'That observation does not exist.' },
      });
      return;
    }
    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * GET /api/posts/:passportId/media/:mediaId
 * Streams binary media bytes for stored images and supporting videos.
 */
export async function servePostMediaHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const found = await communityPostService.getRawMedia(
      String(req.params.passportId ?? ''),
      String(req.params.mediaId ?? ''),
      viewerOf(req),
      await contributorTokenOf(req)
    );
    if (!found) {
      res.status(404).json({
        error: { code: 'MEDIA_NOT_FOUND', message: 'That media file is not available.' },
      });
      return;
    }
    res.setHeader('Content-Type', found.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(found.buffer);
  } catch (err) {
    sendError(res, err);
  }
}

export async function addAttachmentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to add a document to your post.' },
      });
      return;
    }

    const body = bodyOf(req);
    const attachment = await communityPostService.addAttachment(
      String(req.params.passportId ?? ''),
      viewer,
      {
        filename: typeof body.filename === 'string' ? body.filename : undefined,
        mime_type: typeof body.mime_type === 'string' ? body.mime_type : undefined,
        size_bytes: typeof body.size_bytes === 'number' ? body.size_bytes : undefined,
        content_base64: typeof body.content_base64 === 'string' ? body.content_base64 : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        kind: body.kind === 'research' || body.kind === 'report' ? body.kind : undefined,
        client_attachment_id:
          typeof body.client_attachment_id === 'string' ? body.client_attachment_id : undefined,
      },
      contributorToken
    );

    res.status(201).json({ attachment });
  } catch (err) {
    sendError(res, err);
  }
}

export async function serveAttachmentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const found = await communityPostService.getAttachmentFile(
      String(req.params.passportId ?? ''),
      String(req.params.attachmentId ?? ''),
      viewerOf(req),
      await contributorTokenOf(req),
      String(req.query.download ?? '') === '1'
    );
    if (!found) {
      res.status(404).json({
        error: { code: 'ATTACHMENT_NOT_FOUND', message: 'That file is not available.' },
      });
      return;
    }

    const safeName = found.row.filename.replace(/["\\\r\n]/g, '_');
    res.setHeader('Content-Type', found.row.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.status(200).send(found.buffer);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * GET /api/posts/:passportId/same-place
 */
export async function samePlaceHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const samePlace = await communityPostService.samePlace(String(req.params.passportId ?? ''));
    res.status(200).json(samePlace);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * GET /api/posts/:passportId/comments
 */
export async function listCommentsHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const comments = await communityPostService.listComments(
      String(req.params.passportId ?? ''),
      viewerOf(req),
      await contributorTokenOf(req)
    );
    res.status(200).json({ data: comments, total: comments.length });
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * POST /api/posts/:passportId/comments
 * Body: { body: string, parent_comment_id?: string | null }
 */
export async function createCommentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in with your WhatsApp number to comment.' },
      });
      return;
    }

    const body = bodyOf(req);
    const result = await communityPostService.createComment(
      String(req.params.passportId ?? ''),
      req.viewer,
      {
        body: typeof body.body === 'string' ? body.body : '',
        parent_comment_id:
          typeof body.parent_comment_id === 'string' && body.parent_comment_id.length > 0
            ? body.parent_comment_id
            : null,
        image_base64: typeof body.image_base64 === 'string' ? body.image_base64 : null,
        image_mime_type: typeof body.image_mime_type === 'string' ? body.image_mime_type : null,
      }
    );

    res.status(201).json(result);
  } catch (err) {
    sendError(res, err);
  }
}

export async function updateCommentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to edit your comment.' },
      });
      return;
    }
    const body = bodyOf(req);
    const comment = await communityPostService.updateComment(
      String(req.params.passportId ?? ''),
      String(req.params.commentId ?? ''),
      req.viewer,
      typeof body.body === 'string' ? body.body : ''
    );
    res.status(200).json({ comment, message: 'Your comment was updated.' });
  } catch (err) {
    sendError(res, err);
  }
}

export async function deleteCommentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    if (!req.viewer) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to delete your comment.' },
      });
      return;
    }
    const result = await communityPostService.deleteComment(
      String(req.params.passportId ?? ''),
      String(req.params.commentId ?? ''),
      req.viewer
    );
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * POST /api/posts/:passportId/comments/:commentId/react
 * Body: { reaction_type: 'heart' }
 */
export async function reactToCommentHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    const body = bodyOf(req);
    if (body.reaction_type !== 'heart') {
      res.status(400).json({
        error: { code: 'INVALID_REACTION', message: 'Reaction must be heart.' },
      });
      return;
    }
    const reactionType = 'heart' as const;
    const result = await communityPostService.reactToComment(
      String(req.params.passportId ?? ''),
      String(req.params.commentId ?? ''),
      reactionType,
      viewer,
      contributorToken
    );
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * PATCH /api/posts/:passportId
 * Body: { post_title?, user_report?, is_public?, location_precision?, latitude?, longitude?, district?, location_text? }
 */
export async function updatePostHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to edit your post.' },
      });
      return;
    }

    const body = bodyOf(req);
    const post = await communityPostService.updatePost(
      String(req.params.passportId ?? ''),
      viewer,
      {
        post_title:
          typeof body.post_title === 'string' || body.post_title === null
            ? body.post_title
            : undefined,
        user_report:
          typeof body.user_report === 'string' || body.user_report === null
            ? body.user_report
            : undefined,
        user_feature_category:
          typeof body.user_feature_category === 'string' || body.user_feature_category === null
            ? body.user_feature_category
            : undefined,
        specimen_context:
          typeof body.specimen_context === 'string' || body.specimen_context === null
            ? (body.specimen_context as any)
            : undefined,
        has_scale_reference:
          typeof body.has_scale_reference === 'boolean' || body.has_scale_reference === null
            ? body.has_scale_reference
            : undefined,
        has_fresh_surface:
          typeof body.has_fresh_surface === 'boolean' || body.has_fresh_surface === null
            ? body.has_fresh_surface
            : undefined,
        observation_date:
          typeof body.observation_date === 'string' || body.observation_date === null
            ? body.observation_date
            : undefined,
        geological_surroundings:
          typeof body.geological_surroundings === 'string' || body.geological_surroundings === null
            ? body.geological_surroundings
            : undefined,
        preliminary_interpretation:
          typeof body.preliminary_interpretation === 'string' ||
          body.preliminary_interpretation === null
            ? body.preliminary_interpretation
            : undefined,
        additional_notes:
          typeof body.additional_notes === 'string' || body.additional_notes === null
            ? body.additional_notes
            : undefined,
        is_public: typeof body.is_public === 'boolean' ? body.is_public : undefined,
        location_precision:
          typeof body.location_precision === 'string' ? body.location_precision : undefined,
        location_origin:
          typeof body.location_origin === 'string' || body.location_origin === null
            ? (body.location_origin as any)
            : undefined,
        latitude:
          typeof body.latitude === 'number' || body.latitude === null ? body.latitude : undefined,
        longitude:
          typeof body.longitude === 'number' || body.longitude === null ? body.longitude : undefined,
        district:
          typeof body.district === 'string' || body.district === null ? body.district : undefined,
        location_text:
          typeof body.location_text === 'string' || body.location_text === null
            ? body.location_text
            : undefined,
      },
      contributorToken
    );

    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * PATCH /api/posts/:passportId/attachments/:attachmentId
 * Body: { allow_download: boolean }
 */
export async function updateAttachmentDownloadHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to set download rights on your post.' },
      });
      return;
    }

    const body = bodyOf(req);
    if (typeof body.allow_download !== 'boolean') {
      res.status(400).json({
        error: { code: 'INVALID_ALLOW_DOWNLOAD', message: 'allow_download must be true or false.' },
      });
      return;
    }

    const post = await communityPostService.updateAttachmentDownload(
      String(req.params.passportId ?? ''),
      viewer,
      String(req.params.attachmentId ?? ''),
      body.allow_download,
      contributorToken
    );

    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * POST /api/posts/:passportId/questions/:questionId/answer
 * Body: { answer: string }
 */
export async function answerQuestionHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to answer a question about your post.' },
      });
      return;
    }

    const body = bodyOf(req);
    const post = await communityPostService.answerQuestion(
      String(req.params.passportId ?? ''),
      viewer,
      String(req.params.questionId ?? ''),
      typeof body.answer === 'string' ? body.answer : '',
      contributorToken
    );

    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * POST /api/posts/:passportId/media
 * Body: { content_base64: string, mime_type?: string, caption?: string, role?: string }
 */
export async function addMediaHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to add a file to your post.' },
      });
      return;
    }

    const body = bodyOf(req);
    const media = await communityPostService.addMedia(
      String(req.params.passportId ?? ''),
      viewer,
      {
        content_base64: typeof body.content_base64 === 'string' ? body.content_base64 : '',
        mime_type: typeof body.mime_type === 'string' ? body.mime_type : undefined,
        caption: typeof body.caption === 'string' ? body.caption : undefined,
        role: typeof body.role === 'string' ? body.role : undefined,
      },
      contributorToken
    );

    res.status(201).json({ media });
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * DELETE /api/posts/:passportId/media/:mediaId
 */
export async function removeMediaHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to remove media from your post.' },
      });
      return;
    }

    const post = await communityPostService.removeMedia(
      String(req.params.passportId ?? ''),
      viewer,
      String(req.params.mediaId ?? ''),
      contributorToken
    );

    res.status(200).json(post);
  } catch (err) {
    sendError(res, err);
  }
}

/**
 * GET /api/me/observations
 *
 * The contributor's own dashboard: every post they own, public and private,
 * and nothing else.
 */
export async function listMyPostsHandler(
  req: AuthenticatedUserRequest,
  res: Response
): Promise<void> {
  try {
    const viewer = viewerOf(req);
    const contributorToken = await contributorTokenOf(req);
    if (!viewer && !contributorToken) {
      res.status(401).json({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to see your own posts.' },
      });
      return;
    }

    const result = await communityPostService.listMyPosts(viewer, contributorToken);
    res.status(200).json(result);
  } catch (err) {
    sendError(res, err);
  }
}
