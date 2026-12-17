'use strict';
const { z } = require('zod');
const { AGENT_STATUSES } = require('../constants');

const id = z.coerce.number().int().positive();
const optStr = (max = 255) => z.string().trim().max(max).optional().nullable().transform((v) => (v === '' ? null : v));
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const isoDate = z.coerce.date();
const priority = z.enum(['low', 'medium', 'high', 'urgent']);
const regStatus = z.enum(['registered', 'not_registered', 'in_progress', 'unknown']);

const params = { id: z.object({ id }) };

const auth = {
  login: z.object({ email: z.string().trim().email(), password: z.string().min(1).max(200) }),
  forgot: z.object({ email: z.string().trim().email() }),
  reset: z.object({ token: z.string().min(10).max(200), password: z.string().min(8).max(200) }),
  change: z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(8).max(200) }),
  preferences: z.object({ theme: z.enum(['light', 'dark']).optional(), sidebarCollapsed: z.boolean().optional(), dialerDocked: z.boolean().optional(), notificationSound: z.boolean().optional(), defaultCountry: z.string().length(2).optional() }),
};

const employee = {
  create: z.object({
    employee_id: z.string().trim().min(1).max(30), first_name: z.string().trim().min(1).max(80), last_name: optStr(80), email: z.string().trim().email().max(190),
    phone: optStr(20), role_id: id, department_id: id.optional().nullable(), team_id: id.optional().nullable(), daily_call_target: z.coerce.number().int().min(0).max(1000).optional(),
    password: z.string().min(8).max(200).optional(), extension_id: id.optional().nullable(),
  }),
  update: z.object({
    first_name: z.string().trim().min(1).max(80).optional(), last_name: optStr(80), email: z.string().trim().email().max(190).optional(), phone: optStr(20),
    role_id: id.optional(), department_id: id.optional().nullable(), team_id: id.optional().nullable(), daily_call_target: z.coerce.number().int().min(0).max(1000).optional(),
    status: z.enum(['active', 'inactive']).optional(),
  }),
  resetPassword: z.object({ password: z.string().min(8).max(200).optional() }),
  extension: z.object({ extension_id: id.nullable() }),
  team: z.object({ name: z.string().trim().min(1).max(120), department_id: id.optional().nullable(), leader_user_id: id.optional().nullable(), daily_call_target: z.coerce.number().int().min(0).max(100000).optional(), description: optStr() }),
  department: z.object({ name: z.string().trim().min(1).max(120), description: optStr() }),
  manualExtension: z.object({ extension_number: z.string().trim().regex(/^[0-9]{2,10}$/), display_name: optStr(160) }),
};

const leadBase = {
  customer_name: z.string().trim().min(1).max(160), phone: z.string().trim().min(5).max(25), alternate_phone: optStr(25), email: z.string().trim().email().max(190).optional().nullable().or(z.literal('').transform(() => null)),
  business_name: optStr(190), business_type: optStr(80), industry: optStr(100), city: optStr(100), state: optStr(100),
  business_registration_status: regStatus.optional(), msme_registration_status: regStatus.optional(), annual_turnover_range: optStr(60), business_age: optStr(40),
  funding_requirement: z.coerce.number().min(0).max(1e12).optional().nullable(), funding_purpose: optStr(255), existing_loan_info: optStr(500),
  interested_services: z.array(z.string().max(80)).max(20).optional().nullable(), lead_source: optStr(80), priority: priority.optional(),
  follow_up_at: isoDate.optional().nullable(), contact_permission: z.enum(['granted', 'pending', 'revoked', 'unknown']).optional(),
  interest_level: z.enum(['none', 'low', 'medium', 'high']).optional(), campaign_id: id.optional().nullable(), assigned_user_id: id.optional().nullable(),
  stage_id: id.optional(), tag_ids: z.array(id).max(50).optional(), contact_id: id.optional().nullable(), stage_reason: optStr(255),
};
const lead = {
  create: z.object(leadBase),
  update: z.object(leadBase).partial(),
  assign: z.object({ lead_ids: z.array(id).min(1).max(5000), user_ids: z.array(id).min(1).max(200), method: z.enum(['manual', 'round_robin', 'workload']).default('manual') }),
  note: z.object({ body: z.string().trim().min(1).max(5000) }),
  stage: z.object({ stage_id: id, reason: optStr(255) }),
  archive: z.object({ archived: z.boolean() }),
  importCommit: z.object({
    importId: z.string().min(1).max(100), mapping: z.record(z.string(), z.string()), duplicateStrategy: z.enum(['skip', 'update']).default('skip'),
    campaignId: id.optional().nullable(), assignment: z.object({ method: z.enum(['manual', 'round_robin', 'workload']), userIds: z.array(id).max(200) }).optional().nullable(),
  }),
  tag: z.object({ name: z.string().trim().min(1).max(60), color: optStr(20) }),
};

const contact = {
  save: z.object({ name: z.string().trim().min(1).max(160), phone: z.string().trim().min(5).max(25), alternate_phone: optStr(25), email: z.string().trim().email().optional().nullable().or(z.literal('').transform(() => null)), company_name: optStr(190), designation: optStr(120), city: optStr(100), state: optStr(100), notes: optStr(2000) }),
};

const campaign = {
  save: z.object({
    name: z.string().trim().min(1).max(150), description: optStr(5000), status: z.enum(['draft', 'active', 'paused', 'completed', 'archived']).optional(), priority: priority.optional(),
    start_date: dateStr.optional().nullable(), end_date: dateStr.optional().nullable(), calling_hours_start: hhmm.optional(), calling_hours_end: hhmm.optional(),
    calling_days: z.array(z.number().int().min(1).max(7)).max(7).optional(), max_attempts: z.coerce.number().int().min(1).max(20).optional(),
    retry_interval_minutes: z.coerce.number().int().min(5).max(10080).optional(), daily_target: z.coerce.number().int().min(0).max(100000).optional(),
    dialing_mode: z.enum(['preview', 'power']).optional(), auto_dial_enabled: z.boolean().optional(), auto_dial_delay_seconds: z.coerce.number().int().min(3).max(120).optional(),
    require_disposition: z.boolean().optional(), distribution_method: z.enum(['manual', 'round_robin', 'workload']).optional(), script_id: id.optional().nullable(),
    agent_ids: z.array(id).max(500).optional(), disposition_ids: z.array(id).max(200).optional(),
  }),
  addLeads: z.object({ lead_ids: z.array(id).min(1).max(5000), assign: z.boolean().default(false), method: z.enum(['round_robin', 'workload', 'manual']).optional(), user_ids: z.array(id).optional() }),
  session: z.object({ mode: z.enum(['preview', 'power']).optional() }),
};

const call = {
  dial: z.object({ phone: z.string().trim().max(25).optional(), leadId: id.optional(), contactId: id.optional(), campaignLeadId: id.optional(), callId: id.optional(), clientRequestId: z.string().uuid().optional() })
    .refine((v) => v.phone || v.leadId || v.contactId || v.campaignLeadId || v.callId, 'Provide a phone number or a record to call'),
  action: z.object({ digits: z.string().max(32).optional(), target: z.string().max(40).optional(), targetType: z.enum(['pstn', 'extension']).optional() }),
  disposition: z.object({
    disposition_type_id: id, sub_disposition: optStr(100), notes: optStr(5000), interest_level: z.enum(['none', 'low', 'medium', 'high']).optional(),
    follow_up_required: z.boolean().optional(), follow_up_at: isoDate.optional().nullable(), follow_up_priority: priority.optional(), updated_stage_id: id.optional().nullable(),
  }),
  mockIncoming: z.object({ userId: id.optional(), phone: z.string().max(25).optional() }),
  contactPadEvent: z.object({ type: z.enum(['CALL_START', 'CALL_ANSWER', 'CALL_END']), data: z.object({ id: z.union([z.string(), z.number()]).transform(String), direction: z.string().optional(), phoneNumber: z.string().optional(), answerDate: z.string().optional().nullable(), endDate: z.string().optional().nullable() }).passthrough() }),
};

const status = { set: z.object({ status: z.enum(AGENT_STATUSES.filter((s) => !['on_call', 'after_call_work', 'offline'].includes(s))) }) };

const followUp = {
  create: z.object({ lead_id: id.optional().nullable(), user_id: id.optional(), title: z.string().trim().min(1).max(200), notes: optStr(5000), due_at: isoDate, reminder_at: isoDate.optional().nullable(), priority: priority.optional() }),
  update: z.object({ title: z.string().trim().min(1).max(200).optional(), notes: optStr(5000), due_at: isoDate.optional(), reminder_at: isoDate.optional().nullable(), priority: priority.optional(), status: z.enum(['pending', 'completed', 'cancelled']).optional() }),
};

const recording = { review: z.object({ rating: z.coerce.number().int().min(1).max(5).optional().nullable(), notes: optStr(5000), criteria: z.record(z.string().max(40), z.coerce.number().int().min(1).max(5)).optional() }) };

const consultation = {
  save: z.object({
    lead_id: id, consultant_user_id: id.optional().nullable(), scheduled_at: isoDate.optional().nullable(), duration_minutes: z.coerce.number().int().min(5).max(600).optional().nullable(),
    mode: z.enum(['phone', 'video', 'in_person']).optional(), status: z.enum(['scheduled', 'completed', 'cancelled', 'no_show']).optional(),
    business_profile: optStr(10000), growth_requirements: optStr(10000), funding_requirements: optStr(10000), interested_services: z.array(z.string().max(80)).max(20).optional().nullable(),
    notes: optStr(10000), internal_remarks: optStr(10000), document_checklist: z.array(z.object({ name: z.string().max(120), status: z.enum(['required', 'requested', 'received', 'verified', 'rejected']) })).max(50).optional().nullable(),
    application_status: z.enum(['not_started', 'preparing', 'submitted', 'under_review', 'approved', 'rejected']).optional(),
  }),
  application: z.object({
    lead_id: id, consultation_id: id.optional().nullable(), scheme_id: id.optional().nullable(), application_type: z.string().trim().min(1).max(120), lender_or_agency: optStr(200),
    reference_number: optStr(100), status: z.enum(['draft', 'submitted', 'under_review', 'approved', 'rejected', 'disbursed', 'withdrawn']).optional(),
    submitted_at: isoDate.optional().nullable(), decision_at: isoDate.optional().nullable(), amount_requested: z.coerce.number().min(0).optional().nullable(), amount_approved: z.coerce.number().min(0).optional().nullable(), remarks: optStr(5000),
  }),
  document: z.object({ name: z.string().trim().min(1).max(200), document_type: optStr(80), status: z.enum(['required', 'requested', 'received', 'verified', 'rejected']).optional(), consultation_id: z.coerce.number().int().positive().optional().nullable(), notes: optStr(500) }),
  scheme: z.object({
    name: z.string().trim().min(1).max(200), description: optStr(10000), eligibility: optStr(10000), required_documents: optStr(10000), benefits: optStr(10000),
    official_source_url: z.string().trim().url().max(500).refine((u) => /^https:\/\//.test(u), 'Use an https:// official source link'), administering_body: optStr(200),
    last_verified_at: dateStr.optional().nullable(), is_active: z.boolean().optional(),
  }),
};

const settings = {
  update: z.record(z.string(), z.unknown()),
  disposition: z.object({
    name: z.string().trim().min(1).max(100), category: z.enum(['connected_positive', 'connected_negative', 'callback', 'not_connected', 'invalid', 'dnc', 'other']),
    sub_dispositions: z.array(z.string().trim().min(1).max(100)).max(30).optional(), color: optStr(20), requires_follow_up: z.boolean().optional(), marks_dnc: z.boolean().optional(),
    is_connected_outcome: z.boolean().optional(), campaign_lead_outcome: z.enum(['completed', 'retry', 'dnc']).optional(), maps_to_stage_id: id.optional().nullable(), sort_order: z.coerce.number().int().optional(), is_active: z.boolean().optional(),
  }),
  stage: z.object({ name: z.string().trim().min(1).max(100), color: optStr(20), sort_order: z.coerce.number().int().optional(), is_qualified: z.boolean().optional(), is_won: z.boolean().optional(), is_lost: z.boolean().optional(), is_closed: z.boolean().optional(), is_active: z.boolean().optional() }),
  script: z.object({ name: z.string().trim().min(1).max(150), content: z.string().min(1).max(50000), faqs: z.array(z.object({ question: z.string().max(500), answer: z.string().max(5000) })).max(100).optional(), objections: z.array(z.object({ objection: z.string().max(500), response: z.string().max(5000) })).max(100).optional(), is_active: z.boolean().optional() }),
  dnc: z.object({ phone: z.string().trim().min(5).max(25), reason: optStr(255), expires_at: isoDate.optional().nullable() }),
  role: z.object({ permissions: z.array(z.string().max(100)).max(200) }),
  announce: z.object({ title: z.string().trim().min(1).max(200), body: z.string().trim().max(1000).optional(), roles: z.array(z.string()).optional() }),
  escalation: z.object({ lead_id: id.optional().nullable(), call_id: id.optional().nullable(), reason: z.string().trim().min(1).max(500) }),
  resolveEscalation: z.object({ status: z.enum(['approved', 'rejected']), resolution_notes: optStr(500) }),
  sync: z.object({ from: isoDate.optional(), to: isoDate.optional() }),
};

module.exports = { z, params, auth, employee, lead, contact, campaign, call, status, followUp, recording, consultation, settings };
