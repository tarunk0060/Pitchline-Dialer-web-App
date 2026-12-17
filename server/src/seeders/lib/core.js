'use strict';
/**
 * Core reference data. Idempotent and safe for production:
 * roles, permissions, role-permission matrix, default lead stages, default dispositions, default settings.
 */
const {
  Role, Permission, RolePermission, LeadStage, DispositionType, CompanySetting, sequelize,
} = require('../../models');
const { ROLES, PERMISSIONS, ROLE_PERMISSIONS, DEFAULT_LEAD_STAGES, DEFAULT_DISPOSITIONS, DEFAULT_SETTINGS } = require('../../constants');

const ROLE_META = {
  [ROLES.SUPER_ADMIN]: ['Super Admin', 'Complete application access'],
  [ROLES.ADMIN]: ['Admin', 'Manages employees, campaigns, leads, dispositions and reports'],
  [ROLES.TEAM_LEADER]: ['Team Leader', 'Monitors and coaches an assigned team'],
  [ROLES.SALES_AGENT]: ['Sales Agent', 'Makes and receives calls and manages assigned leads'],
};

const titleCase = (s) => s.split(/[._]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

async function seedCore() {
  await sequelize.transaction(async (transaction) => {
    for (const [module, keys] of Object.entries(PERMISSIONS)) {
      for (const key of keys) {
        await Permission.findOrCreate({ where: { key }, defaults: { key, module, name: titleCase(key) }, transaction });
      }
    }
    const perms = await Permission.findAll({ transaction });
    const byKey = Object.fromEntries(perms.map((p) => [p.key, p.id]));

    for (const [key, [name, description]] of Object.entries(ROLE_META)) {
      const [role, createdRole] = await Role.findOrCreate({ where: { key }, defaults: { key, name, description, is_system: true }, transaction });
      if (createdRole) {
        // Only set defaults for newly created roles so admin customisations are preserved on re-seed.
        await RolePermission.bulkCreate(ROLE_PERMISSIONS[key].map((p) => ({ role_id: role.id, permission_id: byKey[p] })), { transaction });
      } else if (key === ROLES.SUPER_ADMIN) {
        const existing = new Set((await RolePermission.findAll({ where: { role_id: role.id }, transaction })).map((rp) => rp.permission_id));
        const missing = perms.filter((p) => !existing.has(p.id)).map((p) => ({ role_id: role.id, permission_id: p.id }));
        if (missing.length) await RolePermission.bulkCreate(missing, { transaction });
      }
    }

    for (const [i, s] of DEFAULT_LEAD_STAGES.entries()) {
      await LeadStage.findOrCreate({
        where: { key: s.key },
        defaults: {
          key: s.key, name: s.name, color: s.color, sort_order: (i + 1) * 10, is_qualified: !!s.isQualified,
          is_won: !!s.isWon, is_lost: !!s.isLost, is_closed: !!s.isClosed, is_system: true,
        },
        transaction,
      });
    }
    const stages = Object.fromEntries((await LeadStage.findAll({ transaction })).map((s) => [s.key, s.id]));

    for (const [i, d] of DEFAULT_DISPOSITIONS.entries()) {
      await DispositionType.findOrCreate({
        where: { name: d.name },
        defaults: {
          name: d.name, category: d.category, sub_dispositions: d.subs || [], requires_follow_up: !!d.followUp,
          marks_dnc: !!d.marksDnc, is_connected_outcome: !!d.connected, campaign_lead_outcome: d.outcome,
          maps_to_stage_id: d.stage ? stages[d.stage] : null, sort_order: (i + 1) * 10, is_system: true,
        },
        transaction,
      });
    }

    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      const [row, createdSetting] = await CompanySetting.findOrCreate({ where: { key }, defaults: { key, value }, transaction });
      if (!createdSetting) {
        // Add newly introduced keys without overwriting values the admin changed.
        const merged = { ...value, ...(row.value || {}) };
        if (JSON.stringify(merged) !== JSON.stringify(row.value)) await row.update({ value: merged }, { transaction });
      }
    }
  });
}

module.exports = { seedCore };
