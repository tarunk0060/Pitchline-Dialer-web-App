'use strict';
// sequelize-cli compatible wrapper. Core reference data (safe for production, idempotent).
const { seedCore } = require('./lib/core');

module.exports = {
  async up() { await seedCore(); },
  async down() { /* reference data is intentionally not removed */ },
};
