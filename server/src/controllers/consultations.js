'use strict';
/** Business consultation module (separate from telephony): consultations, documents, applications, funding schemes, EMI. */
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const m = require('../models');
const config = require('../config');
const v = require('../validators');
const { ok, created, ApiError, paging, pageMeta, sorting } = require('../utils');
const { audit } = require('../services/core');
const leadService = require('../services/leadService');

const INCLUDE = [{ model: m.Lead, as: 'lead', attributes: ['id', 'lead_code', 'customer_name', 'business_name', 'industry', 'city', 'assigned_user_id'] }, { model: m.User, as: 'consultant', attributes: ['id', 'first_name', 'last_name'] }];

async function accessibleConsultation(user, id) {
  const c = await m.Consultation.findByPk(id, { include: INCLUDE });
  if (!c) throw ApiError.notFound('Consultation not found');
  if (c.consultant_user_id !== user.id) await leadService.getAccessibleLead(user, c.lead_id);
  return c;
}

/**
 * EMI = P × r × (1+r)^n / ((1+r)^n − 1), r = annual rate / 12 / 100, n = months.
 * Assumptions: fixed rate, monthly reducing balance, no fees/insurance/GST, no prepayments.
 */
function emi({ principal, annualRate, months }) {
  const P = Number(principal); const n = Number(months); const r = Number(annualRate) / 12 / 100;
  if (!(P > 0) || !(n > 0) || !(Number(annualRate) >= 0)) throw ApiError.badRequest('Enter a positive amount, tenure and a non-negative interest rate');
  const e = r === 0 ? P / n : (P * r * (1 + r) ** n) / ((1 + r) ** n - 1);
  const total = e * n;
  return { emi: Math.round(e * 100) / 100, totalPayment: Math.round(total * 100) / 100, totalInterest: Math.round((total - P) * 100) / 100, assumptions: 'Fixed annual interest rate, monthly reducing-balance EMI, excludes processing fees, insurance, taxes and prepayments. Indicative only — the lender\'s sanction letter is authoritative.' };
}

const consultationRoutes = [
  {
    method: 'get', path: '/', perms: ['consultations.view'], summary: 'List consultations (scoped to accessible leads)',
    async handler(req, res) {
      const q = req.query; const p = paging(q); const where = {};
      if (q.status) where.status = q.status;
      if (q.leadId) where.lead_id = Number(q.leadId);
      if (q.consultantId) where.consultant_user_id = Number(q.consultantId);
      const leadScope = await leadService.leadScope(req.user);
      const scoped = Object.keys(leadScope).length > 0 || Object.getOwnPropertySymbols(leadScope).length > 0;
      if (scoped) {
        const ids = (await m.Lead.findAll({ where: leadScope, attributes: ['id'], raw: true })).map((l) => l.id);
        where[Op.or] = [{ consultant_user_id: req.user.id }, { lead_id: ids.length ? ids : [0] }];
      }
      const include = INCLUDE;
      if (q.q) where[Op.and] = [{ [Op.or]: [{ '$lead.customer_name$': { [Op.like]: `%${q.q}%` } }, { '$lead.business_name$': { [Op.like]: `%${q.q}%` } }] }];
      const { rows, count } = await m.Consultation.findAndCountAll({ where, include, limit: p.limit, offset: p.offset, subQuery: false, distinct: true, order: sorting(q, ['scheduled_at', 'created_at', 'status'], ['scheduled_at', 'DESC']) });
      ok(res, rows, pageMeta(p, count));
    },
  },
  {
    method: 'post', path: '/', perms: ['consultations.manage'], body: v.consultation.save, summary: 'Create a consultation for a lead',
    async handler(req, res) {
      const lead = await leadService.getAccessibleLead(req.user, req.body.lead_id);
      const c = await m.Consultation.create({ ...req.body, consultant_user_id: req.body.consultant_user_id || req.user.id, created_by: req.user.id, document_checklist: req.body.document_checklist || [] });
      if (c.status === 'scheduled') {
        const stage = await m.LeadStage.findOne({ where: { key: 'consultation_scheduled' } });
        const cur = await m.LeadStage.findByPk(lead.stage_id);
        if (stage && cur && cur.sort_order < stage.sort_order && !cur.is_lost) await m.sequelize.transaction((t) => leadService.changeStage(lead, stage.id, req.user.id, { reason: 'Consultation scheduled', transaction: t }));
      }
      created(res, await accessibleConsultation(req.user, c.id));
    },
  },
  {
    method: 'get', path: '/:id', perms: ['consultations.view'], params: v.params.id, summary: 'Consultation with documents, applications and customer timeline',
    async handler(req, res) {
      const c = await accessibleConsultation(req.user, req.params.id);
      const lead = await m.Lead.findByPk(c.lead_id);
      const [documents, applications, timeline] = await Promise.all([
        m.CustomerDocument.findAll({ where: { lead_id: c.lead_id }, order: [['created_at', 'DESC']] }),
        m.ApplicationTracking.findAll({ where: { lead_id: c.lead_id }, include: [{ model: m.FundingScheme, as: 'scheme', attributes: ['id', 'name'] }], order: [['created_at', 'DESC']] }),
        leadService.timeline(lead),
      ]);
      ok(res, { ...c.toJSON(), documents: documents.map((d) => ({ ...d.toJSON(), storage_path: undefined, has_file: Boolean(d.storage_path) })), applications, timeline });
    },
  },
  {
    method: 'put', path: '/:id', perms: ['consultations.manage'], params: v.params.id, body: v.consultation.save.partial(), summary: 'Update consultation (notes, checklist, status…)',
    async handler(req, res) {
      const c = await accessibleConsultation(req.user, req.params.id);
      const { lead_id: _ignored, ...body } = req.body;
      await c.update(body);
      if (body.status === 'completed') {
        const lead = await m.Lead.findByPk(c.lead_id); const stage = await m.LeadStage.findOne({ where: { key: 'consultation_completed' } }); const cur = await m.LeadStage.findByPk(lead.stage_id);
        if (stage && cur && cur.sort_order < stage.sort_order && !cur.is_lost) await m.sequelize.transaction((t) => leadService.changeStage(lead, stage.id, req.user.id, { reason: 'Consultation completed', transaction: t }));
      }
      ok(res, await accessibleConsultation(req.user, c.id));
    },
  },
  {
    method: 'post', path: '/documents/:leadId', perms: ['consultations.manage'], params: v.z.object({ leadId: v.z.coerce.number().int().positive() }), upload: 'documents', summary: 'Add a customer document record, optionally with a PDF/JPG/PNG file (multipart: file + name, document_type, status)',
    async handler(req, res) {
      await leadService.getAccessibleLead(req.user, req.params.leadId);
      const meta = v.consultation.document.parse(req.body || {});
      const d = await m.CustomerDocument.create({ ...meta, lead_id: req.params.leadId, uploaded_by: req.user.id, storage_path: req.file ? req.file.filename : null, original_name: req.file ? req.file.originalname.slice(0, 255) : null, mime_type: req.file ? req.file.mimetype : null, size_bytes: req.file ? req.file.size : null, status: meta.status || (req.file ? 'received' : 'required') });
      await audit(req, 'document.added', 'customer_document', d.id);
      created(res, { ...d.toJSON(), storage_path: undefined });
    },
  },
  {
    method: 'put', path: '/documents/item/:id', perms: ['consultations.manage'], params: v.params.id, body: v.consultation.document.partial(), summary: 'Update a document status/notes',
    async handler(req, res) { const d = await m.CustomerDocument.findByPk(req.params.id); if (!d) throw ApiError.notFound(); await leadService.getAccessibleLead(req.user, d.lead_id); await d.update(req.body); ok(res, { ...d.toJSON(), storage_path: undefined }); },
  },
  {
    method: 'get', path: '/documents/item/:id/file', perms: ['consultations.view'], params: v.params.id, summary: 'Download an uploaded customer document (authorised, audited)',
    async handler(req, res) {
      const d = await m.CustomerDocument.findByPk(req.params.id); if (!d || !d.storage_path) throw ApiError.notFound();
      await leadService.getAccessibleLead(req.user, d.lead_id);
      const file = path.join(config.uploadDir, 'documents', path.basename(d.storage_path));
      if (!fs.existsSync(file)) throw ApiError.notFound('File missing');
      await audit(req, 'document.downloaded', 'customer_document', d.id);
      res.download(file, d.original_name || path.basename(file));
    },
  },
  {
    method: 'post', path: '/applications', perms: ['consultations.manage'], body: v.consultation.application, summary: 'Track a funding/loan application',
    async handler(req, res) { await leadService.getAccessibleLead(req.user, req.body.lead_id); created(res, await m.ApplicationTracking.create({ ...req.body, updated_by: req.user.id })); },
  },
  {
    method: 'put', path: '/applications/:id', perms: ['consultations.manage'], params: v.params.id, body: v.consultation.application.partial(), summary: 'Update an application',
    async handler(req, res) { const a = await m.ApplicationTracking.findByPk(req.params.id); if (!a) throw ApiError.notFound(); await leadService.getAccessibleLead(req.user, a.lead_id); await a.update({ ...req.body, lead_id: a.lead_id, updated_by: req.user.id }); ok(res, a); },
  },
];

const schemeRoutes = [
  {
    method: 'get', path: '/', perms: ['schemes.view'], summary: 'Government scheme knowledge base (admin-maintained; each entry links to its official source)',
    async handler(req, res) {
      const where = {};
      if (req.query.active !== 'all') where.is_active = true;
      if (req.query.q) where[Op.or] = [{ name: { [Op.like]: `%${req.query.q}%` } }, { description: { [Op.like]: `%${req.query.q}%` } }, { administering_body: { [Op.like]: `%${req.query.q}%` } }];
      ok(res, await m.FundingScheme.findAll({ where, order: [['name', 'ASC']] }));
    },
  },
  { method: 'post', path: '/', perms: ['schemes.manage'], body: v.consultation.scheme, summary: 'Add scheme (official https source link required)', async handler(req, res) { const s = await m.FundingScheme.create({ ...req.body, created_by: req.user.id }); await audit(req, 'scheme.created', 'funding_scheme', s.id); created(res, s); } },
  { method: 'put', path: '/:id', perms: ['schemes.manage'], params: v.params.id, body: v.consultation.scheme.partial(), summary: 'Update scheme', async handler(req, res) { const s = await m.FundingScheme.findByPk(req.params.id); if (!s) throw ApiError.notFound(); await s.update(req.body); await audit(req, 'scheme.updated', 'funding_scheme', s.id); ok(res, s); } },
  { method: 'delete', path: '/:id', perms: ['schemes.manage'], params: v.params.id, summary: 'Delete scheme (soft delete)', async handler(req, res) { const s = await m.FundingScheme.findByPk(req.params.id); if (!s) throw ApiError.notFound(); await s.destroy(); await audit(req, 'scheme.deleted', 'funding_scheme', s.id); ok(res, { deleted: true }); } },
  {
    method: 'get', path: '/tools/emi', perms: ['schemes.view'], query: v.z.object({ principal: v.z.coerce.number(), annualRate: v.z.coerce.number(), months: v.z.coerce.number().int() }), summary: 'Loan EMI calculator (assumptions returned with the result)',
    async handler(req, res) { ok(res, emi(req.query)); },
  },
];

module.exports = { consultationRoutes: consultationRoutes.map((r) => ({ ...r, tag: 'Consultations' })), schemeRoutes: schemeRoutes.map((r) => ({ ...r, tag: 'Funding schemes' })), emi };
