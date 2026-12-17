'use strict';
const { fk, id, str, text, json, bool, int, date, enumOf, DataTypes } = require('./helpers');
const { AGENT_STATUSES, NOTIFICATION_TYPES } = require('../constants');

module.exports = (sequelize) => {
  const M = {};

  M.Role = sequelize.define('Role', {
    id, key: str(50, false, { unique: true }), name: str(100, false), description: str(255), is_system: bool(false),
  }, { tableName: 'roles' });

  M.Permission = sequelize.define('Permission', {
    id, key: str(100, false, { unique: true }), name: str(150, false), module: str(50, false),
  }, { tableName: 'permissions' });

  M.RolePermission = sequelize.define('RolePermission', {
    id, role_id: fk('roles', { allowNull: false }), permission_id: fk('permissions', { allowNull: false }),
  }, { tableName: 'role_permissions', indexes: [{ unique: true, fields: ['role_id', 'permission_id'], name: 'uq_role_permission' }] });

  M.Department = sequelize.define('Department', {
    id, name: str(120, false, { unique: true }), description: str(255),
  }, { tableName: 'departments' });

  M.Team = sequelize.define('Team', {
    id, name: str(120, false, { unique: true }), department_id: fk('departments'), leader_user_id: fk('users'),
    daily_call_target: int(0), description: str(255),
  }, { tableName: 'teams' });

  M.User = sequelize.define('User', {
    id,
    employee_id: str(30, false, { unique: true }),
    first_name: str(80, false), last_name: str(80, true), email: str(190, false, { unique: true }), phone: str(20),
    password_hash: str(100, false),
    role_id: fk('roles', { allowNull: false, onDelete: 'RESTRICT' }),
    department_id: fk('departments'), team_id: fk('teams'),
    status: enumOf(['active', 'inactive'], 'active'),
    daily_call_target: int(0),
    availability_status: enumOf(AGENT_STATUSES, 'offline'),
    availability_since: date(),
    failed_login_attempts: int(0), locked_until: date(), last_login_at: date(), last_seen_at: date(),
    password_changed_at: date(), must_change_password: bool(false),
    password_reset_token_hash: str(100), password_reset_expires_at: date(),
    preferences: json(),
    is_demo: bool(false),
  }, {
    tableName: 'users', paranoid: true,
    indexes: [{ fields: ['role_id'] }, { fields: ['team_id'] }, { fields: ['status'] }],
    defaultScope: { attributes: { exclude: ['password_hash', 'password_reset_token_hash'] } },
    scopes: { withSecrets: { attributes: { include: ['password_hash', 'password_reset_token_hash'] } } },
  });
  M.User.prototype.toJSON = function toJSON() {
    const v = { ...this.get() };
    delete v.password_hash; delete v.password_reset_token_hash;
    v.full_name = [v.first_name, v.last_name].filter(Boolean).join(' ');
    return v;
  };

  M.UserSession = sequelize.define('UserSession', {
    id, user_id: fk('users', { allowNull: false }), session_uuid: { type: DataTypes.STRING(36), allowNull: false, unique: true },
    ip_address: str(64), user_agent: str(255), started_at: date(false), last_seen_at: date(), ended_at: date(), end_reason: str(40),
  }, { tableName: 'user_sessions', indexes: [{ fields: ['user_id', 'started_at'] }] });

  M.RefreshToken = sequelize.define('RefreshToken', {
    id, user_id: fk('users', { allowNull: false }), session_id: fk('user_sessions', { allowNull: false }),
    token_hash: str(100, false, { unique: true }), expires_at: date(false), revoked_at: date(), replaced_by_id: int(null, true),
  }, { tableName: 'refresh_tokens', indexes: [{ fields: ['user_id'] }] });

  M.AgentStatusLog = sequelize.define('AgentStatusLog', {
    id, user_id: fk('users', { allowNull: false }), session_id: fk('user_sessions'),
    status: enumOf(AGENT_STATUSES, 'offline'), started_at: date(false), ended_at: date(), duration_seconds: int(null, true), reason: str(60),
  }, { tableName: 'agent_status_logs', updatedAt: false, indexes: [{ fields: ['user_id', 'started_at'] }, { fields: ['status'] }] });

  M.VonageExtension = sequelize.define('VonageExtension', {
    id, extension_number: str(20, false, { unique: true }), external_id: str(64), vonage_user_id: str(64),
    login_name: str(190), email: str(190), display_name: str(160), location_id: str(32), caller_id: str(32),
    dids: json(), handsets: json(), dnd_enabled: { type: DataTypes.BOOLEAN, allowNull: true },
    device_registration_status: enumOf(['registered', 'unregistered', 'unknown'], 'unknown'), device_checked_at: date(),
    user_id: { ...fk('users'), unique: true }, last_synced_at: date(), is_demo: bool(false),
  }, { tableName: 'vonage_extensions', indexes: [{ fields: ['vonage_user_id'] }] });

  M.IntegrationToken = sequelize.define('IntegrationToken', {
    id, provider: str(40, false, { unique: true }), access_token_enc: text(), refresh_token_enc: text(),
    access_expires_at: date(), refresh_expires_at: date(), last_error: str(255),
  }, { tableName: 'integration_tokens' });

  M.AuditLog = sequelize.define('AuditLog', {
    id, user_id: fk('users'), action: str(80, false), entity_type: str(60), entity_id: str(64),
    ip_address: str(64), user_agent: str(255), details: json(),
  }, { tableName: 'audit_logs', updatedAt: false, indexes: [{ fields: ['entity_type', 'entity_id'] }, { fields: ['user_id', 'created_at'] }, { fields: ['action'] }, { fields: ['created_at'] }] });

  M.CompanySetting = sequelize.define('CompanySetting', {
    id, key: str(80, false, { unique: true }), value: json(), updated_by: fk('users'),
  }, { tableName: 'company_settings' });

  M.Notification = sequelize.define('Notification', {
    id, user_id: fk('users', { allowNull: false }), type: enumOf(NOTIFICATION_TYPES, 'system'),
    title: str(200, false), body: str(1000), link: str(255), data: json(), read_at: date(), is_demo: bool(false),
  }, { tableName: 'notifications', updatedAt: false, indexes: [{ fields: ['user_id', 'read_at'] }, { fields: ['created_at'] }] });

  M.ApiSyncLog = sequelize.define('ApiSyncLog', {
    id, api: enumOf(['auth', 'telephony', 'call_recording', 'call_recording_india', 'provisioning', 'reports', 'integration_suite'], 'telephony'),
    operation: str(80, false), status: enumOf(['running', 'success', 'failed', 'partial'], 'running'),
    records_fetched: int(0), records_created: int(0), records_updated: int(0), error_message: str(500),
    window_start: date(), window_end: date(), started_at: date(false), finished_at: date(), triggered_by: fk('users'),
  }, { tableName: 'api_sync_logs', indexes: [{ fields: ['api', 'operation', 'started_at'] }] });

  M.WebhookEvent = sequelize.define('WebhookEvent', {
    id, provider: str(40, false), idempotency_key: str(191, false, { unique: true }), event_type: str(60),
    signature_valid: { type: DataTypes.BOOLEAN, allowNull: true }, payload: json(),
    status: enumOf(['received', 'processed', 'ignored', 'failed'], 'received'), error: str(500), processed_at: date(),
  }, { tableName: 'webhook_events', indexes: [{ fields: ['provider', 'created_at'] }, { fields: ['status'] }] });

  return M;
};
