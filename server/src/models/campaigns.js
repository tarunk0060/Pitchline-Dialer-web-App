'use strict';
const { fk, id, str, text, json, bool, int, date, enumOf, DataTypes } = require('./helpers');

module.exports = (sequelize) => {
  const M = {};

  M.CallScript = sequelize.define('CallScript', {
    id, name: str(150, false), content: text(false),
    faqs: json(), // [{question, answer}]
    objections: json(), // [{objection, response}]
    is_active: bool(true), created_by: fk('users'),
  }, { tableName: 'call_scripts', paranoid: true });

  M.Campaign = sequelize.define('Campaign', {
    id, name: str(150, false, { unique: true }), description: text(),
    status: enumOf(['draft', 'active', 'paused', 'completed', 'archived'], 'draft'),
    priority: enumOf(['low', 'medium', 'high', 'urgent'], 'medium'),
    start_date: { type: DataTypes.DATEONLY, allowNull: true }, end_date: { type: DataTypes.DATEONLY, allowNull: true },
    calling_hours_start: { type: DataTypes.STRING(5), allowNull: false, defaultValue: '09:00' },
    calling_hours_end: { type: DataTypes.STRING(5), allowNull: false, defaultValue: '20:00' },
    calling_days: json(), // ISO weekdays 1=Mon..7=Sun
    max_attempts: int(3), retry_interval_minutes: int(120), daily_target: int(0),
    dialing_mode: enumOf(['preview', 'power'], 'preview'),
    auto_dial_enabled: bool(false), auto_dial_delay_seconds: int(10),
    require_disposition: bool(true),
    distribution_method: enumOf(['manual', 'round_robin', 'workload'], 'manual'),
    script_id: fk('call_scripts'), created_by: fk('users'), is_demo: bool(false),
  }, { tableName: 'campaigns', paranoid: true, indexes: [{ fields: ['status'] }] });

  M.CampaignAgent = sequelize.define('CampaignAgent', {
    id, campaign_id: fk('campaigns', { allowNull: false }), user_id: fk('users', { allowNull: false }),
    daily_target: int(0), is_active: bool(true),
  }, { tableName: 'campaign_agents', indexes: [{ unique: true, fields: ['campaign_id', 'user_id'], name: 'uq_campaign_agent' }] });

  M.CampaignLead = sequelize.define('CampaignLead', {
    id, campaign_id: fk('campaigns', { allowNull: false }), lead_id: fk('leads', { allowNull: false }),
    assigned_user_id: fk('users'),
    status: enumOf(['pending', 'in_progress', 'completed', 'exhausted', 'do_not_call', 'removed'], 'pending'),
    attempts: int(0), last_attempt_at: date(), next_attempt_at: date(),
    locked_by_user_id: fk('users'), locked_at: date(),
    last_disposition_type_id: fk('disposition_types'), priority: int(0),
  }, {
    tableName: 'campaign_leads',
    indexes: [
      { unique: true, fields: ['campaign_id', 'lead_id'], name: 'uq_campaign_lead' },
      { fields: ['campaign_id', 'status', 'next_attempt_at'], name: 'ix_campaign_queue' },
      { fields: ['locked_by_user_id'] },
    ],
  });

  M.CampaignDisposition = sequelize.define('CampaignDisposition', {
    id, campaign_id: fk('campaigns', { allowNull: false }), disposition_type_id: fk('disposition_types', { allowNull: false }),
  }, { tableName: 'campaign_dispositions', updatedAt: false, indexes: [{ unique: true, fields: ['campaign_id', 'disposition_type_id'], name: 'uq_campaign_disposition' }] });

  M.CampaignSession = sequelize.define('CampaignSession', {
    id, campaign_id: fk('campaigns', { allowNull: false }), user_id: fk('users', { allowNull: false }),
    status: enumOf(['active', 'paused', 'stopped'], 'active'), mode: enumOf(['preview', 'power'], 'preview'),
    started_at: date(false), paused_at: date(), ended_at: date(), total_paused_seconds: int(0),
    calls_completed: int(0), leads_skipped: int(0), current_campaign_lead_id: fk('campaign_leads'),
  }, { tableName: 'campaign_sessions', indexes: [{ fields: ['user_id', 'status'] }, { fields: ['campaign_id', 'started_at'] }] });

  return M;
};
