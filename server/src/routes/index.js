'use strict';
const express = require('express');
const config = require('../config');
const { buildRouter, openApi } = require('./registry');
const { ok, ApiError, safeEqual } = require('../utils');
const { settings } = require('../services/core');
const employees = require('../controllers/employees');
const campaigns = require('../controllers/campaigns');
const workspace = require('../controllers/workspace');
const consultations = require('../controllers/consultations');

const metaRoutes = [
  { method: 'get', path: '/health', auth: false, tag: 'Meta', summary: 'Liveness/readiness (database connectivity)', async handler(req, res) { await require('../models').sequelize.authenticate(); ok(res, { status: 'ok', mode: config.telephonyMode, time: new Date().toISOString() }); } },
  {
    method: 'get', path: '/public/branding', auth: false, tag: 'Meta', summary: 'Public branding for the login page',
    async handler(req, res) { const b = await settings.get('branding'); const c = await settings.get('company'); ok(res, { app_name: b.app_name, primary_color: b.primary_color, logo_path: b.logo_path, company_name: c.name, mode: config.telephonyMode }); },
  },
];

const webhookRoutes = [
  {
    method: 'post', path: '/vonage/vis/:secret', auth: false, tag: 'Webhooks', summary: 'VonageIntegrationSuite CALL event webhook (path secret + HMAC-SHA256)',
    async handler(req, res) {
      if (!config.vonage.webhookPathSecret || !safeEqual(req.params.secret, config.vonage.webhookPathSecret)) throw ApiError.notFound();
      const r = await require('../integrations/vonage/webhooks').handle({ rawBody: req.rawBody, headers: req.headers, body: req.body });
      res.status(r.status).json({ success: r.status < 400, result: r.result });
    },
  },
];

const GROUPS = [
  { prefix: '', routes: metaRoutes },
  { prefix: '/auth', routes: require('../controllers/auth') },
  { prefix: '/employees', routes: employees.routes },
  { prefix: '/org', routes: employees.teamRoutes },
  { prefix: '/leads', routes: require('../controllers/leads') },
  { prefix: '/contacts', routes: campaigns.contactRoutes },
  { prefix: '/campaigns', routes: campaigns.campaignRoutes },
  { prefix: '/calls', routes: require('../controllers/calls') },
  { prefix: '/recordings', routes: workspace.recordingRoutes },
  { prefix: '/reports', routes: workspace.reportRoutes },
  { prefix: '/follow-ups', routes: workspace.followUpRoutes },
  { prefix: '/notifications', routes: workspace.notificationRoutes },
  { prefix: '/monitoring', routes: workspace.monitoringRoutes },
  { prefix: '/consultations', routes: consultations.consultationRoutes },
  { prefix: '/schemes', routes: consultations.schemeRoutes },
  { prefix: '/settings', routes: require('../controllers/settings') },
  { prefix: '/webhooks', routes: webhookRoutes },
];

function apiRouter() {
  const router = express.Router();
  for (const g of GROUPS) router.use(g.prefix || '/', buildRouter(g.routes));
  return router;
}

const spec = () => openApi(GROUPS, { version: require('../../package.json').version });

module.exports = { apiRouter, spec, GROUPS };
