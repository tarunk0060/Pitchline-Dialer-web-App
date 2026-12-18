'use strict';
/**
 * Central configuration. Every value comes from environment variables
 * (see server/.env.example). Secrets are never exposed to the client.
 */
const path = require('path');
require('dotenv').config({ path: process.env.DOTENV_PATH || path.resolve(__dirname, '../../.env') });

const bool = (v, d = false) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : parseInt(v, 10));

const env = process.env.NODE_ENV || 'development';
const isTest = env === 'test';

const config = {
  env,
  isProduction: env === 'production',
  isTest,
  port: int(process.env.PORT, 4000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  corsOrigins: (process.env.CORS_ORIGINS || process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: bool(process.env.TRUST_PROXY, false),
  appTimezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads')),
  maxUploadMb: int(process.env.MAX_UPLOAD_MB, 10),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: int(process.env.DB_PORT, 3306),
    name: isTest ? (process.env.DB_NAME_TEST || 'business_dialer_test') : (process.env.DB_NAME || 'business_dialer'),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    logging: bool(process.env.DB_LOGGING, false),
    poolMax: int(process.env.DB_POOL_MAX, 10),
  },

  jwt: {
    accessSecret: process.env.JWT_SECRET || (env === 'production' ? '' : 'dev-only-access-secret-change-me-0123456789'),
    refreshSecret: process.env.REFRESH_TOKEN_SECRET || (env === 'production' ? '' : 'dev-only-refresh-secret-change-me-0123456789'),
    accessTtl: process.env.JWT_ACCESS_TTL || '15m',
    refreshTtlDays: int(process.env.REFRESH_TOKEN_TTL_DAYS, 7),
  },
  encryptionKey: process.env.APP_ENCRYPTION_KEY || (env === 'production' ? '' : 'dev-only-encryption-key-change-me'),
  cookieSecure: bool(process.env.COOKIE_SECURE, env === 'production'),

  telephonyMode: (process.env.TELEPHONY_MODE || 'mock').toLowerCase(), // 'mock' | 'live'
  allowDemoSeed: bool(process.env.ALLOW_DEMO_SEED, env !== 'production'),

  vonage: {
    // OAuth (Vonage API Platform). Token endpoint documented at
    // https://developer.vonage.com/vonage-business-cloud/getting-started/create-an-access-token
    tokenUrl: process.env.VONAGE_TOKEN_URL || 'https://api.vonage.com/token',
    apiBaseUrl: (process.env.VONAGE_API_BASE_URL || 'https://api.auth.prod.vonagenetworks.net').replace(/\/$/, ''),
    apiEndpoints: {
      callRecording: (process.env.VONAGE_CALL_RECORDING_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording/v1').replace(/\/$/, ''),
      callRecordingIndia: (process.env.VONAGE_CALL_RECORDING_INDIA_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/call_recording_india/v1').replace(/\/$/, ''),
      provisioning: (process.env.VONAGE_PROVISIONING_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/provisioning/v1').replace(/\/$/, ''),
      reports: (process.env.VONAGE_REPORTS_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/reports/v1').replace(/\/$/, ''),
      telephony: (process.env.VONAGE_TELEPHONY_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/telephony/v3').replace(/\/$/, ''),
      vis: (process.env.VONAGE_VIS_URL || 'https://api.auth.prod.vonagenetworks.net/t/vbc.prod/vis/v1').replace(/\/$/, ''),
    },
    clientId: process.env.VONAGE_CLIENT_ID || '', // "Consumer Key"
    clientSecret: process.env.VONAGE_CLIENT_SECRET || '', // "Consumer Secret"
    username: process.env.VONAGE_USERNAME || '', // VBC user name; "@vbc.prod" is appended if missing
    password: process.env.VONAGE_PASSWORD || '',
    accountId: process.env.VONAGE_ACCOUNT_ID || '',
    recordingApi: (process.env.VONAGE_RECORDING_API || 'india').toLowerCase(), // 'india' | 'global'
    requestTimeoutMs: int(process.env.VONAGE_REQUEST_TIMEOUT_MS, 15000),
    pollIntervalMs: int(process.env.VONAGE_CALL_POLL_INTERVAL_MS, 4000),
    reportsSyncCron: process.env.VONAGE_REPORTS_SYNC_CRON || '*/15 * * * *',
    recordingsSyncCron: process.env.VONAGE_RECORDINGS_SYNC_CRON || '*/30 * * * *',
    // Integration Suite webhooks
    publicWebhookUrl: (process.env.PUBLIC_WEBHOOK_URL || '').replace(/\/$/, ''),
    webhookPathSecret: process.env.WEBHOOK_PATH_SECRET || '',
    visWebhookSigningKey: process.env.VONAGE_VIS_WEBHOOK_SIGNING_KEY || '',
    visSignatureHeader: (process.env.VONAGE_VIS_SIGNATURE_HEADER || '').toLowerCase(),
    // Optional, unverified call-control features (off by default; see docs/FEATURE_MATRIX.md)
    enableCallUpdateTransfer: bool(process.env.VONAGE_ENABLE_CALL_UPDATE_TRANSFER, false),
  },

  security: {
    rateLimitWindowMs: int(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    rateLimitMax: int(process.env.RATE_LIMIT_MAX, 1000),
    authRateLimitMax: int(process.env.AUTH_RATE_LIMIT_MAX, 30),
    bcryptRounds: int(process.env.BCRYPT_ROUNDS, isTest ? 4 : 12),
  },
  jobsEnabled: bool(process.env.JOBS_ENABLED, !isTest),
  mockCallSpeedFactor: Number(process.env.MOCK_CALL_SPEED_FACTOR || (isTest ? 0.01 : 1)),
};

function assertProductionConfig() {
  const problems = [];
  if (!config.isProduction) return problems;
  if (!config.jwt.accessSecret || config.jwt.accessSecret.length < 32) problems.push('JWT_SECRET must be at least 32 characters');
  if (!config.jwt.refreshSecret || config.jwt.refreshSecret.length < 32) problems.push('REFRESH_TOKEN_SECRET must be at least 32 characters');
  if (!config.encryptionKey || config.encryptionKey.length < 32) problems.push('APP_ENCRYPTION_KEY must be at least 32 characters');
  if (config.telephonyMode === 'live') {
    ['clientId', 'clientSecret', 'username', 'password', 'accountId'].forEach((k) => {
      if (!config.vonage[k]) problems.push(`Vonage ${k} is required in live mode`);
    });
  }
  return problems;
}

config.assertProductionConfig = assertProductionConfig;
module.exports = config;
