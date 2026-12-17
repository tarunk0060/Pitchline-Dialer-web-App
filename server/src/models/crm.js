'use strict';
const { fk, id, str, text, json, bool, int, date, enumOf, DataTypes } = require('./helpers');

module.exports = (sequelize) => {
  const M = {};

  M.Contact = sequelize.define('Contact', {
    id, name: str(160, false), phone: str(20, false), phone_normalized: str(20, false), alternate_phone: str(20),
    email: str(190), company_name: str(190), designation: str(120), city: str(100), state: str(100),
    notes: text(), created_by: fk('users'), is_demo: bool(false),
  }, { tableName: 'contacts', paranoid: true, indexes: [{ fields: ['phone_normalized'] }, { fields: ['name'] }] });

  M.LeadStage = sequelize.define('LeadStage', {
    id, key: str(60, false, { unique: true }), name: str(100, false), color: str(20), sort_order: int(0),
    is_qualified: bool(false), is_won: bool(false), is_lost: bool(false), is_closed: bool(false),
    is_active: bool(true), is_system: bool(false),
  }, { tableName: 'lead_stages' });

  M.Lead = sequelize.define('Lead', {
    id,
    lead_code: str(20, true, { unique: true }),
    customer_name: str(160, false),
    phone: str(20, false), phone_normalized: str(20, false), alternate_phone: str(20),
    email: str(190), business_name: str(190), business_type: str(80), industry: str(100),
    city: str(100), state: str(100),
    business_registration_status: enumOf(['registered', 'not_registered', 'in_progress', 'unknown'], 'unknown'),
    msme_registration_status: enumOf(['registered', 'not_registered', 'in_progress', 'unknown'], 'unknown'),
    annual_turnover_range: str(60), business_age: str(40),
    funding_requirement: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    funding_purpose: str(255), existing_loan_info: str(500), interested_services: json(),
    lead_source: str(80),
    assigned_user_id: fk('users'), campaign_id: fk('campaigns'), stage_id: fk('lead_stages', { allowNull: false, onDelete: 'RESTRICT' }),
    contact_id: fk('contacts'),
    priority: enumOf(['low', 'medium', 'high', 'urgent'], 'medium'),
    follow_up_at: date(),
    contact_permission: enumOf(['granted', 'pending', 'revoked', 'unknown'], 'unknown'),
    interest_level: enumOf(['none', 'low', 'medium', 'high'], 'none', true),
    last_contacted_at: date(), call_count: int(0),
    is_archived: bool(false), archived_at: date(),
    created_by: fk('users'), is_demo: bool(false),
  }, {
    tableName: 'leads', paranoid: true,
    indexes: [
      { fields: ['phone_normalized'] }, { fields: ['assigned_user_id', 'stage_id'] }, { fields: ['campaign_id'] },
      { fields: ['stage_id'] }, { fields: ['follow_up_at'] }, { fields: ['created_at'] }, { fields: ['is_archived'] },
      { fields: ['customer_name'] }, { fields: ['business_name'] },
    ],
  });

  M.LeadNote = sequelize.define('LeadNote', {
    id, lead_id: fk('leads', { allowNull: false }), user_id: fk('users'), call_id: fk('call_logs'),
    note_type: enumOf(['note', 'call', 'consultation', 'system'], 'note'), body: text(false),
  }, { tableName: 'lead_notes', indexes: [{ fields: ['lead_id', 'created_at'] }] });

  M.LeadAssignment = sequelize.define('LeadAssignment', {
    id, lead_id: fk('leads', { allowNull: false }), assigned_to: fk('users', { allowNull: false }), assigned_by: fk('users'),
    method: enumOf(['manual', 'round_robin', 'workload', 'import', 'campaign'], 'manual'),
    assigned_at: date(false), unassigned_at: date(),
  }, { tableName: 'lead_assignments', updatedAt: false, indexes: [{ fields: ['lead_id'] }, { fields: ['assigned_to', 'assigned_at'] }] });

  M.LeadStatusHistory = sequelize.define('LeadStatusHistory', {
    id, lead_id: fk('leads', { allowNull: false }), from_stage_id: fk('lead_stages'), to_stage_id: fk('lead_stages', { allowNull: false, onDelete: 'RESTRICT' }),
    changed_by: fk('users'), call_id: fk('call_logs'), reason: str(255),
  }, { tableName: 'lead_status_history', updatedAt: false, indexes: [{ fields: ['lead_id', 'created_at'] }, { fields: ['to_stage_id', 'created_at'] }] });

  M.LeadTag = sequelize.define('LeadTag', {
    id, name: str(60, false, { unique: true }), color: str(20),
  }, { tableName: 'lead_tags' });

  M.LeadTagAssignment = sequelize.define('LeadTagAssignment', {
    id, lead_id: fk('leads', { allowNull: false }), tag_id: fk('lead_tags', { allowNull: false }),
  }, { tableName: 'lead_tag_assignments', updatedAt: false, indexes: [{ unique: true, fields: ['lead_id', 'tag_id'], name: 'uq_lead_tag' }] });

  M.DoNotCall = sequelize.define('DoNotCall', {
    id, phone_normalized: str(20, false, { unique: true }), reason: str(255),
    source: enumOf(['customer_request', 'disposition', 'admin', 'import', 'regulatory'], 'admin'),
    added_by: fk('users'), expires_at: date(),
  }, { tableName: 'do_not_call_list' });

  M.ContactPermission = sequelize.define('ContactPermission', {
    id, lead_id: fk('leads'), phone_normalized: str(20, false),
    permission: enumOf(['granted', 'revoked'], 'granted'), channel: enumOf(['call', 'sms', 'whatsapp', 'email'], 'call'),
    source: str(80), recorded_by: fk('users'), notes: str(500),
  }, { tableName: 'contact_permissions', updatedAt: false, indexes: [{ fields: ['phone_normalized', 'created_at'] }, { fields: ['lead_id'] }] });

  M.FollowUp = sequelize.define('FollowUp', {
    id, lead_id: fk('leads'), user_id: fk('users', { allowNull: false }), created_by: fk('users'), call_id: fk('call_logs'),
    title: str(200, false), notes: text(), due_at: date(false), reminder_at: date(),
    priority: enumOf(['low', 'medium', 'high', 'urgent'], 'medium'),
    status: enumOf(['pending', 'completed', 'cancelled'], 'pending'), completed_at: date(),
    reminder_sent_at: date(), overdue_notified_at: date(), is_demo: bool(false),
  }, { tableName: 'follow_ups', indexes: [{ fields: ['user_id', 'status', 'due_at'] }, { fields: ['status', 'reminder_at'] }, { fields: ['lead_id'] }] });

  M.Escalation = sequelize.define('Escalation', {
    id, lead_id: fk('leads'), call_id: fk('call_logs'), raised_by: fk('users', { allowNull: false }), assigned_to: fk('users'),
    reason: str(500, false), status: enumOf(['open', 'approved', 'rejected'], 'open'),
    resolution_notes: str(500), resolved_by: fk('users'), resolved_at: date(),
  }, { tableName: 'escalations', indexes: [{ fields: ['assigned_to', 'status'] }] });

  return M;
};
