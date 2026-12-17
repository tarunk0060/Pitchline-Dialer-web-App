'use strict';
const http = require('http');
const config = require('./config');
const { logger } = require('./utils');
const { sequelize } = require('./models');
const { createApp } = require('./app');
const { attachSockets } = require('./sockets');
const jobs = require('./jobs');

async function main() {
  const problems = config.assertProductionConfig();
  if (problems.length) { problems.forEach((p) => logger.error(`config: ${p}`)); process.exit(1); }
  if (!['mock', 'live'].includes(config.telephonyMode)) { logger.error('TELEPHONY_MODE must be "mock" or "live"'); process.exit(1); }
  await sequelize.authenticate();
  const app = createApp();
  const server = http.createServer(app);
  attachSockets(server);
  if (config.jobsEnabled) jobs.start();
  server.listen(config.port, () => {
    logger.info(`Business Dialer API listening on http://localhost:${config.port}`, { mode: config.telephonyMode, env: config.env, docs: `http://localhost:${config.port}/api/docs` });
    if (config.telephonyMode === 'mock') logger.info('MOCK MODE: calls, incoming calls and recordings are simulated demo data.');
  });
  const shutdown = async (sig) => {
    logger.info(`${sig} received, shutting down`);
    jobs.stop();
    server.close(async () => { await sequelize.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error('Failed to start server', { error: err.message });
  if (/ECONNREFUSED|Access denied|Unknown database/.test(err.message)) logger.error('Check DB_HOST/DB_USER/DB_PASSWORD/DB_NAME in server/.env and that MySQL 8 is running (see README).');
  process.exit(1);
});
