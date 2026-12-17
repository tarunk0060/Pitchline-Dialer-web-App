'use strict';
/**
 * Programmatic migration/seed runner (Umzug). Uses the same `SequelizeMeta` table as sequelize-cli,
 * so `npx sequelize-cli db:migrate` and `npm run db:migrate` are interchangeable.
 */
const path = require('path');
const { Umzug, SequelizeStorage } = require('umzug');
const { sequelize, Sequelize } = require('../models');

function migrator() {
  return new Umzug({
    migrations: {
      glob: ['migrations/*.js', { cwd: path.join(__dirname, '..') }],
      resolve: ({ name, path: p, context }) => {
        const mod = require(p);
        return { name, up: () => mod.up(context, Sequelize), down: () => mod.down(context, Sequelize) };
      },
    },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize, tableName: 'SequelizeMeta' }),
    logger: process.env.NODE_ENV === 'test' ? undefined : console,
  });
}

function seeder() {
  return new Umzug({
    migrations: {
      glob: ['seeders/*.js', { cwd: path.join(__dirname, '..') }],
      resolve: ({ name, path: p, context }) => {
        const mod = require(p);
        return { name, up: () => mod.up(context, Sequelize), down: () => (mod.down ? mod.down(context, Sequelize) : undefined) };
      },
    },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize, tableName: 'SequelizeData' }),
    logger: process.env.NODE_ENV === 'test' ? undefined : console,
  });
}

async function migrateUp() { return migrator().up(); }
async function migrateDownAll() { return migrator().down({ to: 0 }); }

module.exports = { migrator, seeder, migrateUp, migrateDownAll };
