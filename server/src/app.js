'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const swaggerUi = require('swagger-ui-express');
const config = require('./config');
const { apiLimiter, notFound, errorHandler } = require('./middleware');
const { apiRouter, spec } = require('./routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'", 'blob:'], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"], connectSrc: ["'self'"] } },
    crossOriginResourcePolicy: { policy: 'same-site' },
  }));
  app.use(cors({
    origin: (origin, cb) => (!origin || config.corsOrigins.includes(origin) ? cb(null, true) : cb(new Error('Origin not allowed by CORS'))),
    credentials: true,
  }));
  app.use(compression());
  app.use(cookieParser());
  // Keep the raw body for webhook signature verification.
  app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/webhooks/')) req.rawBody = Buffer.from(buf); } }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use('/api', apiLimiter);

  app.get('/api/docs/openapi.json', (req, res) => res.json(spec()));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(null, { swaggerOptions: { url: '/api/docs/openapi.json' } }));
  // Only branding images are served publicly; customer documents are served via an authorised route.
  app.use('/uploads/branding', express.static(path.join(config.uploadDir, 'branding'), { maxAge: '1d', fallthrough: false }));
  app.use('/api', apiRouter());

  // Optional: serve the built client from the same origin (production single-host deployment).
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (config.isProduction && require('fs').existsSync(clientDist)) {
    app.use(express.static(clientDist, { maxAge: '1h', index: false }));
    app.get(/^\/(?!api|socket\.io|uploads).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
