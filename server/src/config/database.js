'use strict';
// Sequelize CLI compatible configuration (also used by src/models/index.js).
const config = require('./index');

// MySQL 8 uses caching_sha2_password. Without TLS the client must fetch the server's RSA key, which mysql2
// only allows when explicitly enabled. We enable it by default only for loopback hosts (no network path).
const isLocal = ['localhost', '127.0.0.1', '::1'].includes(config.db.host);
const allowKey = process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL !== undefined
  ? process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true' : isLocal;
const ssl = process.env.DB_SSL === 'true'
  ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false', ...(process.env.DB_SSL_CA ? { ca: require('fs').readFileSync(process.env.DB_SSL_CA) } : {}) }
  : undefined;

const base = {
  username: config.db.user,
  password: config.db.password,
  database: config.db.name,
  host: config.db.host,
  port: config.db.port,
  dialect: 'mysql',
  timezone: '+00:00', // store and read all DATETIME values in UTC
  dialectOptions: { dateStrings: false, supportBigNumbers: true, charset: 'utf8mb4', ...(ssl ? { ssl } : {}), ...(allowKey && !ssl ? { allowPublicKeyRetrieval: true } : {}) },
  define: { underscored: true, createdAt: 'created_at', updatedAt: 'updated_at', deletedAt: 'deleted_at', charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' },
  logging: config.db.logging ? console.log : false,
  pool: { max: config.db.poolMax, min: 0, idle: 10000, acquire: 30000 },
  migrationStorageTableName: 'SequelizeMeta',
};

module.exports = { development: base, test: base, production: base };
