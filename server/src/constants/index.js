'use strict';

const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  TEAM_LEADER: 'team_leader',
  SALES_AGENT: 'sales_agent',
};

/** All permission keys. Grouped by module; the module drives the UI matrix. */
const PERMISSIONS = {
  dashboard: ['dashboard.view', 'dashboard.admin'],
  calls: ['calls.make', 'calls.view_own', 'calls.view_team', 'calls.view_all', 'calls.export', 'calls.dispose', 'calls.mock_incoming'],
  leads: ['leads.view_own', 'leads.view_team', 'leads.view_all', 'leads.create', 'leads.update', 'leads.import', 'leads.assign', 'leads.export', 'leads.archive'],
  contacts: ['contacts.view', 'contacts.manage'],
  campaigns: ['campaigns.view', 'campaigns.manage', 'campaigns.work'],
  recordings: ['recordings.view_own', 'recordings.view_team', 'recordings.view_all', 'recordings.download', 'recordings.review'],
  followups: ['followups.manage_own', 'followups.view_team', 'followups.view_all'],
  consultations: ['consultations.view', 'consultations.manage'],
  schemes: ['schemes.view', 'schemes.manage'],
  employees: ['employees.view', 'employees.manage', 'extensions.manage', 'departments.manage', 'teams.manage_targets'],
  monitoring: ['monitoring.view'],
  reports: ['reports.view_own', 'reports.view_team', 'reports.view_all', 'reports.export'],
  notifications: ['notifications.announce'],
  escalations: ['escalations.create', 'escalations.approve'],
  settings: ['settings.view', 'settings.manage', 'settings.vonage', 'settings.security', 'settings.retention', 'dispositions.manage', 'stages.manage', 'scripts.manage', 'dnc.manage'],
  admin: ['roles.manage', 'audit.view'],
  privacy: ['phone.unmask'],
};
const ALL_PERMISSIONS = Object.values(PERMISSIONS).flat();

const ROLE_PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: ALL_PERMISSIONS,
  [ROLES.ADMIN]: ALL_PERMISSIONS.filter((p) => !['roles.manage', 'settings.vonage', 'settings.security', 'settings.retention', 'audit.view'].includes(p)),
  [ROLES.TEAM_LEADER]: [
    'dashboard.view', 'calls.make', 'calls.view_own', 'calls.view_team', 'calls.dispose', 'calls.mock_incoming',
    'leads.view_own', 'leads.view_team', 'leads.create', 'leads.update', 'leads.assign',
    'contacts.view', 'campaigns.view', 'campaigns.work',
    'recordings.view_own', 'recordings.view_team', 'recordings.review',
    'followups.manage_own', 'followups.view_team', 'consultations.view', 'consultations.manage', 'schemes.view',
    'employees.view', 'teams.manage_targets', 'monitoring.view', 'reports.view_own', 'reports.view_team',
    'escalations.create', 'escalations.approve', 'settings.view',
  ],
  [ROLES.SALES_AGENT]: [
    'dashboard.view', 'calls.make', 'calls.view_own', 'calls.dispose', 'calls.mock_incoming',
    'leads.view_own', 'leads.create', 'leads.update', 'contacts.view', 'campaigns.view', 'campaigns.work',
    'recordings.view_own', 'followups.manage_own', 'consultations.view', 'schemes.view',
    'reports.view_own', 'escalations.create', 'settings.view',
  ],
};

/** Call state machine (spec section 7). `idle` is a client-only state. */
const CALL_STATUS = {
  INITIATING: 'initiating', RINGING: 'ringing', CONNECTED: 'connected', ON_HOLD: 'on_hold', ENDING: 'ending',
  COMPLETED: 'completed', BUSY: 'busy', UNANSWERED: 'unanswered', FAILED: 'failed',
};
const ACTIVE_CALL_STATUSES = ['initiating', 'ringing', 'connected', 'on_hold', 'ending'];
const TERMINAL_CALL_STATUSES = ['completed', 'busy', 'unanswered', 'failed'];
const CALL_TRANSITIONS = {
  initiating: ['ringing', 'connected', 'ending', 'completed', 'busy', 'unanswered', 'failed'],
  ringing: ['connected', 'ending', 'completed', 'busy', 'unanswered', 'failed'],
  connected: ['on_hold', 'ending', 'completed', 'failed'],
  on_hold: ['connected', 'ending', 'completed', 'failed'],
  ending: ['completed', 'busy', 'unanswered', 'failed'],
  completed: [], busy: [], unanswered: [], failed: [],
};

const AGENT_STATUSES = ['available', 'busy', 'on_call', 'break', 'lunch', 'meeting', 'offline', 'after_call_work'];

const DEFAULT_LEAD_STAGES = [
  { key: 'new_lead', name: 'New Lead', color: '#64748b' },
  { key: 'assigned', name: 'Assigned', color: '#6366f1' },
  { key: 'contacted', name: 'Contacted', color: '#0ea5e9' },
  { key: 'interested', name: 'Interested', color: '#22c55e' },
  { key: 'not_interested', name: 'Not Interested', color: '#ef4444', isLost: true },
  { key: 'qualified', name: 'Qualified', color: '#14b8a6', isQualified: true },
  { key: 'consultation_scheduled', name: 'Consultation Scheduled', color: '#8b5cf6', isQualified: true },
  { key: 'consultation_completed', name: 'Consultation Completed', color: '#7c3aed', isQualified: true },
  { key: 'documents_pending', name: 'Documents Pending', color: '#f59e0b', isQualified: true },
  { key: 'documents_received', name: 'Documents Received', color: '#d97706', isQualified: true },
  { key: 'proposal_shared', name: 'Proposal Shared', color: '#0891b2', isQualified: true },
  { key: 'negotiation', name: 'Negotiation', color: '#0e7490', isQualified: true },
  { key: 'converted', name: 'Converted', color: '#16a34a', isQualified: true, isWon: true },
  { key: 'application_submitted', name: 'Application Submitted', color: '#15803d', isQualified: true, isWon: true },
  { key: 'funding_approved', name: 'Funding Approved', color: '#166534', isQualified: true, isWon: true },
  { key: 'lost', name: 'Lost', color: '#dc2626', isLost: true },
  { key: 'closed', name: 'Closed', color: '#475569', isClosed: true },
];

/**
 * Default dispositions. `outcome` drives campaign-lead handling:
 *  completed = no more attempts, retry = schedule next attempt, dnc = add to Do Not Call list.
 */
const DEFAULT_DISPOSITIONS = [
  { name: 'Interested', category: 'connected_positive', outcome: 'completed', stage: 'interested', connected: true, subs: ['Wants loan details', 'Wants subsidy details', 'Wants consultation'] },
  { name: 'Not Interested', category: 'connected_negative', outcome: 'completed', stage: 'not_interested', connected: true, subs: ['Price', 'No requirement', 'Already has advisor'] },
  { name: 'Callback Requested', category: 'callback', outcome: 'retry', connected: true, followUp: true, stage: 'contacted', subs: ['Busy right now', 'Call in evening', 'Call next week'] },
  { name: 'No Answer', category: 'not_connected', outcome: 'retry' },
  { name: 'Busy', category: 'not_connected', outcome: 'retry' },
  { name: 'Switched Off', category: 'not_connected', outcome: 'retry' },
  { name: 'Invalid Number', category: 'invalid', outcome: 'completed' },
  { name: 'Wrong Number', category: 'invalid', outcome: 'completed', connected: true },
  { name: 'Customer Unavailable', category: 'callback', outcome: 'retry', connected: true },
  { name: 'Not Eligible', category: 'connected_negative', outcome: 'completed', connected: true, stage: 'not_interested' },
  { name: 'Consultation Required', category: 'connected_positive', outcome: 'completed', connected: true, followUp: true, stage: 'qualified' },
  { name: 'Documents Requested', category: 'connected_positive', outcome: 'completed', connected: true, followUp: true, stage: 'documents_pending' },
  { name: 'Already Applied', category: 'connected_negative', outcome: 'completed', connected: true },
  { name: 'Converted', category: 'connected_positive', outcome: 'completed', connected: true, stage: 'converted' },
  { name: 'Do Not Call', category: 'dnc', outcome: 'dnc', connected: true, marksDnc: true },
  { name: 'Language Barrier', category: 'connected_negative', outcome: 'retry', connected: true, subs: ['Hindi', 'Tamil', 'Telugu', 'Marathi', 'Bengali', 'Other'] },
  { name: 'Other', category: 'other', outcome: 'completed' },
];

const NOTIFICATION_TYPES = ['incoming_call', 'missed_call', 'lead_assigned', 'callback_reminder', 'callback_overdue', 'campaign_assigned', 'announcement', 'sync_failed', 'api_issue', 'escalation', 'system'];

const DEFAULT_SETTINGS = {
  company: { name: 'Pitchline', legal_name: '', address: '', phone: '', email: '', website: '' },
  branding: { app_name: 'Pitchline', primary_color: '#E8590C', logo_path: null },
  timezone: { display_timezone: 'Asia/Kolkata' },
  calling: {
    default_country_code: 'IN',
    require_disposition: true,
    calling_hours_start: '09:00',
    calling_hours_end: '20:00',
    calling_days: [1, 2, 3, 4, 5, 6],
    enforce_calling_hours_manual: false,
    max_attempts_per_number_per_day: 3,
    auto_dial_verified: false,
    recording_disclosure_enabled: true,
    recording_disclosure_text: 'This call may be recorded for quality and training purposes.',
  },
  campaign_defaults: { max_attempts: 3, retry_interval_minutes: 120, daily_target: 60, auto_dial_delay_seconds: 10 },
  notifications: { callback_reminder_minutes: 10, notify_team_leader_on_overdue: true },
  vonage: { recording_api: null, account_label: '' },
  recording_access: { agents_view_own: true, team_leaders_view_team: true, download_roles: ['super_admin', 'admin'], audit_playback: true },
  retention: { call_logs_days: 730, recordings_metadata_days: 365, audit_logs_days: 1095, notifications_days: 90, webhook_events_days: 30 },
  security: { max_failed_logins: 5, lockout_minutes: 15, session_idle_timeout_minutes: 480, mask_phone_numbers: true, password_min_length: 8 },
};

const INTERESTED_SERVICES = ['Business Loan', 'MSME Loan', 'Government Subsidy', 'Startup Funding', 'Working Capital', 'Business Consultation', 'MSME Registration', 'Project Report', 'Business Expansion Advisory'];

module.exports = {
  ROLES, PERMISSIONS, ALL_PERMISSIONS, ROLE_PERMISSIONS, CALL_STATUS, ACTIVE_CALL_STATUSES, TERMINAL_CALL_STATUSES,
  CALL_TRANSITIONS, AGENT_STATUSES, DEFAULT_LEAD_STAGES, DEFAULT_DISPOSITIONS, NOTIFICATION_TYPES, DEFAULT_SETTINGS, INTERESTED_SERVICES,
};
