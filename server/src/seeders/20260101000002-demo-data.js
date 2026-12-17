'use strict';
// sequelize-cli compatible wrapper. DEVELOPMENT-ONLY demo data (all rows flagged is_demo).
const config = require('../config');
const { seedDemo } = require('./lib/demo');

module.exports = {
  async up() {
    if (!config.allowDemoSeed) {
      console.log('Skipping demo data (ALLOW_DEMO_SEED is false).');
      return;
    }
    console.log('Demo data:', await seedDemo());
  },
  async down() { /* use `npm run db:reset` in development */ },
};
