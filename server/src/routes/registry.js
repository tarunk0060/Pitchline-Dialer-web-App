'use strict';
/**
 * Route table → Express router + OpenAPI 3 document. Every route declares its permissions,
 * so authorization and API documentation come from the same source.
 * Route definition: { method, path, summary, tag, auth=true, perms=[], any=[], body, query, params, upload, raw, handler }
 */
const express = require('express');
const { authenticate, authorize, authorizeAny, validate, upload: uploadMw } = require('../middleware');
const { asyncHandler } = require('../utils');

function buildRouter(routes) {
  const router = express.Router();
  for (const r of routes) {
    const chain = [];
    if (r.pre) chain.push(...r.pre);
    if (r.auth !== false) chain.push(authenticate);
    if (r.perms && r.perms.length) chain.push(authorize(...r.perms));
    if (r.any && r.any.length) chain.push(authorizeAny(...r.any));
    if (r.upload) chain.push(uploadMw(r.upload).single('file'));
    if (r.body || r.query || r.params) chain.push(validate({ body: r.body, query: r.query, params: r.params }));
    router[r.method](r.path, ...chain, asyncHandler(r.handler));
  }
  return router;
}

/* ------------------------------------------------------------------ OpenAPI */
const { z } = require('zod');

/** Zod → JSON Schema (OpenAPI 3.0 compatible subset) using Zod's built-in converter. */
function zodToSchema(schema) {
  if (!schema) return {};
  try {
    const js = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' });
    delete js.$schema;
    return js;
  } catch {
    return { type: 'object' };
  }
}

function openApi(groups, { version = '1.0.0', servers = [{ url: '/api' }] } = {}) {
  const paths = {};
  for (const { prefix, routes } of groups) {
    for (const r of routes) {
      const p = `${prefix}${r.path}`.replace(/:(\w+)/g, '{$1}').replace(/\/$/, '') || '/';
      const pathParams = [...p.matchAll(/\{(\w+)\}/g)].map((x) => ({ name: x[1], in: 'path', required: true, schema: { type: 'string' } }));
      const queryParams = r.query ? Object.entries(zodToSchema(r.query).properties || {}).map(([name, schema]) => ({ name, in: 'query', required: false, schema })) : [];
      const perms = [...(r.perms || []).map((x) => x), ...(r.any && r.any.length ? [`any of: ${r.any.join(', ')}`] : [])];
      paths[p] = paths[p] || {};
      paths[p][r.method] = {
        tags: [r.tag || prefix.replace(/^\//, '')],
        summary: r.summary || '',
        description: `${r.description ? `${r.description}\n\n` : ''}${r.auth === false ? 'Public endpoint.' : `Requires authentication.${perms.length ? ` Permissions: ${perms.join('; ')}` : ''}`}`,
        ...(r.auth === false ? { security: [] } : {}),
        parameters: [...pathParams, ...queryParams],
        ...(r.body ? { requestBody: { required: true, content: { 'application/json': { schema: zodToSchema(r.body) } } } } : {}),
        ...(r.upload ? { requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } } } } : {}),
        responses: {
          200: { description: 'Success — `{ success: true, data, meta? }`' },
          400: { description: 'Validation error' }, 401: { description: 'Not authenticated' }, 403: { description: 'Not permitted' },
        },
      };
    }
  }
  return {
    openapi: '3.0.3',
    info: { title: 'Business Dialer API', version, description: 'REST API for the Business Dialer sales telephony platform. All responses use `{ success, data, meta?, error? }`. Timestamps are UTC ISO-8601.' },
    servers,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
    security: [{ bearerAuth: [] }],
    paths,
  };
}

module.exports = { buildRouter, openApi, zodToSchema };
