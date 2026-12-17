'use strict';
const { Op } = require('sequelize');
const m = require('../models');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, sorting, normalizePhone } = require('../utils');
const { audit, maskFields } = require('../services/core');
const campaignService = require('../services/campaignService');

const campaignRoutes = [
  {
    method: 'get', path: '/', perms: ['campaigns.view'], summary: 'List campaigns (agents see campaigns they are assigned to)',
    async handler(req, res) {
      const q = req.query; const p = paging(q);
      const where = {};
      if (q.status) where.status = String(q.status).split(',');
      if (q.q) where.name = { [Op.like]: `%${q.q}%` };
      if (!req.user.permissions.has('campaigns.manage') && !req.user.permissions.has('leads.view_team')) {
        where.id = { [Op.in]: m.sequelize.literal(`(SELECT campaign_id FROM campaign_agents WHERE user_id = ${Number(req.user.id)} AND is_active = 1)`) };
      }
      const { rows, count } = await m.Campaign.findAndCountAll({ where, limit: p.limit, offset: p.offset, order: sorting(q, ['name', 'created_at', 'status', 'priority', 'start_date'], ['created_at', 'DESC']), include: [{ model: m.User, as: 'agents', attributes: ['id'], through: { attributes: [] } }], distinct: true });
      const data = [];
      for (const c of rows) data.push({ ...c.toJSON(), agentCount: c.agents.length, agents: undefined, queue: await campaignService.queueStats(c.id) });
      ok(res, data, pageMeta(p, count));
    },
  },
  { method: 'post', path: '/', perms: ['campaigns.manage'], body: v.campaign.save, summary: 'Create campaign', async handler(req, res) { const c = await campaignService.save(req.body, req.user); await audit(req, 'campaign.created', 'campaign', c.id); created(res, c); } },
  {
    method: 'get', path: '/sessions/current', perms: ['campaigns.work'], summary: 'Current dialing session, reserved lead and queue counters',
    async handler(req, res) {
      const s = await campaignService.currentSession(req.user);
      if (s && s.campaignLead && s.campaignLead.lead) s.campaignLead = { ...s.campaignLead.toJSON(), lead: await maskFields(req.user, s.campaignLead.lead, ['phone', 'phone_normalized', 'alternate_phone']) };
      ok(res, s);
    },
  },
  { method: 'post', path: '/sessions/:id/pause', perms: ['campaigns.work'], params: v.params.id, summary: 'Pause session', async handler(req, res) { ok(res, await campaignService.setSessionStatus(req.user, req.params.id, 'pause')); } },
  { method: 'post', path: '/sessions/:id/resume', perms: ['campaigns.work'], params: v.params.id, summary: 'Resume session', async handler(req, res) { ok(res, await campaignService.setSessionStatus(req.user, req.params.id, 'resume')); } },
  { method: 'post', path: '/sessions/:id/stop', perms: ['campaigns.work'], params: v.params.id, summary: 'Stop session (releases the reserved lead)', async handler(req, res) { ok(res, await campaignService.setSessionStatus(req.user, req.params.id, 'stop')); } },
  {
    method: 'post', path: '/sessions/:id/next', perms: ['campaigns.work'], params: v.params.id, summary: 'Reserve the next eligible lead (or return the currently reserved one)',
    async handler(req, res) {
      const r = await campaignService.nextLead(req.user, req.params.id, { skipCurrent: req.query.skip === 'true' });
      if (r.campaignLead && r.campaignLead.lead) r.campaignLead = { ...r.campaignLead.toJSON(), lead: await maskFields(req.user, r.campaignLead.lead, ['phone', 'phone_normalized', 'alternate_phone']) };
      ok(res, r);
    },
  },
  {
    method: 'get', path: '/:id', perms: ['campaigns.view'], params: v.params.id, summary: 'Campaign details with agents, script, dispositions and queue stats',
    async handler(req, res) { const c = await campaignService.get(req.params.id); ok(res, { ...c.toJSON(), queue: await campaignService.queueStats(c.id) }); },
  },
  {
    method: 'put', path: '/:id', perms: ['campaigns.manage'], params: v.params.id, body: v.campaign.save.partial(), summary: 'Update campaign (status, schedule, retry rules, agents, dispositions…)',
    async handler(req, res) {
      const c = await m.Campaign.findByPk(req.params.id); if (!c) throw ApiError.notFound();
      const r = await campaignService.save(req.body, req.user, c); await audit(req, 'campaign.updated', 'campaign', c.id, Object.keys(req.body)); ok(res, r);
    },
  },
  {
    method: 'get', path: '/:id/leads', perms: ['campaigns.view'], params: v.params.id, summary: 'Campaign lead queue',
    async handler(req, res) {
      const q = req.query; const p = paging(q);
      const where = { campaign_id: req.params.id, status: { [Op.ne]: 'removed' } };
      if (q.status) where.status = q.status;
      if (!req.user.permissions.has('campaigns.manage') && !req.user.permissions.has('leads.view_team')) where[Op.or] = [{ assigned_user_id: req.user.id }, { assigned_user_id: null }];
      const { rows, count } = await m.CampaignLead.findAndCountAll({ where, limit: p.limit, offset: p.offset, order: [['status', 'ASC'], ['priority', 'DESC'], ['next_attempt_at', 'ASC'], ['id', 'ASC']], include: [{ model: m.Lead, as: 'lead', attributes: ['id', 'lead_code', 'customer_name', 'business_name', 'phone', 'priority', 'city'] }, { model: m.User, as: 'assignee', attributes: ['id', 'first_name', 'last_name'] }] });
      const out = [];
      for (const r of rows) out.push({ ...r.toJSON(), lead: r.lead ? await maskFields(req.user, r.lead, ['phone']) : null });
      ok(res, out, pageMeta(p, count));
    },
  },
  {
    method: 'post', path: '/:id/leads', perms: ['campaigns.manage'], params: v.params.id, body: v.campaign.addLeads, summary: 'Add leads to the campaign, optionally distributing them to campaign agents',
    async handler(req, res) { const c = await m.Campaign.findByPk(req.params.id); if (!c) throw ApiError.notFound(); const r = await campaignService.addLeads(c, { leadIds: req.body.lead_ids, assign: req.body.assign, method: req.body.method, userIds: req.body.user_ids }, req.user); await audit(req, 'campaign.leads_added', 'campaign', c.id, { added: r.added }); ok(res, r); },
  },
  {
    method: 'delete', path: '/:id/leads/:leadId', perms: ['campaigns.manage'], params: v.z.object({ id: v.z.coerce.number().int(), leadId: v.z.coerce.number().int() }), summary: 'Remove a lead from the campaign queue',
    async handler(req, res) { const c = await m.Campaign.findByPk(req.params.id); if (!c) throw ApiError.notFound(); await campaignService.removeLead(c, req.params.leadId); ok(res, { removed: true }); },
  },
  { method: 'post', path: '/:id/sessions', perms: ['campaigns.work'], params: v.params.id, body: v.campaign.session, summary: 'Start (or resume) a dialing session', async handler(req, res) { created(res, await campaignService.startSession(req.params.id, req.user, req.body.mode)); } },
];

const contactRoutes = [
  {
    method: 'get', path: '/', any: ['contacts.view', 'contacts.manage'], summary: 'Company contacts directory',
    async handler(req, res) {
      const q = req.query; const p = paging(q); const where = {};
      if (q.q) { const d = String(q.q).replace(/\D/g, ''); where[Op.or] = [{ name: { [Op.like]: `%${q.q}%` } }, { company_name: { [Op.like]: `%${q.q}%` } }, { email: { [Op.like]: `%${q.q}%` } }, ...(d.length >= 4 ? [{ phone_normalized: { [Op.like]: `%${d.slice(-10)}%` } }] : [])]; }
      const { rows, count } = await m.Contact.findAndCountAll({ where, limit: p.limit, offset: p.offset, order: sorting(q, ['name', 'company_name', 'created_at'], ['name', 'ASC']) });
      ok(res, await maskFields(req.user, rows, ['phone', 'phone_normalized', 'alternate_phone']), pageMeta(p, count));
    },
  },
  {
    method: 'get', path: '/search', perms: ['calls.make'], summary: 'Dialer contact search across leads and contacts (numbers masked per permission)',
    async handler(req, res) {
      const term = String(req.query.q || '').trim();
      if (term.length < 2) return ok(res, []);
      const digits = term.replace(/\D/g, '');
      const leadScope = await require('../services/leadService').leadScope(req.user);
      const like = { [Op.like]: `%${term}%` };
      const leads = await m.Lead.findAll({ where: { ...leadScope, is_archived: false, [Op.or]: [{ customer_name: like }, { business_name: like }, ...(digits.length >= 4 ? [{ phone_normalized: { [Op.like]: `%${digits.slice(-10)}%` } }] : [])] }, attributes: ['id', 'customer_name', 'business_name', 'phone'], limit: 8 });
      const contacts = await m.Contact.findAll({ where: { [Op.or]: [{ name: like }, { company_name: like }, ...(digits.length >= 4 ? [{ phone_normalized: { [Op.like]: `%${digits.slice(-10)}%` } }] : [])] }, attributes: ['id', 'name', 'company_name', 'phone'], limit: 8 });
      const ml = await maskFields(req.user, leads, ['phone']); const mc = await maskFields(req.user, contacts, ['phone']);
      return ok(res, [...ml.map((l) => ({ type: 'lead', id: l.id, name: l.customer_name, company: l.business_name, phone: l.phone })), ...mc.map((c) => ({ type: 'contact', id: c.id, name: c.name, company: c.company_name, phone: c.phone }))]);
    },
  },
  {
    method: 'post', path: '/', perms: ['contacts.manage'], body: v.contact.save, summary: 'Create contact',
    async handler(req, res) { const phone = normalizePhone(req.body.phone); if (!phone) throw ApiError.badRequest('Invalid phone number'); created(res, await m.Contact.create({ ...req.body, phone, phone_normalized: phone, created_by: req.user.id })); },
  },
  {
    method: 'put', path: '/:id', perms: ['contacts.manage'], params: v.params.id, body: v.contact.save.partial(), summary: 'Update contact',
    async handler(req, res) {
      const c = await m.Contact.findByPk(req.params.id); if (!c) throw ApiError.notFound();
      const body = { ...req.body };
      if (body.phone) { const p = normalizePhone(body.phone); if (!p) throw ApiError.badRequest('Invalid phone number'); body.phone = p; body.phone_normalized = p; }
      await c.update(body); ok(res, c);
    },
  },
  { method: 'delete', path: '/:id', perms: ['contacts.manage'], params: v.params.id, summary: 'Delete contact (soft delete)', async handler(req, res) { const c = await m.Contact.findByPk(req.params.id); if (!c) throw ApiError.notFound(); await c.destroy(); await audit(req, 'contact.deleted', 'contact', c.id); ok(res, { deleted: true }); } },
];

module.exports = { campaignRoutes: campaignRoutes.map((r) => ({ ...r, tag: 'Campaigns' })), contactRoutes: contactRoutes.map((r) => ({ ...r, tag: 'Contacts' })) };
