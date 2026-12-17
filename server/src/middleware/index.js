'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { ZodError } = require('zod');
const { UniqueConstraintError, ValidationError, ForeignKeyConstraintError } = require('sequelize');
const config = require('../config');
const { ApiError, logger } = require('../utils');
const authService = require('../services/authService');

/** Verifies the bearer access token, loads the user, role and permissions on every request (server-side RBAC). */
async function authenticate(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw ApiError.unauthorized();
    let payload;
    try { payload = authService.verifyAccess(token); } catch { throw new ApiError(401, 'Access token expired or invalid', 'TOKEN_EXPIRED'); }
    const auth = await authService.loadAuthUser(payload.sub);
    if (!auth || auth.user.status !== 'active') throw ApiError.unauthorized('Account inactive');
    req.user = {
      id: auth.user.id, sessionUuid: payload.sid, role: auth.user.role.key, roleId: auth.user.role_id, teamId: auth.user.team_id,
      permissions: auth.permissions, extension: auth.user.extension ? auth.user.extension.extension_number : null, model: auth.user,
    };
    next();
  } catch (err) { next(err); }
}

/** Require ALL listed permissions. */
const authorize = (...perms) => (req, res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  const missing = perms.filter((p) => !req.user.permissions.has(p));
  return missing.length ? next(ApiError.forbidden()) : next();
};
/** Require ANY of the listed permissions. */
const authorizeAny = (...perms) => (req, res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  return perms.some((p) => req.user.permissions.has(p)) ? next() : next(ApiError.forbidden());
};

/** Zod validation for body/query/params; replaces values with parsed (coerced) output. */
const validate = (schemas) => (req, res, next) => {
  try {
    if (schemas.body) req.body = schemas.body.parse(req.body ?? {});
    if (schemas.query) req.query = schemas.query.parse(req.query ?? {});
    if (schemas.params) req.params = schemas.params.parse(req.params ?? {});
    next();
  } catch (err) { next(err); }
};

/** CSRF defence for cookie-authenticated endpoints (refresh/logout): require a custom header that browsers
 *  will not send cross-site without a CORS preflight, in addition to SameSite=Strict cookies. */
function requireCsrfHeader(req, res, next) {
  if (req.get('x-requested-with') !== 'XMLHttpRequest') return next(ApiError.forbidden('Missing CSRF header'));
  return next();
}

const apiLimiter = rateLimit({ windowMs: config.security.rateLimitWindowMs, limit: config.security.rateLimitMax, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.security.authRateLimitMax, standardHeaders: 'draft-7', legacyHeaders: false, skip: () => config.isTest, message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait and try again.' } } });

/* ------------------------------------------------------------------ uploads */
fs.mkdirSync(path.join(config.uploadDir, 'imports'), { recursive: true });
fs.mkdirSync(path.join(config.uploadDir, 'documents'), { recursive: true });
fs.mkdirSync(path.join(config.uploadDir, 'branding'), { recursive: true });
const storage = (sub) => multer.diskStorage({
  destination: path.join(config.uploadDir, sub),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')}`),
});
const ALLOWED = {
  imports: { ext: ['.csv', '.xlsx'], mime: ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream', 'text/plain'] },
  documents: { ext: ['.pdf', '.jpg', '.jpeg', '.png'], mime: ['application/pdf', 'image/jpeg', 'image/png'] },
  branding: { ext: ['.png', '.jpg', '.jpeg', '.svg', '.webp'], mime: ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'] },
};
const upload = (sub) => multer({
  storage: storage(sub),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const rule = ALLOWED[sub];
    if (!rule.ext.includes(ext) || !rule.mime.includes(file.mimetype)) return cb(ApiError.badRequest(`Unsupported file type. Allowed: ${rule.ext.join(', ')}`));
    return cb(null, true);
  },
});

/* ------------------------------------------------------------------ errors */
function notFound(req, res, next) { next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`)); }

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || 500; let code = err.code || 'INTERNAL_ERROR'; let message = err.expose ? err.message : 'Something went wrong. Please try again.';
  let details = err.details;
  if (err instanceof ZodError) {
    status = 400; code = 'VALIDATION_ERROR'; message = 'Validation failed';
    details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  } else if (err instanceof UniqueConstraintError) {
    status = 409; code = 'DUPLICATE'; message = 'A record with the same unique value already exists';
    details = (err.errors || []).map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof ForeignKeyConstraintError) {
    status = 409; code = 'IN_USE'; message = 'This record is referenced by other data and cannot be changed this way';
  } else if (err instanceof ValidationError) {
    status = 400; code = 'VALIDATION_ERROR'; message = 'Validation failed';
    details = (err.errors || []).map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof multer.MulterError) {
    status = 400; code = 'UPLOAD_ERROR'; message = err.code === 'LIMIT_FILE_SIZE' ? `File exceeds ${config.maxUploadMb} MB` : err.message;
  } else if (err.name === 'VonageApiError') {
    status = err.status === 401 || err.code === 'not_configured' ? 503 : err.status === 403 ? 502 : 502;
    code = `VONAGE_${String(err.code).toUpperCase()}`; message = err.message;
  } else if (err.type === 'entity.too.large') { status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Request too large'; }
  else if (err.type === 'entity.parse.failed') { status = 400; code = 'INVALID_JSON'; message = 'Malformed JSON body'; }
  if (status >= 500 && !err.name?.startsWith('Vonage')) logger.error('request failed', { method: req.method, path: req.originalUrl, error: err.message, stack: config.isProduction ? undefined : err.stack });
  res.status(status).json({ success: false, error: { code, message, ...(details ? { details } : {}) } });
}

module.exports = { authenticate, authorize, authorizeAny, validate, requireCsrfHeader, apiLimiter, authLimiter, upload, notFound, errorHandler };
