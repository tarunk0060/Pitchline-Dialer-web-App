'use strict';
/**
 * DEVELOPMENT-ONLY demo data. Every generated row is flagged is_demo = true and live telephony
 * refuses to dial demo leads, so demo data can never trigger a real call.
 * All demo accounts use the password  Demo@12345
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { DateTime } = require('luxon');
const m = require('../../models');
const config = require('../../config');

const DEMO_PASSWORD = 'Demo@12345';

function prng(seed) { // mulberry32 — deterministic demo data
  let a = seed;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan', 'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Kavya', 'Meera', 'Priya', 'Neha', 'Rohan', 'Kabir', 'Farhan', 'Gurpreet', 'Lakshmi', 'Suresh', 'Ramesh', 'Pooja', 'Sneha', 'Manoj', 'Deepak', 'Nikhil'];
const LAST = ['Sharma', 'Verma', 'Patel', 'Reddy', 'Iyer', 'Nair', 'Gupta', 'Singh', 'Khan', 'Das', 'Mehta', 'Joshi', 'Kulkarni', 'Bose', 'Chopra', 'Agarwal', 'Pillai', 'Rao', 'Malhotra', 'Bhat'];
const BIZ = ['Traders', 'Enterprises', 'Industries', 'Foods', 'Textiles', 'Logistics', 'Tech Solutions', 'Agro Products', 'Packaging', 'Engineering Works', 'Pharma Distributors', 'Auto Parts', 'Garments', 'Furniture', 'Printers'];
const INDUSTRIES = ['Manufacturing', 'Retail', 'Food Processing', 'Textiles', 'IT Services', 'Logistics', 'Agriculture', 'Healthcare', 'Construction', 'Hospitality'];
const CITIES = [['Mumbai', 'Maharashtra'], ['Pune', 'Maharashtra'], ['Bengaluru', 'Karnataka'], ['Chennai', 'Tamil Nadu'], ['Hyderabad', 'Telangana'], ['Ahmedabad', 'Gujarat'], ['Jaipur', 'Rajasthan'], ['Lucknow', 'Uttar Pradesh'], ['Indore', 'Madhya Pradesh'], ['Kochi', 'Kerala'], ['Kolkata', 'West Bengal'], ['Delhi', 'Delhi']];
const SOURCES = ['Website', 'Referral', 'Facebook Ads', 'Google Ads', 'Trade Fair', 'Cold List', 'Partner CA'];
const TURNOVER = ['< 40 Lakh', '40 Lakh - 1 Cr', '1 Cr - 5 Cr', '5 Cr - 25 Cr', '> 25 Cr'];
const AGES = ['< 1 year', '1-3 years', '3-5 years', '5-10 years', '> 10 years'];
const PURPOSES = ['Working capital', 'Machinery purchase', 'Business expansion', 'New unit setup', 'Inventory', 'Technology upgrade'];
const SERVICES = ['Business Loan', 'MSME Loan', 'Government Subsidy', 'Startup Funding', 'Working Capital', 'Business Consultation', 'MSME Registration', 'Project Report'];
const CAMPAIGNS = [
  ['MSME Business Loans', 'Outreach to MSME owners exploring business loans.'],
  ['Government Funding', 'Help businesses understand government funding programmes relevant to them.'],
  ['Startup Funding', 'Early-stage founders looking for funding options.'],
  ['Business Expansion', 'Established businesses planning expansion.'],
  ['Government Subsidies', 'Businesses that may benefit from subsidy guidance.'],
  ['Business Consultation', 'General business growth consultation.'],
  ['Existing Customer Follow-ups', 'Follow-ups with existing customers.'],
];

async function seedDemo() {
  const existing = await m.User.count({ where: { is_demo: true } });
  if (existing > 0) return { skipped: true, reason: 'Demo data already present' };
  const rnd = prng(20260101);
  const pickOne = (arr) => arr[Math.floor(rnd() * arr.length)];
  const between = (a, b) => Math.floor(a + rnd() * (b - a + 1));
  const tz = config.appTimezone;
  const hash = await bcrypt.hash(DEMO_PASSWORD, config.security.bcryptRounds);
  const roles = Object.fromEntries((await m.Role.findAll()).map((r) => [r.key, r.id]));
  const stages = await m.LeadStage.findAll({ order: [['sort_order', 'ASC']] });
  const stageByKey = Object.fromEntries(stages.map((s) => [s.key, s]));
  const dispositions = await m.DispositionType.findAll();
  const dispByName = Object.fromEntries(dispositions.map((d) => [d.name, d]));
  const now = new Date();

  return m.sequelize.transaction(async (transaction) => {
    const o = { transaction };
    const sales = await m.Department.create({ name: 'Sales', description: 'Outbound and inbound sales (demo)' }, o);
    const advisory = await m.Department.create({ name: 'Advisory', description: 'Consultation and funding advisory (demo)' }, o);

    const mk = (n, first, last, role, extra = {}) => ({
      employee_id: `EMP${String(n).padStart(3, '0')}`, first_name: first, last_name: last, email: extra.email,
      password_hash: hash, role_id: roles[role], status: 'active', is_demo: true, password_changed_at: now,
      daily_call_target: role === 'sales_agent' ? 60 : 0, department_id: extra.department_id || sales.id, availability_status: 'offline',
      phone: `+9190000000${String(n).padStart(2, '0')}`,
    });
    const superAdmin = await m.User.create(mk(1, 'Sanjana', 'Kapoor', 'super_admin', { email: 'superadmin@demo.local' }), o);
    const admin = await m.User.create(mk(2, 'Rahul', 'Menon', 'admin', { email: 'admin@demo.local' }), o);
    const leader1 = await m.User.create(mk(3, 'Anita', 'Desai', 'team_leader', { email: 'leader1@demo.local' }), o);
    const leader2 = await m.User.create(mk(4, 'Vikram', 'Rao', 'team_leader', { email: 'leader2@demo.local', department_id: advisory.id }), o);
    const teamA = await m.Team.create({ name: 'Team Alpha', department_id: sales.id, leader_user_id: leader1.id, daily_call_target: 180 }, o);
    const teamB = await m.Team.create({ name: 'Team Beta', department_id: advisory.id, leader_user_id: leader2.id, daily_call_target: 180 }, o);
    await leader1.update({ team_id: teamA.id }, o);
    await leader2.update({ team_id: teamB.id }, o);
    const agentNames = [['Karan', 'Shah'], ['Divya', 'Iyer'], ['Imran', 'Qureshi'], ['Pallavi', 'Joshi'], ['Arvind', 'Nair'], ['Simran', 'Kaur']];
    const agents = [];
    for (const [i, [f, l]] of agentNames.entries()) {
      agents.push(await m.User.create({ ...mk(5 + i, f, l, 'sales_agent', { email: `agent${i + 1}@demo.local`, department_id: i < 3 ? sales.id : advisory.id }), team_id: i < 3 ? teamA.id : teamB.id }, o));
    }
    const allStaff = [superAdmin, admin, leader1, leader2, ...agents];
    let ext = 101;
    for (const u of allStaff) {
      await m.VonageExtension.create({
        extension_number: String(ext), display_name: `${u.first_name} ${u.last_name}`, email: u.email, login_name: u.email.split('@')[0],
        user_id: u.id, is_demo: true, dids: [], handsets: [{ handset_name: 'Demo softphone', sip_id: `demo-${ext}` }], device_registration_status: 'unknown',
      }, o);
      ext += 1;
    }
    // One unmapped demo extension so the "associate extension" flow can be tried.
    await m.VonageExtension.create({ extension_number: '199', display_name: 'Unassigned (demo)', is_demo: true, dids: [], handsets: [] }, o);

    const script = await m.CallScript.create({
      name: 'Standard funding discovery script (demo)',
      content: [
        '1. Greet: "Good morning, this is {agent} from {company}. Am I speaking with {customer}?"',
        '2. Recording disclosure (if enabled in Settings).',
        '3. Purpose: explain that we help businesses explore funding, subsidy and loan options.',
        '4. Discovery: business type, years in operation, approximate turnover range, funding need and purpose.',
        '5. Next step: offer a consultation with an advisor; schedule a follow-up if the customer is busy.',
        '6. Close: confirm the follow-up time and thank the customer.',
      ].join('\n'),
      faqs: [
        { question: 'Do you charge a fee?', answer: 'Explain the company fee policy as defined by your management (configure this answer in Settings > Scripts).' },
        { question: 'Which schemes am I eligible for?', answer: 'Eligibility depends on official scheme rules. Refer only to schemes in the Funding Schemes knowledge base with a verified official source.' },
      ],
      objections: [
        { objection: 'I am not interested.', response: 'Acknowledge, ask if funding could help in the next 6-12 months, and offer to call back later.' },
        { objection: 'Send me details on WhatsApp/email.', response: 'Confirm consent for the channel, note it, and schedule a follow-up.' },
      ],
      created_by: admin.id,
    }, o);

    const campaigns = [];
    for (const [i, [name, description]] of CAMPAIGNS.entries()) {
      campaigns.push(await m.Campaign.create({
        name, description: `${description} (demo)`, status: i < 5 ? 'active' : i === 5 ? 'paused' : 'draft',
        priority: ['high', 'medium', 'medium', 'low', 'medium', 'low', 'medium'][i],
        start_date: DateTime.now().setZone(tz).minus({ days: 30 }).toISODate(), end_date: DateTime.now().setZone(tz).plus({ days: 60 }).toISODate(),
        calling_hours_start: '09:00', calling_hours_end: '20:00', calling_days: [1, 2, 3, 4, 5, 6], max_attempts: 3,
        retry_interval_minutes: 120, daily_target: 120, dialing_mode: i % 2 === 0 ? 'power' : 'preview', auto_dial_enabled: false,
        require_disposition: true, distribution_method: ['round_robin', 'workload', 'manual'][i % 3], script_id: script.id, created_by: admin.id, is_demo: true,
      }, o));
    }
    for (const [i, c] of campaigns.entries()) {
      const team = i % 2 === 0 ? agents.slice(0, 3) : agents.slice(3);
      await m.CampaignAgent.bulkCreate(team.map((a) => ({ campaign_id: c.id, user_id: a.id, daily_target: 40 })), o);
      await m.CampaignDisposition.bulkCreate(dispositions.map((d) => ({ campaign_id: c.id, disposition_type_id: d.id })), o);
    }

    const tags = await m.LeadTag.bulkCreate([
      { name: 'hot', color: '#ef4444' }, { name: 'msme', color: '#6366f1' }, { name: 'women-entrepreneur', color: '#db2777' },
      { name: 'manufacturing', color: '#0ea5e9' }, { name: 'repeat', color: '#16a34a' },
    ], o);

    // Weighted stage distribution
    const stageWeights = [['new_lead', 18], ['assigned', 20], ['contacted', 16], ['interested', 12], ['not_interested', 8], ['qualified', 7],
      ['consultation_scheduled', 5], ['consultation_completed', 3], ['documents_pending', 3], ['documents_received', 2], ['proposal_shared', 2],
      ['negotiation', 1], ['converted', 3], ['application_submitted', 2], ['funding_approved', 1], ['lost', 3], ['closed', 1]];
    const totalW = stageWeights.reduce((a, [, w]) => a + w, 0);
    const pickStage = () => { let r = rnd() * totalW; for (const [k, w] of stageWeights) { r -= w; if (r <= 0) return stageByKey[k]; } return stageByKey.new_lead; };

    const leadRows = [];
    for (let i = 0; i < 160; i += 1) {
      const [city, state] = pickOne(CITIES);
      const first = pickOne(FIRST); const last = pickOne(LAST);
      const stage = pickStage();
      const agent = stage.key === 'new_lead' ? null : agents[i % agents.length];
      const campaign = campaigns[i % 5];
      const phone = `+9198${String(10000000 + i * 7919).slice(-8)}`;
      const created = DateTime.now().minus({ days: between(0, 40), hours: between(0, 23) }).toJSDate();
      leadRows.push({
        lead_code: `LD-${String(i + 1).padStart(6, '0')}`, customer_name: `${first} ${last}`, phone, phone_normalized: phone,
        email: `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.com`, business_name: `${last} ${pickOne(BIZ)}`,
        business_type: pickOne(['Proprietorship', 'Partnership', 'Private Limited', 'LLP']), industry: pickOne(INDUSTRIES), city, state,
        business_registration_status: pickOne(['registered', 'registered', 'not_registered', 'unknown']),
        msme_registration_status: pickOne(['registered', 'not_registered', 'in_progress', 'unknown']),
        annual_turnover_range: pickOne(TURNOVER), business_age: pickOne(AGES), funding_requirement: between(2, 200) * 100000,
        funding_purpose: pickOne(PURPOSES), interested_services: [pickOne(SERVICES), pickOne(SERVICES)].filter((v, j, a) => a.indexOf(v) === j),
        lead_source: pickOne(SOURCES), assigned_user_id: agent ? agent.id : null, campaign_id: campaign.id, stage_id: stage.id,
        priority: pickOne(['low', 'medium', 'medium', 'high', 'urgent']), contact_permission: pickOne(['granted', 'granted', 'pending', 'unknown']),
        interest_level: stage.is_qualified ? 'high' : pickOne(['none', 'low', 'medium']), created_by: admin.id, is_demo: true,
        created_at: created, updated_at: created,
      });
    }
    const leads = await m.Lead.bulkCreate(leadRows, o);
    await m.LeadTagAssignment.bulkCreate(leads.filter((_, i) => i % 4 === 0).map((l, i) => ({ lead_id: l.id, tag_id: tags[i % tags.length].id })), o);
    await m.LeadAssignment.bulkCreate(leads.filter((l) => l.assigned_user_id).map((l) => ({ lead_id: l.id, assigned_to: l.assigned_user_id, assigned_by: admin.id, method: 'round_robin', assigned_at: l.created_at })), o);
    await m.LeadStatusHistory.bulkCreate(leads.map((l) => ({ lead_id: l.id, from_stage_id: null, to_stage_id: l.stage_id, changed_by: admin.id, reason: 'Demo seed', created_at: l.created_at })), o);
    await m.CampaignLead.bulkCreate(leads.map((l, i) => {
      const done = !['new_lead', 'assigned'].includes(stages.find((s) => s.id === l.stage_id).key);
      return { campaign_id: l.campaign_id, lead_id: l.id, assigned_user_id: l.assigned_user_id, status: done ? 'completed' : 'pending', attempts: done ? 1 : 0, priority: i % 3 };
    }), o);

    // One opted-out lead to demonstrate DNC enforcement.
    await m.DoNotCall.create({ phone_normalized: leads[7].phone_normalized, reason: 'Customer asked not to be called (demo)', source: 'customer_request', added_by: admin.id }, o);
    await leads[7].update({ contact_permission: 'revoked' }, o);
    await m.ContactPermission.create({ lead_id: leads[7].id, phone_normalized: leads[7].phone_normalized, permission: 'revoked', channel: 'call', source: 'demo', recorded_by: admin.id }, o);

    // Historical calls for 14 days
    const calls = []; const meta = [];
    const assigned = leads.filter((l) => l.assigned_user_id);
    for (let d = 13; d >= 0; d -= 1) {
      const day = DateTime.now().setZone(tz).minus({ days: d }).startOf('day');
      if (day.weekday === 7) continue;
      for (const agent of agents) {
        const count = d === 0 ? between(3, 8) : between(8, 18);
        for (let k = 0; k < count; k += 1) {
          let start = day.plus({ hours: 10, minutes: between(0, 510) });
          if (start.toJSDate() > now) start = DateTime.now().minus({ minutes: between(10, 300) });
          const myLeads = assigned.filter((l) => l.assigned_user_id === agent.id);
          const lead = myLeads.length ? pickOne(myLeads) : pickOne(assigned);
          const inbound = rnd() < 0.15;
          const r = rnd();
          let status = 'completed'; let talk = 0; let ring = between(5, 25);
          if (inbound) { if (r < 0.25) status = 'unanswered'; else talk = between(30, 600); } else if (r < 0.6) talk = between(30, 720); else if (r < 0.78) status = 'unanswered'; else if (r < 0.92) status = 'busy'; else { status = 'failed'; ring = 0; }
          const startedAt = start.toJSDate();
          const answeredAt = talk ? new Date(startedAt.getTime() + ring * 1000) : null;
          const endedAt = new Date(startedAt.getTime() + (ring + talk) * 1000);
          const ext = 105 + agents.indexOf(agent);
          calls.push({
            call_uuid: crypto.randomUUID(), provider: 'mock', provider_call_id: `mock-${crypto.randomUUID()}`, direction: inbound ? 'inbound' : 'outbound', status,
            user_id: agent.id, extension_number: String(ext), lead_id: lead.id, campaign_id: inbound ? null : lead.campaign_id,
            customer_number: lead.phone_normalized, from_number: inbound ? lead.phone_normalized : String(ext), to_number: inbound ? String(ext) : lead.phone_normalized,
            started_at: startedAt, ringing_at: status === 'failed' ? null : new Date(startedAt.getTime() + 1000), answered_at: answeredAt, ended_at: endedAt,
            ring_duration_seconds: ring, talk_duration_seconds: talk, total_duration_seconds: ring + talk, end_reason: talk ? 'normal_clearing' : status,
            recording_available: talk > 0, disposition_status: 'submitted', sync_source: 'mock', is_demo: true, created_at: startedAt, updated_at: endedAt,
          });
          meta.push({ lead, agent, talk, status, inbound });
        }
      }
    }
    const callRows = await m.CallLog.bulkCreate(calls, o);
    const positive = ['Interested', 'Not Interested', 'Callback Requested', 'Consultation Required', 'Documents Requested', 'Not Eligible', 'Converted', 'Customer Unavailable', 'Language Barrier'];
    const dispRows = []; const recRows = []; const eventRows = []; const followRows = [];
    callRows.forEach((c, i) => {
      const { lead, agent, talk, status } = meta[i];
      const dName = talk ? pickOne(positive) : status === 'busy' ? 'Busy' : status === 'failed' ? pickOne(['Switched Off', 'Invalid Number']) : 'No Answer';
      const dt = dispByName[dName];
      dispRows.push({
        call_id: c.id, disposition_type_id: dt.id, sub_disposition: (dt.sub_dispositions || [])[0] || null, notes: talk ? 'Discussed requirements (demo note).' : null,
        interest_level: dName === 'Interested' || dName === 'Converted' ? 'high' : talk ? 'medium' : 'none', follow_up_required: dt.requires_follow_up,
        user_id: agent.id, lead_id: lead.id, duration_seconds: c.talk_duration_seconds, created_at: c.ended_at, updated_at: c.ended_at,
      });
      eventRows.push(
        { call_id: c.id, event_type: 'state_change', from_status: null, to_status: 'initiating', source: 'mock', idempotency_key: `seed:${c.call_uuid}:0`, occurred_at: c.started_at, created_at: c.started_at },
        { call_id: c.id, event_type: 'state_change', from_status: 'initiating', to_status: c.status, source: 'mock', idempotency_key: `seed:${c.call_uuid}:1`, occurred_at: c.ended_at, created_at: c.ended_at },
      );
      if (talk) {
        recRows.push({
          call_id: c.id, provider: 'mock', provider_recording_id: `demo-rec-${c.id}`, provider_call_id: c.provider_call_id, extension_number: c.extension_number,
          caller_id: c.from_number, dnis: c.to_number, direction: c.direction.toUpperCase(), started_at: c.started_at, ended_at: c.ended_at, duration_ms: talk * 1000,
          file_name: `demo-recording-${c.id}.wav`, mime_type: 'audio/wav', lead_id: lead.id, user_id: agent.id, campaign_id: c.campaign_id, is_demo: true,
          created_at: c.ended_at, updated_at: c.ended_at,
        });
      }
      if (dt.requires_follow_up && rnd() < 0.7) {
        const due = new Date(c.ended_at.getTime() + between(-2, 5) * 86400000 + between(1, 6) * 3600000);
        const done = due < now && rnd() < 0.5;
        followRows.push({
          lead_id: lead.id, user_id: agent.id, created_by: agent.id, call_id: c.id, title: `Follow up with ${lead.customer_name}`, notes: `${dName} (demo)`,
          due_at: due, reminder_at: new Date(due.getTime() - 10 * 60000), priority: pickOne(['medium', 'high']), status: done ? 'completed' : 'pending',
          completed_at: done ? due : null, reminder_sent_at: due < now ? due : null, overdue_notified_at: due < now ? due : null, is_demo: true,
        });
      }
    });
    await m.CallDisposition.bulkCreate(dispRows, o);
    await m.CallEvent.bulkCreate(eventRows, o);
    const recs = await m.CallRecording.bulkCreate(recRows, o);
    await m.FollowUp.bulkCreate(followRows, o);
    await m.RecordingReview.bulkCreate(recs.filter((_, i) => i % 9 === 0).map((r, i) => ({
      recording_id: r.id, reviewer_id: i % 2 ? leader1.id : leader2.id, rating: between(3, 5), notes: 'Good discovery questions; confirm recording disclosure earlier (demo review).',
      criteria: { greeting: between(3, 5), disclosure: between(3, 5), discovery: between(2, 5), closing: between(3, 5) },
    })), o);
    for (const l of assigned) {
      const last = callRows.filter((c) => c.lead_id === l.id).sort((a, b) => b.started_at - a.started_at)[0];
      if (last) await l.update({ last_contacted_at: last.started_at, call_count: callRows.filter((c) => c.lead_id === l.id).length }, o);
    }

    // Consultations & applications
    const qualified = leads.filter((l) => stages.find((s) => s.id === l.stage_id).is_qualified).slice(0, 12);
    for (const [i, l] of qualified.entries()) {
      const consult = await m.Consultation.create({
        lead_id: l.id, consultant_user_id: i % 2 ? leader2.id : leader1.id, scheduled_at: DateTime.now().plus({ days: between(-10, 7), hours: between(1, 6) }).toJSDate(),
        duration_minutes: 30, mode: pickOne(['phone', 'video']), status: i % 3 === 0 ? 'completed' : 'scheduled',
        business_profile: `${l.business_name} — ${l.industry}, ${l.city}. (demo)`, growth_requirements: 'Expand capacity and reach new customers. (demo)',
        funding_requirements: `Approx. ₹${Number(l.funding_requirement).toLocaleString('en-IN')} for ${l.funding_purpose}. (demo)`,
        interested_services: l.interested_services, notes: 'Initial discovery completed (demo).', internal_remarks: 'Verify documents before proposal (demo).',
        document_checklist: [{ name: 'PAN card', status: 'received' }, { name: 'GST registration', status: 'required' }, { name: 'Bank statements (12 months)', status: 'required' }, { name: 'Udyam registration', status: i % 2 ? 'received' : 'required' }],
        application_status: i % 4 === 0 ? 'submitted' : 'preparing', created_by: admin.id, is_demo: true,
      }, o);
      if (i % 4 === 0) {
        await m.ApplicationTracking.create({ lead_id: l.id, consultation_id: consult.id, application_type: 'Business loan application (demo)', lender_or_agency: 'Demo Bank', status: 'submitted', submitted_at: now, amount_requested: l.funding_requirement, remarks: 'Demo record', updated_by: admin.id }, o);
      }
      await m.CustomerDocument.bulkCreate([
        { lead_id: l.id, consultation_id: consult.id, name: 'PAN card', document_type: 'identity', status: 'received', uploaded_by: agents[0].id },
        { lead_id: l.id, consultation_id: consult.id, name: 'GST registration', document_type: 'registration', status: 'requested' },
      ], o);
    }

    // Agent status history for the last 7 days (for availability reports)
    const statusRows = [];
    for (let d = 6; d >= 1; d -= 1) {
      const day = DateTime.now().setZone(tz).minus({ days: d }).startOf('day');
      if (day.weekday === 7) continue;
      for (const a of agents) {
        let t = day.plus({ hours: 9, minutes: between(30, 60) });
        const end = day.plus({ hours: 18, minutes: between(0, 45) });
        while (t < end) {
          const st = pickOne(['available', 'available', 'on_call', 'on_call', 'after_call_work', 'break', 'busy', 'meeting']);
          const dur = st === 'break' ? between(10, 20) : st === 'meeting' ? between(15, 45) : between(5, 40);
          const e = DateTime.min(t.plus({ minutes: dur }), end);
          statusRows.push({ user_id: a.id, status: st, started_at: t.toJSDate(), ended_at: e.toJSDate(), duration_seconds: Math.round(e.diff(t).as('seconds')), created_at: t.toJSDate() });
          t = e;
        }
        statusRows.push({ user_id: a.id, status: 'offline', started_at: end.toJSDate(), ended_at: day.plus({ days: 1, hours: 9 }).toJSDate(), duration_seconds: Math.round(day.plus({ days: 1, hours: 9 }).diff(end).as('seconds')), created_at: end.toJSDate() });
      }
    }
    await m.AgentStatusLog.bulkCreate(statusRows, o);

    await m.Notification.bulkCreate(allStaff.map((u) => ({
      user_id: u.id, type: 'announcement', title: 'Welcome to Pitchline (demo)', body: 'This workspace is running in MOCK mode. All calls, recordings and statistics shown are demonstration data.', is_demo: true,
    })), o);

    return { users: allStaff.length, leads: leads.length, campaigns: campaigns.length, calls: callRows.length, recordings: recs.length, followUps: followRows.length, password: DEMO_PASSWORD };
  });
}

module.exports = { seedDemo, DEMO_PASSWORD };
