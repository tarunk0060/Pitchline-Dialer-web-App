'use strict';
/**
 * Initial schema (v1). Builds every table from the Sequelize model definitions so the models, the
 * migration and database/schema.sql (generated from a migrated database) can never drift apart.
 *
 * Steps: 1) create each table without foreign keys, 2) add indexes, 3) add every foreign key
 * constraint. Doing foreign keys last allows circular references (users.team_id <-> teams.leader_user_id).
 *
 * IMPORTANT: this file is the v1 baseline. Future schema changes must be added as NEW migration files
 * that use explicit queryInterface calls (addColumn, addIndex, ...), never by editing this one.
 */
const { models } = require('../models');

const TABLE_OPTIONS = { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci', engine: 'InnoDB' };

function tableName(model) {
  const t = model.getTableName();
  return typeof t === 'string' ? t : t.tableName;
}

function columnsFor(model) {
  const attrs = model.getAttributes();
  const cols = {};
  const fks = [];
  for (const [name, def] of Object.entries(attrs)) {
    const field = def.field || name;
    const { references, onDelete, onUpdate, Model, fieldName, _modelAttribute, ...rest } = def;
    if (references) fks.push({ field, references, onDelete, onUpdate });
    cols[field] = rest;
  }
  return { cols, fks };
}

module.exports = {
  async up(queryInterface) {
    const list = Object.values(models);
    for (const model of list) {
      const { cols } = columnsFor(model);
      await queryInterface.createTable(tableName(model), cols, TABLE_OPTIONS);
    }
    for (const model of list) {
      for (const idx of model.options.indexes || []) {
        const name = idx.name || `ix_${tableName(model)}_${idx.fields.join('_')}`.slice(0, 64);
        await queryInterface.addIndex(tableName(model), idx.fields, { name, unique: !!idx.unique });
      }
    }
    for (const model of list) {
      const { fks } = columnsFor(model);
      for (const fkDef of fks) {
        const t = tableName(model);
        await queryInterface.addConstraint(t, {
          fields: [fkDef.field],
          type: 'foreign key',
          name: `fk_${t}_${fkDef.field}`.slice(0, 64),
          references: { table: fkDef.references.model, field: fkDef.references.key || 'id' },
          onDelete: fkDef.onDelete || 'SET NULL',
          onUpdate: fkDef.onUpdate || 'CASCADE',
        });
      }
    }
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const model of Object.values(models).reverse()) {
      await queryInterface.dropTable(tableName(model));
    }
    await queryInterface.sequelize.query('SET FOREIGN_KEY_CHECKS = 1');
  },
};
