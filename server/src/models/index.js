'use strict';
const { Sequelize, Op } = require('sequelize');
const config = require('../config');
const dbConfig = require('../config/database')[config.env] || require('../config/database').development;

const sequelize = new Sequelize(dbConfig.database, dbConfig.username, dbConfig.password, dbConfig);

const models = {
  ...require('./identity')(sequelize),
  ...require('./crm')(sequelize),
  ...require('./campaigns')(sequelize),
  ...require('./calls')(sequelize),
  ...require('./consultation')(sequelize),
};

// Associations. Foreign keys/constraints are declared on the columns themselves (models/helpers.fk),
// so associations are registered with constraints:false to avoid duplicate constraint definitions.
const c = { constraints: false };
const m = models;
m.Role.belongsToMany(m.Permission, { through: m.RolePermission, foreignKey: 'role_id', otherKey: 'permission_id', as: 'permissions', ...c });
m.Permission.belongsToMany(m.Role, { through: m.RolePermission, foreignKey: 'permission_id', otherKey: 'role_id', ...c });
m.User.belongsTo(m.Role, { foreignKey: 'role_id', as: 'role', ...c });
m.User.belongsTo(m.Department, { foreignKey: 'department_id', as: 'department', ...c });
m.User.belongsTo(m.Team, { foreignKey: 'team_id', as: 'team', ...c });
m.User.hasOne(m.VonageExtension, { foreignKey: 'user_id', as: 'extension', ...c });
m.VonageExtension.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });
m.Team.belongsTo(m.User, { foreignKey: 'leader_user_id', as: 'leader', ...c });
m.Team.belongsTo(m.Department, { foreignKey: 'department_id', as: 'department', ...c });
m.Team.hasMany(m.User, { foreignKey: 'team_id', as: 'members', ...c });
m.UserSession.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });
m.RefreshToken.belongsTo(m.UserSession, { foreignKey: 'session_id', as: 'session', ...c });
m.AgentStatusLog.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });
m.AuditLog.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });

m.Lead.belongsTo(m.User, { foreignKey: 'assigned_user_id', as: 'assignee', ...c });
m.Lead.belongsTo(m.User, { foreignKey: 'created_by', as: 'creator', ...c });
m.Lead.belongsTo(m.LeadStage, { foreignKey: 'stage_id', as: 'stage', ...c });
m.Lead.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.Lead.belongsTo(m.Contact, { foreignKey: 'contact_id', as: 'contact', ...c });
m.Lead.hasMany(m.LeadNote, { foreignKey: 'lead_id', as: 'notes', ...c });
m.Lead.hasMany(m.CallLog, { foreignKey: 'lead_id', as: 'calls', ...c });
m.Lead.belongsToMany(m.LeadTag, { through: m.LeadTagAssignment, foreignKey: 'lead_id', otherKey: 'tag_id', as: 'tags', ...c });
m.LeadTag.belongsToMany(m.Lead, { through: m.LeadTagAssignment, foreignKey: 'tag_id', otherKey: 'lead_id', ...c });
m.LeadNote.belongsTo(m.User, { foreignKey: 'user_id', as: 'author', ...c });
m.LeadAssignment.belongsTo(m.User, { foreignKey: 'assigned_to', as: 'assignee', ...c });
m.LeadAssignment.belongsTo(m.User, { foreignKey: 'assigned_by', as: 'assigner', ...c });
m.LeadStatusHistory.belongsTo(m.LeadStage, { foreignKey: 'from_stage_id', as: 'fromStage', ...c });
m.LeadStatusHistory.belongsTo(m.LeadStage, { foreignKey: 'to_stage_id', as: 'toStage', ...c });
m.LeadStatusHistory.belongsTo(m.User, { foreignKey: 'changed_by', as: 'changedBy', ...c });
m.FollowUp.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.FollowUp.belongsTo(m.User, { foreignKey: 'user_id', as: 'owner', ...c });
m.Escalation.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.Escalation.belongsTo(m.User, { foreignKey: 'raised_by', as: 'raiser', ...c });
m.Escalation.belongsTo(m.User, { foreignKey: 'assigned_to', as: 'approver', ...c });
m.DoNotCall.belongsTo(m.User, { foreignKey: 'added_by', as: 'addedBy', ...c });

m.Campaign.belongsTo(m.CallScript, { foreignKey: 'script_id', as: 'script', ...c });
m.Campaign.belongsToMany(m.User, { through: m.CampaignAgent, foreignKey: 'campaign_id', otherKey: 'user_id', as: 'agents', ...c });
m.User.belongsToMany(m.Campaign, { through: m.CampaignAgent, foreignKey: 'user_id', otherKey: 'campaign_id', as: 'campaigns', ...c });
m.Campaign.belongsToMany(m.DispositionType, { through: m.CampaignDisposition, foreignKey: 'campaign_id', otherKey: 'disposition_type_id', as: 'dispositions', ...c });
m.Campaign.hasMany(m.CampaignLead, { foreignKey: 'campaign_id', as: 'campaignLeads', ...c });
m.CampaignAgent.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });
m.CampaignAgent.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.CampaignLead.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.CampaignLead.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.CampaignLead.belongsTo(m.User, { foreignKey: 'assigned_user_id', as: 'assignee', ...c });
m.CampaignSession.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.CampaignSession.belongsTo(m.User, { foreignKey: 'user_id', as: 'user', ...c });
m.CampaignSession.belongsTo(m.CampaignLead, { foreignKey: 'current_campaign_lead_id', as: 'currentCampaignLead', ...c });

m.CallLog.belongsTo(m.User, { foreignKey: 'user_id', as: 'agent', ...c });
m.CallLog.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.CallLog.belongsTo(m.Contact, { foreignKey: 'contact_id', as: 'contact', ...c });
m.CallLog.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.CallLog.hasOne(m.CallDisposition, { foreignKey: 'call_id', as: 'disposition', ...c });
m.CallLog.hasMany(m.CallEvent, { foreignKey: 'call_id', as: 'events', ...c });
m.CallLog.hasMany(m.CallRecording, { foreignKey: 'call_id', as: 'recordings', ...c });
m.CallDisposition.belongsTo(m.DispositionType, { foreignKey: 'disposition_type_id', as: 'type', ...c });
m.CallDisposition.belongsTo(m.CallLog, { foreignKey: 'call_id', as: 'call', ...c });
m.DispositionType.belongsTo(m.LeadStage, { foreignKey: 'maps_to_stage_id', as: 'stage', ...c });
m.CallRecording.belongsTo(m.CallLog, { foreignKey: 'call_id', as: 'call', ...c });
m.CallRecording.belongsTo(m.User, { foreignKey: 'user_id', as: 'agent', ...c });
m.CallRecording.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.CallRecording.belongsTo(m.Campaign, { foreignKey: 'campaign_id', as: 'campaign', ...c });
m.CallRecording.hasMany(m.RecordingReview, { foreignKey: 'recording_id', as: 'reviews', ...c });
m.RecordingReview.belongsTo(m.User, { foreignKey: 'reviewer_id', as: 'reviewer', ...c });

m.Consultation.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.Consultation.belongsTo(m.User, { foreignKey: 'consultant_user_id', as: 'consultant', ...c });
m.Lead.hasMany(m.Consultation, { foreignKey: 'lead_id', as: 'consultations', ...c });
m.CustomerDocument.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.ApplicationTracking.belongsTo(m.Lead, { foreignKey: 'lead_id', as: 'lead', ...c });
m.ApplicationTracking.belongsTo(m.FundingScheme, { foreignKey: 'scheme_id', as: 'scheme', ...c });

module.exports = { sequelize, Sequelize, Op, ...models, models };
