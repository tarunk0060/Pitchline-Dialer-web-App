'use strict';
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { parse } = require('csv-parse/sync');
const ExcelJS = require('exceljs');
const m = require('../models');
const config = require('../config');
const { ApiError, normalizePhone } = require('../utils');
const { notify, scopeWhere, canAccessUserRecord, realtime } = require('./core');
const compliance = require('./complianceService');

const EDITABLE = ['customer_name', 'alternate_phone', 'email', 'business_name', 'business_type', 'industry', 'city', 'state',
  'business_registration_status', 'msme_registration_status', 'annual_turnover_range', 'business_age', 'funding_requirement',
  'funding_purpose', 'existing_loan_info', 'interested_services', 'lead_source', 'priority', 'follow_up_at', 'contact_permission', 'interest_level', 'campaign_id', 'contact_id'];

const IMPORT_FIELDS = ['customer_name', 'phone', 'alternate_phone', 'email', 'business_name', 'business_type', 'industry', 'city', 'state',
  'business_registration_status', 'msme_registration_status', 'annual_turnover_range', 'business_age', 'funding_requirement', 'funding_purpose',
  'existing_loan_info', 'interested_services', 'lead_source', 'priority', 'contact_permission'];

async function stageByKey(key, transaction) { return m.LeadStage.findOne({ where: { key }, transaction }); }

/** Lead visibility: view_all → all; view_team → assigned to team members; view_own → assigned to me or created by me. */
async function leadScope(user) {
  const where = await scopeWhere(user, 'leads', 'assigned_user_id');
  if (where.assigned_user_id === user.id) return { [Op.or]: [{ assigned_user_id: user.id }, { created_by: user.id, assigned_user_id: null }] };
  return where;
}
async function getAccessibleLead(user, id, opts = {}) {
  const lead = await m.Lead.findByPk(id, opts);
  if (!lead) throw ApiError.notFound('Lead not found');
  const ok = lead.assigned_user_id
    ? await canAccessUserRecord(user, 'leads', lead.assigned_user_id)
    : user.permissions.has('leads.view_all') || user.permissions.has('leads.view_team') || lead.created_by === user.id;
  if (!ok) throw ApiError.forbidden('You do not have access to this lead');
  return lead;
}

async function findDuplicate(phone, excludeId, transaction) {
  return m.Lead.findOne({ where: { phone_normalized: phone, is_archived: false, ...(excludeId ? { id: { [Op.ne]: excludeId } } : {}) }, attributes: ['id', 'lead_code', 'customer_name'], transaction });
}

async function recordAssignment(lead, toUserId, byUserId, method, transaction) {
  await m.LeadAssignment.update({ unassigned_at: new Date() }, { where: { lead_id: lead.id, unassigned_at: null }, transaction });
  if (toUserId) await m.LeadAssignment.create({ lead_id: lead.id, assigned_to: toUserId, assigned_by: byUserId || null, method, assigned_at: new Date() }, { transaction });
}

async function changeStage(lead, stageId, userId, { reason, callId, transaction } = {}) {
  if (!stageId || stageId === lead.stage_id) return lead;
  const stage = await m.LeadStage.findByPk(stageId, { transaction });
  if (!stage || !stage.is_active) throw ApiError.badRequest('Invalid lead stage');
  const from = lead.stage_id;
  await lead.update({ stage_id: stageId }, { transaction });
  await m.LeadStatusHistory.create({ lead_id: lead.id, from_stage_id: from, to_stage_id: stageId, changed_by: userId || null, call_id: callId || null, reason: reason || null }, { transaction });
  return lead;
}

async function create(data, user, { method = 'manual', transaction: outer, skipDuplicateCheck = false } = {}) {
  const phone = normalizePhone(data.phone);
  if (!phone) throw ApiError.badRequest('Invalid phone number', [{ field: 'phone', message: 'Enter a valid phone number (India +91 assumed when no country code)' }]);
  const run = async (transaction) => {
    if (!skipDuplicateCheck) {
      const dup = await findDuplicate(phone, null, transaction);
      if (dup) throw ApiError.conflict(`Duplicate phone number: already used by ${dup.customer_name} (${dup.lead_code})`, { duplicateLeadId: dup.id });
    }
    let assigned = data.assigned_user_id || null;
    if (assigned && !user.permissions.has('leads.assign')) assigned = user.id;
    if (!assigned && !user.permissions.has('leads.view_all') && !user.permissions.has('leads.view_team')) assigned = user.id; // agents own what they create
    const stage = data.stage_id ? await m.LeadStage.findByPk(data.stage_id, { transaction }) : await stageByKey(assigned ? 'assigned' : 'new_lead', transaction);
    const fields = {};
    EDITABLE.forEach((k) => { if (data[k] !== undefined) fields[k] = data[k]; });
    if (fields.alternate_phone) fields.alternate_phone = normalizePhone(fields.alternate_phone) || fields.alternate_phone;
    const lead = await m.Lead.create({
      ...fields, phone, phone_normalized: phone, stage_id: stage.id, assigned_user_id: assigned, created_by: user.id,
      contact_permission: (await compliance.dncEntry(phone)) ? 'revoked' : (fields.contact_permission || 'unknown'),
    }, { transaction });
    await lead.update({ lead_code: `LD-${String(lead.id).padStart(6, '0')}` }, { transaction });
    await m.LeadStatusHistory.create({ lead_id: lead.id, from_stage_id: null, to_stage_id: stage.id, changed_by: user.id, reason: 'Lead created' }, { transaction });
    if (assigned) await recordAssignment(lead, assigned, user.id, method, transaction);
    if (Array.isArray(data.tag_ids) && data.tag_ids.length) await setTags(lead.id, data.tag_ids, transaction);
    if (data.campaign_id) await m.CampaignLead.findOrCreate({ where: { campaign_id: data.campaign_id, lead_id: lead.id }, defaults: { campaign_id: data.campaign_id, lead_id: lead.id, assigned_user_id: assigned }, transaction });
    return lead;
  };
  const lead = outer ? await run(outer) : await m.sequelize.transaction(run);
  if (lead.assigned_user_id && lead.assigned_user_id !== user.id && !outer) {
    await notify(lead.assigned_user_id, { type: 'lead_assigned', title: 'New lead assigned', body: `${lead.customer_name}${lead.business_name ? ` — ${lead.business_name}` : ''}`, link: `/leads/${lead.id}` });
  }
  return lead;
}

async function update(lead, data, user) {
  return m.sequelize.transaction(async (transaction) => {
    const fields = {};
    EDITABLE.forEach((k) => { if (data[k] !== undefined) fields[k] = data[k]; });
    if (data.phone !== undefined) {
      const phone = normalizePhone(data.phone);
      if (!phone) throw ApiError.badRequest('Invalid phone number');
      const dup = await findDuplicate(phone, lead.id, transaction);
      if (dup) throw ApiError.conflict(`Duplicate phone number: already used by ${dup.customer_name} (${dup.lead_code})`, { duplicateLeadId: dup.id });
      fields.phone = phone; fields.phone_normalized = phone;
    }
    if (fields.contact_permission && fields.contact_permission !== lead.contact_permission && ['granted', 'revoked'].includes(fields.contact_permission)) {
      await m.ContactPermission.create({ lead_id: lead.id, phone_normalized: fields.phone_normalized || lead.phone_normalized, permission: fields.contact_permission, channel: 'call', source: 'lead_update', recorded_by: user.id }, { transaction });
    }
    await lead.update(fields, { transaction });
    if (data.stage_id) await changeStage(lead, data.stage_id, user.id, { reason: data.stage_reason || 'Updated', transaction });
    if (Array.isArray(data.tag_ids)) await setTags(lead.id, data.tag_ids, transaction);
    return lead;
  });
}

async function setTags(leadId, tagIds, transaction) {
  await m.LeadTagAssignment.destroy({ where: { lead_id: leadId }, transaction });
  if (tagIds.length) await m.LeadTagAssignment.bulkCreate([...new Set(tagIds)].map((tag_id) => ({ lead_id: leadId, tag_id })), { transaction });
}

/** Assign many leads using manual (single user), round-robin or workload-based distribution. */
async function distribute(leadIds, userIds, method, byUser) {
  if (!leadIds.length || !userIds.length) throw ApiError.badRequest('Select leads and at least one employee');
  const agents = await m.User.findAll({ where: { id: userIds, status: 'active' } });
  if (agents.length !== new Set(userIds).size) throw ApiError.badRequest('One or more employees are invalid or inactive');
  if (byUser.permissions.has('leads.view_team') && !byUser.permissions.has('leads.view_all')) {
    for (const a of agents) if (!(await canAccessUserRecord(byUser, 'leads', a.id))) throw ApiError.forbidden('You can only assign leads to members of your team');
  }
  const leads = await m.Lead.findAll({ where: { id: leadIds, is_archived: false } });
  const assignedStage = await stageByKey('assigned');
  const newStage = await stageByKey('new_lead');
  const plan = new Map();
  if (method === 'workload') {
    const counts = Object.fromEntries(agents.map((a) => [a.id, 0]));
    const open = await m.Lead.findAll({
      attributes: ['assigned_user_id', [m.sequelize.fn('COUNT', m.sequelize.col('Lead.id')), 'n']],
      where: { assigned_user_id: userIds, is_archived: false }, include: [{ model: m.LeadStage, as: 'stage', attributes: [], where: { is_won: false, is_lost: false, is_closed: false } }],
      group: ['assigned_user_id'], raw: true,
    });
    open.forEach((r) => { counts[r.assigned_user_id] = Number(r.n); });
    for (const l of leads) {
      const [uid] = Object.entries(counts).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
      plan.set(l.id, Number(uid)); counts[uid] += 1;
    }
  } else {
    leads.forEach((l, i) => plan.set(l.id, agents[method === 'round_robin' ? i % agents.length : 0].id));
  }
  await m.sequelize.transaction(async (transaction) => {
    for (const l of leads) {
      const to = plan.get(l.id);
      if (l.assigned_user_id === to) continue;
      await l.update({ assigned_user_id: to }, { transaction });
      if (l.stage_id === newStage.id) await changeStage(l, assignedStage.id, byUser.id, { reason: 'Assigned', transaction });
      await recordAssignment(l, to, byUser.id, method, transaction);
      await m.CampaignLead.update({ assigned_user_id: to }, { where: { lead_id: l.id, status: { [Op.in]: ['pending'] } }, transaction });
    }
  });
  const perUser = {};
  for (const [, uid] of plan) perUser[uid] = (perUser[uid] || 0) + 1;
  for (const [uid, n] of Object.entries(perUser)) {
    await notify(Number(uid), { type: 'lead_assigned', title: `${n} lead${n > 1 ? 's' : ''} assigned to you`, body: `Assigned by ${byUser.model.first_name} (${method.replace('_', ' ')})`, link: '/leads' });
  }
  return { assigned: leads.length, perUser };
}

async function addNote(lead, user, body, { callId, type = 'note' } = {}) {
  return m.LeadNote.create({ lead_id: lead.id, user_id: user.id, call_id: callId || null, body, note_type: type });
}

async function setArchived(lead, archived, user) {
  await lead.update({ is_archived: archived, archived_at: archived ? new Date() : null });
  if (archived) await m.CampaignLead.update({ status: 'removed', locked_by_user_id: null }, { where: { lead_id: lead.id, status: { [Op.in]: ['pending', 'in_progress'] } } });
  await m.LeadNote.create({ lead_id: lead.id, user_id: user.id, note_type: 'system', body: archived ? 'Lead archived' : 'Lead restored' });
  return lead;
}

/** Complete activity history for a lead, newest first. */
async function timeline(lead) {
  const [notes, history, assigns, calls, followUps, consults] = await Promise.all([
    m.LeadNote.findAll({ where: { lead_id: lead.id }, include: [{ model: m.User, as: 'author', attributes: ['id', 'first_name', 'last_name'] }] }),
    m.LeadStatusHistory.findAll({ where: { lead_id: lead.id }, include: [{ model: m.LeadStage, as: 'fromStage', attributes: ['name'] }, { model: m.LeadStage, as: 'toStage', attributes: ['name'] }, { model: m.User, as: 'changedBy', attributes: ['id', 'first_name', 'last_name'] }] }),
    m.LeadAssignment.findAll({ where: { lead_id: lead.id }, include: [{ model: m.User, as: 'assignee', attributes: ['id', 'first_name', 'last_name'] }, { model: m.User, as: 'assigner', attributes: ['id', 'first_name', 'last_name'] }] }),
    m.CallLog.findAll({ where: { lead_id: lead.id }, include: [{ model: m.User, as: 'agent', attributes: ['id', 'first_name', 'last_name'] }, { model: m.CallDisposition, as: 'disposition', include: [{ model: m.DispositionType, as: 'type', attributes: ['name'] }] }] }),
    m.FollowUp.findAll({ where: { lead_id: lead.id } }),
    m.Consultation.findAll({ where: { lead_id: lead.id } }),
  ]);
  const name = (u) => (u ? `${u.first_name} ${u.last_name || ''}`.trim() : 'System');
  const items = [
    ...notes.map((n) => ({ type: 'note', at: n.created_at, title: n.note_type === 'system' ? 'System' : 'Note', body: n.body, by: name(n.author) })),
    ...history.map((h) => ({ type: 'status', at: h.created_at, title: `Stage: ${h.fromStage ? `${h.fromStage.name} → ` : ''}${h.toStage ? h.toStage.name : ''}`, body: h.reason, by: name(h.changedBy) })),
    ...assigns.map((a) => ({ type: 'assignment', at: a.assigned_at, title: `Assigned to ${name(a.assignee)}`, body: `Method: ${a.method.replace('_', ' ')}`, by: name(a.assigner) })),
    ...calls.map((c) => ({ type: 'call', at: c.started_at, title: `${c.direction === 'inbound' ? 'Incoming' : 'Outgoing'} call — ${c.status}`, body: c.disposition ? `${c.disposition.type ? c.disposition.type.name : ''}${c.disposition.notes ? `: ${c.disposition.notes}` : ''}` : `Talk time ${c.talk_duration_seconds}s`, by: name(c.agent), callId: c.id })),
    ...followUps.map((f) => ({ type: 'follow_up', at: f.created_at, title: `Follow-up ${f.status}: ${f.title}`, body: `Due ${f.due_at.toISOString()}`, by: '' })),
    ...consults.map((c) => ({ type: 'consultation', at: c.created_at, title: `Consultation ${c.status}`, body: c.notes, by: '' })),
  ];
  return items.sort((a, b) => new Date(b.at) - new Date(a.at));
}

/* ------------------------------------------------------------------ import */
async function readSpreadsheet(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.csv') {
    const content = fs.readFileSync(filePath, 'utf8').replace(/^﻿/, '');
    const records = parse(content, { columns: false, skip_empty_lines: true, relax_column_count: true, trim: true });
    const [headers = [], ...rows] = records;
    return { headers: headers.map((h, i) => String(h || `Column ${i + 1}`)), rows };
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };
  const all = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = [];
    for (let c = 1; c <= ws.columnCount; c += 1) {
      const v = row.getCell(c).value;
      vals.push(v === null || v === undefined ? '' : typeof v === 'object' ? (v.text || v.result || (v.richText ? v.richText.map((t) => t.text).join('') : v instanceof Date ? v.toISOString() : '')) : String(v));
    }
    all.push(vals);
  });
  const [headers = [], ...rows] = all;
  return { headers: headers.map((h, i) => String(h || `Column ${i + 1}`)), rows };
}

const ALIASES = {
  customer_name: ['name', 'customer name', 'customer', 'full name', 'contact name'], phone: ['phone', 'mobile', 'phone number', 'mobile number', 'contact number'],
  alternate_phone: ['alternate phone', 'alt phone', 'secondary phone'], email: ['email', 'email address'], business_name: ['business', 'business name', 'company', 'company name', 'firm'],
  business_type: ['business type', 'constitution'], industry: ['industry', 'sector'], city: ['city', 'town'], state: ['state'], annual_turnover_range: ['turnover', 'annual turnover'],
  business_age: ['business age', 'vintage'], funding_requirement: ['funding requirement', 'loan amount', 'amount'], funding_purpose: ['purpose', 'funding purpose'],
  lead_source: ['source', 'lead source'], priority: ['priority'], interested_services: ['services', 'interested services'],
};
function suggestMapping(headers) {
  const mapping = {};
  headers.forEach((h, i) => {
    const n = h.toLowerCase().trim();
    const field = Object.entries(ALIASES).find(([f, list]) => f === n.replace(/\s+/g, '_') || list.includes(n));
    if (field && !Object.values(mapping).includes(field[0])) mapping[i] = field[0];
  });
  return mapping;
}

async function previewImport(file) {
  const { headers, rows } = await readSpreadsheet(file.path);
  if (!headers.length) throw ApiError.badRequest('The file has no header row');
  if (rows.length > 20000) throw ApiError.badRequest('Maximum 20,000 rows per import');
  return { importId: path.basename(file.path), fileName: file.originalname, headers, sample: rows.slice(0, 20), totalRows: rows.length, suggestedMapping: suggestMapping(headers), fields: IMPORT_FIELDS };
}

function importPath(importId) {
  if (!/^[\w.-]+$/.test(importId)) throw ApiError.badRequest('Invalid import id');
  const p = path.join(config.uploadDir, 'imports', importId);
  if (!fs.existsSync(p)) throw ApiError.badRequest('Import file expired. Please upload again.');
  return p;
}

/**
 * Commit an import. mapping: { "<columnIndex>": "<field>" }.
 * duplicateStrategy: 'skip' (default) | 'update'. Phones are validated and de-duplicated (in-file and in DB).
 */
async function commitImport({ importId, mapping, duplicateStrategy = 'skip', campaignId, assignment }, user) {
  const filePath = importPath(importId);
  const { rows } = await readSpreadsheet(filePath);
  const fields = Object.entries(mapping || {}).filter(([, f]) => IMPORT_FIELDS.includes(f));
  if (!fields.some(([, f]) => f === 'phone') || !fields.some(([, f]) => f === 'customer_name')) throw ApiError.badRequest('Map at least the customer name and phone columns');
  const result = { total: rows.length, created: 0, updated: 0, duplicates: 0, invalid: 0, dnc: 0, errors: [] };
  const seen = new Set(); const createdIds = [];
  const ENUMS = { priority: ['low', 'medium', 'high', 'urgent'], contact_permission: ['granted', 'pending', 'revoked', 'unknown'], business_registration_status: ['registered', 'not_registered', 'in_progress', 'unknown'], msme_registration_status: ['registered', 'not_registered', 'in_progress', 'unknown'] };
  for (const [idx, row] of rows.entries()) {
    const rec = {};
    fields.forEach(([col, f]) => { rec[f] = row[Number(col)] !== undefined ? String(row[Number(col)]).trim() : ''; });
    const rowNo = idx + 2;
    const phone = normalizePhone(rec.phone);
    if (!rec.customer_name || !phone) { result.invalid += 1; if (result.errors.length < 200) result.errors.push({ row: rowNo, message: !phone ? `Invalid phone "${rec.phone || ''}"` : 'Missing customer name' }); continue; }
    if (seen.has(phone)) { result.duplicates += 1; if (result.errors.length < 200) result.errors.push({ row: rowNo, message: 'Duplicate phone within file' }); continue; }
    seen.add(phone);
    Object.entries(ENUMS).forEach(([k, allowed]) => { if (rec[k] !== undefined) { const v = rec[k].toLowerCase().replace(/\s+/g, '_'); rec[k] = allowed.includes(v) ? v : undefined; } });
    if (rec.funding_requirement !== undefined) { const n = Number(String(rec.funding_requirement).replace(/[^\d.]/g, '')); rec.funding_requirement = Number.isFinite(n) && n > 0 ? n : undefined; }
    if (rec.interested_services !== undefined) rec.interested_services = rec.interested_services ? rec.interested_services.split(/[;,|]/).map((s) => s.trim()).filter(Boolean) : undefined;
    Object.keys(rec).forEach((k) => { if (rec[k] === '' || rec[k] === undefined) delete rec[k]; });
    if (!rec.lead_source) rec.lead_source = 'Import';
    try {
      const dup = await findDuplicate(phone);
      if (dup) {
        if (duplicateStrategy === 'update') {
          const lead = await m.Lead.findByPk(dup.id);
          const { phone: _p, ...rest } = rec;
          await lead.update(Object.fromEntries(Object.entries(rest).filter(([k]) => EDITABLE.includes(k))));
          result.updated += 1;
        } else { result.duplicates += 1; if (result.errors.length < 200) result.errors.push({ row: rowNo, message: `Duplicate of existing lead ${dup.lead_code}` }); }
        continue;
      }
      if (await compliance.dncEntry(phone)) result.dnc += 1;
      const lead = await create({ ...rec, phone, campaign_id: campaignId || undefined }, user, { method: 'import', skipDuplicateCheck: true });
      createdIds.push(lead.id); result.created += 1;
    } catch (err) {
      result.invalid += 1; if (result.errors.length < 200) result.errors.push({ row: rowNo, message: err.message });
    }
  }
  if (assignment && assignment.userIds && assignment.userIds.length && createdIds.length) {
    result.assignment = await distribute(createdIds, assignment.userIds, assignment.method || 'round_robin', user);
  }
  fs.unlink(filePath, () => {});
  realtime.broadcast('leads:imported', { count: result.created });
  return result;
}

module.exports = { create, update, changeStage, distribute, addNote, setArchived, setTags, timeline, leadScope, getAccessibleLead, previewImport, commitImport, findDuplicate, stageByKey, IMPORT_FIELDS, EDITABLE };
