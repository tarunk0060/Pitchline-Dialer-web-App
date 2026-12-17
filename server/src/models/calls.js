'use strict';
const { fk, id, str, text, json, bool, int, date, enumOf, DataTypes } = require('./helpers');

const STATUSES = ['initiating', 'ringing', 'connected', 'on_hold', 'ending', 'completed', 'busy', 'unanswered', 'failed'];

module.exports = (sequelize) => {
  const M = {};

  M.DispositionType = sequelize.define('DispositionType', {
    id, name: str(100, false, { unique: true }),
    category: enumOf(['connected_positive', 'connected_negative', 'callback', 'not_connected', 'invalid', 'dnc', 'other'], 'other'),
    sub_dispositions: json(), color: str(20),
    requires_follow_up: bool(false), marks_dnc: bool(false), is_connected_outcome: bool(false),
    campaign_lead_outcome: enumOf(['completed', 'retry', 'dnc'], 'completed'),
    maps_to_stage_id: fk('lead_stages'), sort_order: int(0), is_active: bool(true), is_system: bool(false),
  }, { tableName: 'disposition_types' });

  M.CallLog = sequelize.define('CallLog', {
    id,
    call_uuid: { type: DataTypes.STRING(36), allowNull: false, unique: true },
    client_request_id: str(64, true, { unique: true }), // idempotency key from the client
    provider: enumOf(['mock', 'vonage'], 'mock'),
    provider_call_id: str(128), provider_leg_id: str(128), provider_report_id: str(128),
    direction: enumOf(['inbound', 'outbound'], 'outbound'),
    status: enumOf(STATUSES, 'initiating'),
    user_id: fk('users'), extension_number: str(20),
    lead_id: fk('leads'), contact_id: fk('contacts'), campaign_id: fk('campaigns'), campaign_lead_id: fk('campaign_leads'),
    customer_number: str(20), from_number: str(40), to_number: str(40),
    started_at: date(false), ringing_at: date(), answered_at: date(), ended_at: date(),
    ring_duration_seconds: int(0), talk_duration_seconds: int(0), total_duration_seconds: int(0),
    end_reason: str(80), is_muted: bool(false), recording_available: bool(false),
    disposition_status: enumOf(['pending', 'submitted', 'not_required'], 'pending'),
    sync_source: enumOf(['app', 'provider_event', 'reports', 'mock'], 'app'),
    is_demo: bool(false),
  }, {
    tableName: 'call_logs',
    indexes: [
      { unique: true, fields: ['provider', 'provider_call_id'], name: 'uq_provider_call' },
      { unique: true, fields: ['provider', 'provider_report_id'], name: 'uq_provider_report' },
      { fields: ['user_id', 'started_at'] }, { fields: ['started_at'] }, { fields: ['customer_number'] },
      { fields: ['campaign_id', 'started_at'] }, { fields: ['lead_id'] }, { fields: ['status'] },
      { fields: ['user_id', 'disposition_status'] }, { fields: ['extension_number', 'started_at'] },
    ],
  });

  M.CallEvent = sequelize.define('CallEvent', {
    id, call_id: fk('call_logs', { allowNull: false }), event_type: str(40, false),
    from_status: str(20), to_status: str(20),
    source: enumOf(['mock', 'telephony_poll', 'vis_webhook', 'reports_sync', 'contactpad', 'user', 'system'], 'system'),
    provider_event_id: str(128), idempotency_key: str(191, false, { unique: true }),
    payload: json(), occurred_at: date(false),
  }, { tableName: 'call_events', updatedAt: false, indexes: [{ fields: ['call_id', 'occurred_at'] }] });

  M.CallRecording = sequelize.define('CallRecording', {
    id, call_id: fk('call_logs'),
    provider: enumOf(['mock', 'vonage_global', 'vonage_india'], 'mock'),
    provider_recording_id: str(64, false), provider_call_id: str(128),
    // Server-side only. Never serialised to clients (see toJSON below).
    provider_download_path: str(500),
    extension_number: str(20), caller_id: str(40), dnis: str(40), direction: str(20),
    started_at: date(), ended_at: date(), duration_ms: int(0), file_name: str(255), file_size_bytes: { type: DataTypes.BIGINT, allowNull: true },
    mime_type: str(60), lead_id: fk('leads'), user_id: fk('users'), campaign_id: fk('campaigns'),
    retention_until: date(), provider_deleted: bool(false), is_demo: bool(false),
  }, {
    tableName: 'call_recordings',
    indexes: [
      { unique: true, fields: ['provider', 'provider_recording_id'], name: 'uq_provider_recording' },
      { fields: ['call_id'] }, { fields: ['started_at'] }, { fields: ['user_id', 'started_at'] }, { fields: ['provider_call_id'] },
    ],
  });
  M.CallRecording.prototype.toJSON = function toJSON() {
    const v = { ...this.get() };
    delete v.provider_download_path;
    return v;
  };

  M.CallDisposition = sequelize.define('CallDisposition', {
    id, call_id: { ...fk('call_logs', { allowNull: false }), unique: true },
    disposition_type_id: fk('disposition_types', { allowNull: false, onDelete: 'RESTRICT' }),
    sub_disposition: str(100), notes: text(),
    interest_level: enumOf(['none', 'low', 'medium', 'high'], 'none'),
    follow_up_required: bool(false), follow_up_at: date(), updated_stage_id: fk('lead_stages'),
    user_id: fk('users'), lead_id: fk('leads'), duration_seconds: int(0),
  }, { tableName: 'call_dispositions', indexes: [{ fields: ['disposition_type_id', 'created_at'] }, { fields: ['user_id', 'created_at'] }] });

  M.RecordingReview = sequelize.define('RecordingReview', {
    id, recording_id: fk('call_recordings', { allowNull: false }), reviewer_id: fk('users'),
    rating: { type: DataTypes.TINYINT, allowNull: true }, notes: text(),
    criteria: json(), // e.g. {greeting:4, compliance:5, product_knowledge:3}
  }, { tableName: 'recording_reviews', indexes: [{ fields: ['recording_id'] }, { fields: ['reviewer_id', 'created_at'] }] });

  return M;
};
