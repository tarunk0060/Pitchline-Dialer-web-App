#!/usr/bin/env node
/* Generates docs/DATABASE_TABLES.md (columns, keys, indexes) and the Mermaid ER diagram from the Sequelize models. */
const fs = require('fs');
const path = require('path');
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
const { models, sequelize } = require('../server/src/models');

const tableName = (m) => { const t = m.getTableName(); return typeof t === 'string' ? t : t.tableName; };
const typeOf = (a) => { try { return a.type.toSql ? a.type.toSql() : String(a.type.key || a.type); } catch { return String(a.type.key || a.type); } };

const rels = []; let md = '# Database tables (generated)\n\nGenerated from the Sequelize models by `npm run docs:schema`. All DATETIME columns are stored in UTC.\n\n';
for (const m of Object.values(models)) {
  const t = tableName(m);
  md += `## ${t}\n\n| Column | Type | Null | Key / reference |\n|---|---|---|---|\n`;
  for (const [name, a] of Object.entries(m.getAttributes())) {
    const col = a.field || name;
    const key = a.primaryKey ? 'PK' : a.references ? `FK → ${a.references.model}.${a.references.key || 'id'} (${a.onDelete || 'SET NULL'})` : a.unique ? 'UNIQUE' : '';
    if (a.references) rels.push([a.references.model, t, col, a.allowNull !== false]);
    md += `| ${col} | ${typeOf(a)} | ${a.allowNull === false ? 'NO' : 'YES'} | ${key} |\n`;
  }
  const idx = (m.options.indexes || []).map((i) => `${i.unique ? 'UNIQUE ' : ''}(${i.fields.join(', ')})`);
  if (idx.length) md += `\nIndexes: ${idx.join('; ')}\n`;
  if (m.options.paranoid) md += '\nSoft delete: `deleted_at`\n';
  md += '\n';
}
let er = 'erDiagram\n';
for (const [parent, child, col, optional] of rels) er += `  ${parent} ${optional ? '|o' : '||'}--o{ ${child} : "${col}"\n`;
fs.writeFileSync(path.join(__dirname, '../docs/DATABASE_TABLES.md'), md);
fs.writeFileSync(path.join(__dirname, '../docs/erd.mmd'), er);
console.log(`Wrote ${Object.keys(models).length} tables and ${rels.length} relationships.`);
sequelize.close();
