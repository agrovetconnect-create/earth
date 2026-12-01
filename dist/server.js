if (process.env.NODE_ENV !== 'production' && process.env.FAST_DEV_AUTH === undefined) {
    process.env.FAST_DEV_AUTH = 'true';
}
import express from 'express';
import http from 'node:http';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import { env, verifyInternalServiceKey } from './config/env.js';
import { supabase } from './config/supabase.js';
import { isDatabaseConfigured } from './utils/admin-auth.js';
import { logger } from './utils/logger.js';
import { webhookRouter } from './routes/webhook.routes.js';
import { publicRouter } from './routes/public.routes.js';
import { expertRouter } from './routes/expert.routes.js';
import { researchRouter } from './routes/research.routes.js';
import { adminRouter } from './routes/admin.routes.js';
import { validationRouter } from './routes/validation.routes.js';
import { validationIsDurable } from './repositories/validation.repository.js';
import { communityRouter } from './routes/community.routes.js';
import { authRouter } from './routes/auth.routes.js';
import { userRouter } from './routes/user.routes.js';
import { postsRouter } from './routes/posts.routes.js';
import { notificationsRouter } from './routes/notifications.routes.js';
import { submissionRouter } from './routes/submission.routes.js';
import { staffRouter } from './routes/staff.routes.js';
import { appDistributionRouter } from './routes/app-distribution.routes.js';
import { fieldToolsRouter } from './routes/field-tools.routes.js';
import { elevationSurveyRouter } from './routes/elevation-survey.routes.js';
import { observationService } from './services/observation.service.js';
import { webhookQueueService } from './services/webhook-queue.service.js';
import { csrfAndOriginProtection, parseCookieHeader } from './middleware/csrf.js';
import { startRateLimitCleanupTimer, stopRateLimitCleanupTimer, } from './utils/rate-limiter.js';
import { registerDemoObservationRecords } from './data/demo-map-records.js';
import { registerDemoCommunityRecords } from './data/demo-community.registration.js';
import { startUnverifiedAccountCleanupTimer, stopUnverifiedAccountCleanupTimer, } from './services/auth.service.js';
import { refreshDemoContentCache } from './services/system-settings.service.js';
const IS_VERCEL_RUNTIME = process.env.VERCEL === '1';
/**
 * Demonstration posts (Stage 12) are served by the post card straight from
 * `demo-posts.ts`, but the map, the observation list and the GeoJSON layer read
 * the public repository. Registering them here keeps the two views agreeing
 * about what exists; the repository refuses them again on every read when
 * `DEMO_POSTS_ENABLED` is off, which is the default in production.
 */
const registeredDemoRecords = registerDemoObservationRecords();
if (env.DEMO_POSTS_ENABLED) {
    logger.info(`Registered ${registeredDemoRecords} labelled demonstration posts on the public map`);
}
/**
 * Demonstration community data (geological sites, investigations, questions,
 * evidence, visits) is registered up front so the site explorer and the
 * community discovery feed agree with the demo posts about what exists.
 */
const registeredDemoCommunity = registerDemoCommunityRecords();
if (env.DEMO_POSTS_ENABLED) {
    logger.info(`Registered ${registeredDemoCommunity} labelled demonstration community records`);
}
/**
 * Product identity. Defined once so the name, the tagline and the current
 * stage cannot drift apart between `/health`, `/` and the startup log, which is
 * exactly how the server ended up reporting "Stage 7" while running Stage 10.
 */
const PLATFORM = {
    name: 'Earth Talk',
    tagline: 'Discover Earth. Together.',
    previousName: 'Rock Talk',
    /** Highest implemented stage. See README.md for the stage table. */
    stage: 13,
};
const healthPayload = async () => {
    const dbConfigured = isDatabaseConfigured();
    let dbStatus = 'unconfigured';
    if (dbConfigured) {
        try {
            const { error } = await supabase.from('observations').select('id', { count: 'exact', head: true }).limit(1);
            dbStatus = error ? 'error' : 'connected';
        }
        catch {
            dbStatus = 'unreachable';
        }
    }
    const status = dbStatus === 'error' || dbStatus === 'unreachable' ? 'degraded' : 'online';
    return {
        project: PLATFORM.name,
        tagline: PLATFORM.tagline,
        status,
        stage: PLATFORM.stage,
        database: {
            configured: dbConfigured,
            status: dbStatus,
        },
        ai: {
            ready: Boolean(env.GEMINI_API_KEY && !env.GEMINI_API_KEY.includes('not_configured')),
            model: env.GEMINI_MODEL,
        },
        timestamp: new Date().toISOString(),
    };
};
const clientDist = path.resolve(process.cwd(), 'dist/client');
// Initialize Express app and shared HTTP server
const app = express();
const server = http.createServer(app);
// Trust first reverse proxy (Render / load balancers) so req.ip is correct
app.set('trust proxy', 1);
// Request ID and Request Logging Middleware (Section 17)
app.use((req, res, next) => {
    const reqId = req.headers['x-request-id'] || crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
});
// Production Security Headers (Section 28)
if (env.ENABLE_SECURITY_HEADERS) {
    app.use((_req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        const scriptSrc = env.IS_PRODUCTION ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'";
        const connectSrc = env.IS_PRODUCTION
            ? "connect-src 'self' https: wss:"
            : "connect-src 'self' http://localhost:* http://127.0.0.1:* https: ws://localhost:* ws://127.0.0.1:* wss:";
        res.setHeader('Content-Security-Policy', [
            "default-src 'self'",
            scriptSrc,
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com data:",
            "img-src 'self' data: blob: https:",
            connectSrc,
            "worker-src 'self' blob:",
            "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.usercontent.goog https://*.googleusercontent.com https://*.run.app",
            "form-action 'self'",
            "base-uri 'self'",
            "object-src 'none'",
        ].join('; '));
        res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
        if (env.IS_PRODUCTION) {
            res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
        next();
    });
}
// Explicit CORS configuration (Section 29)
app.use((req, res, next) => {
    res.setHeader('Vary', 'Origin');
    const allowed = (env.CORS_ALLOWED_ORIGINS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const origin = req.headers.origin;
    if (origin && allowed.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, X-Staff-Token, X-Expert-Token, X-Contributor-Token, X-Client-Platform, X-Request-Id');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
    }
    next();
});
const verifyRawBody = (req, _res, buf) => {
    req.rawBody = buf;
};
// Media-bearing endpoints accept up to 12mb JSON payloads (base64 photos/clips/avatars/webhooks);
// all other API endpoints enforce a tight 256kb JSON limit.
app.use([
    '/api/observations/submit',
    '/api/submissions',
    '/api/mobile/chat',
    '/api/posts',
    '/api/community',
    '/api/auth/avatar',
    '/api/field-tools/sync',
    '/api/field-tools/records',
    '/api/elevation-surveys/sync',
    '/api/elevation-surveys/points',
    '/webhook',
], express.json({ limit: '12mb', verify: verifyRawBody }));
app.use(express.json({ limit: '256kb', verify: verifyRawBody }));
// MapLibre Web Worker handler — ensures CSP-safe, non-module worker script is always served without syntax errors
app.get('/maplibre-gl-worker.mjs', (_req, res) => {
    const workerPath = path.resolve(process.cwd(), 'public/maplibre-gl-worker.mjs');
    if (fs.existsSync(workerPath)) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.sendFile(workerPath);
        return;
    }
    res.status(404).end();
});
// Public static client bundle in production
if (env.IS_PRODUCTION && fs.existsSync(clientDist)) {
    app.use(express.static(clientDist, { index: false }));
}
// Health Check endpoint
app.get('/health', async (_req, res) => {
    const payload = await healthPayload();
    res.status(payload.status === 'degraded' ? 503 : 200).json(payload);
});
// Root endpoint
app.get('/', async (req, res, next) => {
    const isBrowser = req.headers.accept?.includes('text/html');
    const isExplicitJson = req.headers.accept?.includes('application/json') || req.query.format === 'json';
    const isCurl = req.headers['user-agent']?.toLowerCase().includes('curl');
    if (isExplicitJson || (isCurl && !isBrowser)) {
        const payload = await healthPayload();
        res.status(payload.status === 'degraded' ? 503 : 200).json(payload);
        return;
    }
    const indexPath = path.resolve(process.cwd(), 'dist/client/index.html');
    if (env.IS_PRODUCTION && fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
        return;
    }
    next();
});
// Safe cookie parsing middleware preserving '=' padding and resisting malformed '%' sequences
app.use((req, _res, next) => {
    req.cookies = parseCookieHeader(req.headers.cookie);
    next();
});
// Origin/Referer enforcement & double-submit CSRF verification for cookie-authenticated mutations
app.use(csrfAndOriginProtection);
// Section 54: Optional internal authenticated test endpoint using INTERNAL_SERVICE_KEY
app.get('/internal/observations/:passportId', async (req, res) => {
    const internalKey = req.headers['x-internal-key'] || req.headers['x-admin-key'];
    if (!verifyInternalServiceKey(internalKey)) {
        res.status(401).json({ error: 'Unauthorized internal service key' });
        return;
    }
    try {
        const observation = await observationService.getObservationByPassportId(req.params.passportId);
        if (!observation) {
            res.status(404).json({ error: 'Observation not found' });
            return;
        }
        res.status(200).json(observation);
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : 'Database lookup error';
        logger.error('Error in internal observation lookup', { error: msg });
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Register Public Map & Observation API routes (Stage 4)
app.use(publicRouter);
// Register Expert Verification API routes (Stage 5)
app.use(expertRouter);
// Register Research Analytics & Dataset Export routes (Stage 6)
app.use(researchRouter);
// Register Compliance & Admin routes (Stage 6)
app.use(adminRouter);
// Register Field Validation & Evaluation routes (Stage 7)
app.use(validationRouter);
// Register Community Discovery & Geological Site routes (Stage 8)
app.use(communityRouter);
// Register WhatsApp verification login routes (Stage 12)
app.use(authRouter);
app.use(userRouter);
// Register community observation post, comment and media routes (Stage 12)
app.use(postsRouter);
// Register per-account notification inbox routes
app.use(notificationsRouter);
// Register Staff & Control Center routes (Stage 13)
app.use(staffRouter);
// Register Mobile App Distribution routes
app.use(appDistributionRouter);
// Register mobile & cross-platform photo submission routes (Stage 9)
app.use(submissionRouter);
// Register Mining & Geological Field Tools routes (Mobile-only authenticated service)
app.use(fieldToolsRouter);
// Register Elevation Survey & Terrain Profile routes (Mobile-only authenticated service)
app.use(elevationSurveyRouter);
// Register Webhook routes (Stages 1-3)
app.use(webhookRouter);
let resolvedVite = null;
if (!env.IS_PRODUCTION && !IS_VERCEL_RUNTIME) {
    let viteFailed = false;
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const viteReady = import('vite')
        .then(({ createServer: createViteServer }) => createViteServer({
        server: {
            middlewareMode: true,
            allowedHosts: true,
            ws: disableHmr ? false : server,
            ...(disableHmr ? { hmr: false } : {}),
        },
        appType: 'spa',
    }))
        .then((vite) => {
        resolvedVite = vite;
        return vite;
    })
        .catch((err) => {
        viteFailed = true;
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('Could not initialize Vite dev middleware; falling back to static files', { error: msg });
        return null;
    });
    const fallbackStatic = express.static(clientDist, { index: false });
    app.use(async (req, res, next) => {
        if (req.path === '/health' ||
            req.path.startsWith('/api') ||
            req.path.startsWith('/webhook') ||
            req.path.startsWith('/internal')) {
            next();
            return;
        }
        const vite = resolvedVite ?? (viteFailed ? null : await viteReady);
        if (vite) {
            vite.middlewares(req, res, next);
            return;
        }
        if (fs.existsSync(clientDist)) {
            fallbackStatic(req, res, next);
            return;
        }
        next();
    });
}
// SPA client routing fallback for HTML GET requests (excluding /api and /webhook)
app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/webhook') || req.path.startsWith('/internal')) {
        return next();
    }
    const indexPath = path.resolve(process.cwd(), 'dist/client/index.html');
    if (fs.existsSync(indexPath) && req.headers.accept?.includes('text/html')) {
        res.sendFile(indexPath);
        return;
    }
    next();
});
// 404 Catch-all for unknown routes
app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
});
// Global unexpected error handler
app.use((err, req, res, _next) => {
    const errObj = err;
    if (errObj?.type === 'entity.too.large' ||
        errObj?.status === 413 ||
        errObj?.statusCode === 413) {
        res.status(413).json({
            error: 'Payload too large',
            code: 'PAYLOAD_TOO_LARGE',
        });
        return;
    }
    if (errObj?.type === 'entity.parse.failed' ||
        (err instanceof SyntaxError && (errObj?.status === 400 || errObj?.statusCode === 400))) {
        res.status(400).json({
            error: 'Invalid JSON payload',
            code: 'INVALID_JSON',
        });
        return;
    }
    const errorMessage = err instanceof Error ? err.message : 'Unknown server error';
    logger.error('Unexpected server error', { error: errorMessage });
    res.status(500).json({
        error: 'Internal server error',
    });
});
if (!IS_VERCEL_RUNTIME) {
    // Start HTTP server on configured port
    let retryCount = 0;
    server.on('error', (error) => {
        if (error.code === 'EADDRINUSE') {
            retryCount++;
            if (retryCount <= 1) {
                const fallbackPort = env.PORT === 3000 ? 3001 : 3000;
                logger.warn(`Port ${env.PORT} is already in use; attempting fallback port ${fallbackPort}`, { error: error.message });
                server.listen(fallbackPort, '0.0.0.0');
            }
            else {
                logger.error(`Port in use and fallback exhausted: ${error.message}`);
                process.exit(1);
            }
        }
    });
    void refreshDemoContentCache();
    server.listen(env.PORT, '0.0.0.0', () => {
        logger.info('Server started');
        logger.info(`${PLATFORM.name} Stage ${PLATFORM.stage} listening on port ${env.PORT} in ${env.NODE_ENV} mode`);
        logger.info(`Gemini model configured: ${env.GEMINI_MODEL}`);
        logger.info(`Supabase URL configured: ${env.SUPABASE_URL}`);
        logger.info(`Health check endpoint: http://localhost:${env.PORT}/`);
        logger.info(`Public API endpoint: http://localhost:${env.PORT}/api/public/observations`);
        logger.info(`Expert API endpoint: http://localhost:${env.PORT}/api/expert/observations`);
        logger.info(`Research API endpoint: http://localhost:${env.PORT}/api/research/summary`);
        logger.info(`Validation API endpoint: http://localhost:${env.PORT}/api/research/validation/datasets`);
        if (validationIsDurable) {
            logger.info('Validation datasets, specimens, labels and evaluation runs are persisted to the database and survive restart.');
        }
        else {
            logger.warn('Validation datasets, specimens, labels and evaluation runs are held in process memory and are NOT persisted. ' +
                'They are lost on restart. Migration 010 defines the durable schema, but no database is configured, so the in-memory repository is in use rather than the database-backed one. ' +
                'Do not enter a real validation reference set on this deployment.');
        }
        logger.info(`Community API endpoint: http://localhost:${env.PORT}/api/community/sites`);
        logger.info(`Webhook endpoint: http://localhost:${env.PORT}/webhook`);
        // Start draining the inbound-event queue. Jobs are persisted before Meta is
        // acknowledged, so a crash between the ack and the work no longer drops a
        // submission: the worker recovers it on the next start or tick. When a
        // database is configured the queue verifies the schema is reachable and logs
        // "Durable webhook queue enabled" only after that check passes; otherwise it
        // reports the exact blocker (or, with no database at all, warns that the
        // process-local queue is not durable).
        startRateLimitCleanupTimer();
        startUnverifiedAccountCleanupTimer();
        void webhookQueueService.start().catch((err) => {
            logger.error('Failed to start webhook queue worker', {
                error: err instanceof Error ? err.message : String(err),
            });
        });
    });
    // Last-resort safety net. Without these handlers an uncaught throw or a
    // rejected promise that nothing awaits takes the whole process down with no
    // log. We record the fault so it is diagnosable, and keep serving: the HTTP
    // layer itself still has its own error handler, so a single bad request or a
    // fire-and-forget rejection does not turn into an outage.
    process.on('uncaughtException', (error) => {
        logger.error('Uncaught exception', {
            error: error.message,
            stack: error.stack,
        });
    });
    process.on('unhandledRejection', (reason) => {
        logger.error('Unhandled promise rejection', {
            reason: reason instanceof Error ? reason.message : String(reason),
            stack: reason instanceof Error ? reason.stack : undefined,
        });
    });
    // Graceful shutdown: stop accepting new connections, drain in-flight webhook
    // queue work, then exit cleanly.
    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown)
            return;
        shuttingDown = true;
        logger.info(`Received ${signal}; shutting down`);
        stopRateLimitCleanupTimer();
        stopUnverifiedAccountCleanupTimer();
        const forceExitTimer = setTimeout(() => {
            logger.warn('Forcing shutdown after timeout');
            process.exit(1);
        }, 10_000);
        forceExitTimer.unref();
        void (async () => {
            await webhookQueueService.drain(5_000);
            await resolvedVite?.close().catch(() => undefined);
            server.close(() => {
                logger.info('HTTP server closed');
                process.exit(0);
            });
        })();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}
export default app;
export { server };
