#!/usr/bin/env node
'use strict';
/**
 * Database CLI:  node src/db/cli.js <migrate|down|seed|seed-demo|reset|status>
 *  migrate    apply pending migrations
 *  down       revert ALL migrations (drops every table)
 *  seed       core reference data (roles, permissions, stages, dispositions, settings) - safe in production
 *  seed-demo  development-only demo data (blocked when NODE_ENV=production unless ALLOW_DEMO_SEED=true)
 *  reset      down + migrate + seed + seed-demo (development only)
 */
const config = require('../config');
const { sequelize } = require('../models');
const { migrator } = require('./migrator');
const { seedCore } = require('../seeders/lib/core');
const { seedDemo } = require('../seeders/lib/demo');

async function main() {
  const cmd = process.argv[2];
  try {
    if (cmd === 'migrate') {
      const done = await migrator().up();
      console.log(`Applied ${done.length} migration(s).`);
    } else if (cmd === 'down') {
      await migrator().down({ to: 0 });
      console.log('All migrations reverted.');
    } else if (cmd === 'seed') {
      await seedCore();
      console.log('Core reference data seeded.');
    } else if (cmd === 'seed-demo') {
      if (!config.allowDemoSeed) throw new Error('Demo seeding is disabled (set ALLOW_DEMO_SEED=true to override).');
      await seedCore();
      const summary = await seedDemo();
      console.log('Demo data seeded:', summary);
    } else if (cmd === 'reset') {
      if (config.isProduction) throw new Error('db:reset is not allowed in production.');
      await migrator().down({ to: 0 });
      await migrator().up();
      await seedCore();
      const summary = await seedDemo();
      console.log('Database reset with demo data:', summary);
    } else if (cmd === 'status') {
      const m = migrator();
      console.log('Executed:', (await m.executed()).map((x) => x.name));
      console.log('Pending:', (await m.pending()).map((x) => x.name));
    } else {
      console.log('Usage: node src/db/cli.js <migrate|down|seed|seed-demo|reset|status>');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`Database command failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}

main();
