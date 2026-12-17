'use strict';
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, sorting, normalizePhone } = require('../utils');
const { audit, maskFields } = require('../services/core');
const leadService = require('../services/leadService');
const exportService = require('../services/exportService');

const LIST_INCLUDE = [
  { model: m.User, as: 'assignee', attributes: ['id', 'first_name', 'last_name'] },
  { model: m.LeadStage, as: 'stage', attributes: ['id', 'key', 'name', 'color', 'is_won', 'is_lost'] },
  { model: m.Campaign, as: 'campaign', attributes: ['id', 'name'] },
  { model: m.LeadTag, as: 'tags', attributes: ['id', 'name', 'color'], through: { attributes: [] } },
];

async function buildWhere(user, q) {
  const where = { ...(await leadService.leadScope(user)) };
  const and = [];
  where.is_archived = q.archived === 'true';
  if (q.stageId) where.stage_id = String(q.stageId).split(',').map(Number);
  if (q.assignedUserId) where.assigned_user_id = q.assignedUserId === 'none' ? null : Number(q.assignedUserId);
  if (q.campaignId) where.campaign_id = Number(q.campaignId);
  if (q.priority) where.priority = q.priority;
  if (q.source) where.lead_source = q.source;
  if (q.city) where.city = q.city;
  if (q.industry) where.industry = q.industry;
  if (q.contactPermission) where.contact_permission = q.contactPermission;
  if (q.followUpFrom || q.followUpTo) where.follow_up_at = { ...(q.followUpFrom ? { [Op.gte]: new Date(q.followUpFrom) } : {}), ...(q.followUpTo ? { [Op.lte]: new Date(q.followUpTo) } : {}) };
  if (q.createdFrom) and.push({ created_at: { [Op.gte]: new Date(q.createdFrom) } });
  if (q.createdTo) and.push({ created_at: { [Op.lte]: new Date(q.createdTo) } });
  if (q.tagId) and.push({ id: { [Op.in]: m.sequelize.literal(`(SELECT lead_id FROM lead_tag_assignments WHERE tag_id = ${Number(q.tagId)})`) } });
  if (q.q) {
    const digits = String(q.q).replace(/\D/g, '');
    and.push({ [Op.or]: [
      { customer_name: { [Op.like]: `%${q.q}%` } }, { business_name: { [Op.like]: `%${q.q}%` } }, { lead_code: { [Op.like]: `%${q.q}%` } }, { email: { [Op.like]: `%${q.q}%` } },
      ...(digits.length >= 4 ? [{ phone_normalized: { [Op.like]: `%${digits.slice(-10)}%` } }] : []),
    ] });
  }
  if (and.length) where[Op.and] = and;
  return where;
}

const routes = [
  {
    method: 'get', path: '/', any: ['leads.view_own', 'leads.view_team', 'leads.view_all'], summary: 'List leads (server-side filters, sorting, pagination; scoped by role)',
    async handler(req, res) {
      const p = paging(req.query);
      const { rows, count } = await m.Lead.findAndCountAll({
        where: await buildWhere(req.user, req.query), include: LIST_INCLUDE, distinct: true, limit: p.limit, offset: p.offset,
        order: sorting(req.query, ['created_at', 'updated_at', 'customer_name', 'business_name', 'priority', 'follow_up_at', 'last_contacted_at', 'funding_requirement'], ['created_at', 'DESC']),
      });
      ok(res, await maskFields(req.user, rows, ['phone', 'phone_normalized', 'alternate_phone']), pageMeta(p, count));
    },
  },
  {
    method: 'get', path: '/export', perms: ['leads.export'], summary: 'Export leads matching the filters (CSV or Excel); audited',
    async handler(req, res) {
      const rows = await m.Lead.findAll({ where: await buildWhere(req.user, req.query), include: LIST_INCLUDE, limit: 50000, order: [['created_at', 'DESC']] });
      const masked = await maskFields(req.user, rows, ['phone', 'alternate_phone']);
      const columns = [['lead_code', 'Lead ID'], ['customer_name', 'Customer'], ['phone', 'Phone'], ['alternate_phone', 'Alternate phone'], ['email', 'Email'], ['business_name', 'Business'], ['business_type', 'Business type'], ['industry', 'Industry'], ['city', 'City'], ['state', 'State'], ['annual_turnover_range', 'Turnover'], ['funding_requirement', 'Funding requirement'], ['funding_purpose', 'Purpose'], ['lead_source', 'Source'], ['stage', 'Stage'], ['assignee', 'Assigned to'], ['campaign', 'Campaign'], ['priority', 'Priority'], ['contact_permission', 'Contact permission'], ['created_at', 'Created']].map(([key, label]) => ({ key, label }));
      const data = masked.map((l) => ({ ...l, stage: l.stage && l.stage.name, assignee: l.assignee ? `${l.assignee.first_name} ${l.assignee.last_name || ''}`.trim() : '', campaign: l.campaign && l.campaign.name }));
      await audit(req, 'leads.exported', 'lead', null, { count: data.length, filters: req.query });
      await exportService.send(res, { columns, rows: data, format: req.query.format === 'xlsx' ? 'xlsx' : 'csv', fileName: 'leads' });
    },
  },
  {
    method: 'get', path: '/meta', summary: 'Stages, tags, sources and import fields for forms',
    async handler(req, res) {
      const [stages, tags, sources] = await Promise.all([
        m.LeadStage.findAll({ where: { is_active: true }, order: [['sort_order', 'ASC']] }), m.LeadTag.findAll({ order: [['name', 'ASC']] }),
        m.Lead.findAll({ attributes: [[m.sequelize.fn('DISTINCT', m.sequelize.col('lead_source')), 'source']], raw: true }),
      ]);
      ok(res, { stages, tags, sources: sources.map((s) => s.source).filter(Boolean), importFields: leadService.IMPORT_FIELDS, services: require('../constants').INTERESTED_SERVICES });
    },
  },
  {
    method: 'get', path: '/pipeline', any: ['leads.view_own', 'leads.view_team', 'leads.view_all'], summary: 'Kanban data: leads grouped by stage (max 50 per stage)',
    async handler(req, res) {
      const where = await buildWhere(req.user, req.query);
      const stages = await m.LeadStage.findAll({ where: { is_active: true }, order: [['sort_order', 'ASC']] });
      const counts = await m.Lead.findAll({ where, attributes: ['stage_id', [m.sequelize.fn('COUNT', m.sequelize.col('Lead.id')), 'n'], [m.sequelize.fn('SUM', m.sequelize.col('funding_requirement')), 'value']], group: ['stage_id'], raw: true });
      const columns = [];
      for (const s of stages) {
        const leads = await m.Lead.findAll({ where: { ...where, stage_id: s.id }, include: LIST_INCLUDE.slice(0, 1), attributes: ['id', 'lead_code', 'customer_name', 'business_name', 'priority', 'funding_requirement', 'follow_up_at', 'assigned_user_id', 'updated_at'], order: [['updated_at', 'DESC']], limit: 50 });
        const c = counts.find((x) => x.stage_id === s.id);
        columns.push({ stage: s, total: c ? Number(c.n) : 0, value: c ? Number(c.value || 0) : 0, leads });
      }
      ok(res, columns);
    },
  },
  {
    method: 'post', path: '/', perms: ['leads.create'], body: v.lead.create, summary: 'Create a lead (validates phone, detects duplicates)',
    async handler(req, res) { const l = await leadService.create(req.body, req.user); await audit(req, 'lead.created', 'lead', l.id); created(res, l); },
  },
  {
    method: 'get', path: '/check-duplicate', any: ['leads.create', 'leads.view_all'], summary: 'Check whether a phone number already belongs to a lead',
    async handler(req, res) {
      const phone = normalizePhone(req.query.phone);
      if (!phone) return ok(res, { valid: false, duplicate: null });
      const dup = await leadService.findDuplicate(phone);
      return ok(res, { valid: true, normalized: phone, duplicate: dup });
    },
  },
  {
    method: 'post', path: '/import/preview', perms: ['leads.import'], upload: 'imports', summary: 'Upload CSV/XLSX and preview rows with suggested column mapping',
    async handler(req, res) { if (!req.file) throw ApiError.badRequest('Attach a CSV or Excel file'); ok(res, await leadService.previewImport(req.file)); },
  },
  {
    method: 'post', path: '/import/commit', perms: ['leads.import'], body: v.lead.importCommit, summary: 'Import with mapping; validates phones, skips/updates duplicates, optional distribution',
    async handler(req, res) { const r = await leadService.commitImport(req.body, req.user); await audit(req, 'leads.imported', 'lead', null, { ...r, errors: undefined }); ok(res, r); },
  },
  {
    method: 'post', path: '/assign', perms: ['leads.assign'], body: v.lead.assign, summary: 'Assign / reassign leads (manual, round-robin, workload-based)',
    async handler(req, res) {
      const r = await leadService.distribute(req.body.lead_ids, req.body.user_ids, req.body.method, req.user);
      await audit(req, 'leads.assigned', 'lead', null, { ...req.body, lead_ids: req.body.lead_ids.length });
      ok(res, r);
    },
  },
  { method: 'get', path: '/tags', summary: 'List tags', async handler(req, res) { ok(res, await m.LeadTag.findAll({ order: [['name', 'ASC']] })); } },
  { method: 'post', path: '/tags', any: ['leads.update', 'leads.create'], body: v.lead.tag, summary: 'Create tag', async handler(req, res) { const [t] = await m.LeadTag.findOrCreate({ where: { name: req.body.name.toLowerCase() }, defaults: { name: req.body.name.toLowerCase(), color: req.body.color || '#6366f1' } }); created(res, t); } },
  {
    method: 'get', path: '/:id', params: v.params.id, any: ['leads.view_own', 'leads.view_team', 'leads.view_all'], summary: 'Lead details',
    async handler(req, res) {
      const lead = await leadService.getAccessibleLead(req.user, req.params.id, { include: [...LIST_INCLUDE, { model: m.Contact, as: 'contact' }, { model: m.User, as: 'creator', attributes: ['id', 'first_name', 'last_name'] }] });
      const extra = {
        calls: await m.CallLog.findAll({ where: { lead_id: lead.id }, order: [['started_at', 'DESC']], limit: 20, include: [{ model: m.User, as: 'agent', attributes: ['id', 'first_name', 'last_name'] }, { model: m.CallDisposition, as: 'disposition', include: [{ model: m.DispositionType, as: 'type', attributes: ['name'] }] }] }),
        followUps: await m.FollowUp.findAll({ where: { lead_id: lead.id }, order: [['due_at', 'DESC']], limit: 20 }),
        consultations: await m.Consultation.findAll({ where: { lead_id: lead.id }, order: [['scheduled_at', 'DESC']] }),
        campaigns: await m.CampaignLead.findAll({ where: { lead_id: lead.id }, include: [{ model: m.Campaign, as: 'campaign', attributes: ['id', 'name', 'status'] }] }),
        dnc: Boolean(await require('../services/complianceService').dncEntry(lead.phone_normalized)),
      };
      const masked = await maskFields(req.user, lead, ['phone', 'phone_normalized', 'alternate_phone']);
      extra.calls = await maskFields(req.user, extra.calls, ['customer_number', 'from_number', 'to_number']);
      ok(res, { ...masked, ...extra });
    },
  },
  {
    method: 'put', path: '/:id', params: v.params.id, perms: ['leads.update'], body: v.lead.update, summary: 'Update lead information',
    async handler(req, res) {
      const lead = await leadService.getAccessibleLead(req.user, req.params.id);
      const body = { ...req.body };
      if (body.assigned_user_id !== undefined) {
        if (!req.user.permissions.has('leads.assign')) delete body.assigned_user_id;
        else if (body.assigned_user_id !== lead.assigned_user_id) { await leadService.distribute([lead.id], [body.assigned_user_id], 'manual', req.user); delete body.assigned_user_id; }
      }
      await leadService.update(lead, body, req.user);
      await audit(req, 'lead.updated', 'lead', lead.id, Object.keys(body));
      ok(res, await m.Lead.findByPk(lead.id, { include: LIST_INCLUDE }));
    },
  },
  {
    method: 'put', path: '/:id/stage', params: v.params.id, perms: ['leads.update'], body: v.lead.stage, summary: 'Move a lead to another pipeline stage (history recorded)',
    async handler(req, res) {
      const lead = await leadService.getAccessibleLead(req.user, req.params.id);
      await m.sequelize.transaction((transaction) => leadService.changeStage(lead, req.body.stage_id, req.user.id, { reason: req.body.reason || 'Pipeline move', transaction }));
      ok(res, await m.Lead.findByPk(lead.id, { include: LIST_INCLUDE }));
    },
  },
  {
    method: 'put', path: '/:id/archive', params: v.params.id, perms: ['leads.archive'], body: v.lead.archive, summary: 'Archive or restore a lead',
    async handler(req, res) { const lead = await leadService.getAccessibleLead(req.user, req.params.id); await leadService.setArchived(lead, req.body.archived, req.user); await audit(req, req.body.archived ? 'lead.archived' : 'lead.restored', 'lead', lead.id); ok(res, lead); },
  },
  {
    method: 'post', path: '/:id/notes', params: v.params.id, any: ['leads.update', 'calls.dispose'], body: v.lead.note, summary: 'Add a note (can be saved during an active call)',
    async handler(req, res) { const lead = await leadService.getAccessibleLead(req.user, req.params.id); created(res, await leadService.addNote(lead, req.user, req.body.body, { callId: req.query.callId ? Number(req.query.callId) : null, type: req.query.callId ? 'call' : 'note' })); },
  },
  {
    method: 'get', path: '/:id/timeline', params: v.params.id, any: ['leads.view_own', 'leads.view_team', 'leads.view_all'], summary: 'Complete lead activity history',
    async handler(req, res) { const lead = await leadService.getAccessibleLead(req.user, req.params.id); ok(res, await leadService.timeline(lead)); },
  },
];

module.exports = routes.map((r) => ({ ...r, tag: 'Leads' }));
