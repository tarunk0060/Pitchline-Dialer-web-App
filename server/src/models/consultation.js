'use strict';
const { fk, id, str, text, json, bool, date, enumOf, DataTypes } = require('./helpers');

module.exports = (sequelize) => {
  const M = {};

  M.Consultation = sequelize.define('Consultation', {
    id, lead_id: fk('leads', { allowNull: false }), consultant_user_id: fk('users'),
    scheduled_at: date(), duration_minutes: { type: DataTypes.INTEGER, allowNull: true },
    mode: enumOf(['phone', 'video', 'in_person'], 'phone'),
    status: enumOf(['scheduled', 'completed', 'cancelled', 'no_show'], 'scheduled'),
    business_profile: text(), growth_requirements: text(), funding_requirements: text(),
    interested_services: json(), notes: text(), internal_remarks: text(),
    document_checklist: json(), // [{name, status: required|received|verified}]
    application_status: enumOf(['not_started', 'preparing', 'submitted', 'under_review', 'approved', 'rejected'], 'not_started'),
    created_by: fk('users'), is_demo: bool(false),
  }, { tableName: 'consultations', paranoid: true, indexes: [{ fields: ['lead_id'] }, { fields: ['consultant_user_id', 'scheduled_at'] }, { fields: ['status'] }] });

  M.FundingScheme = sequelize.define('FundingScheme', {
    id, name: str(200, false), description: text(), eligibility: text(), required_documents: text(),
    benefits: text(), official_source_url: str(500, false), administering_body: str(200),
    last_verified_at: { type: DataTypes.DATEONLY, allowNull: true }, is_active: bool(true), created_by: fk('users'),
  }, { tableName: 'funding_schemes', paranoid: true, indexes: [{ fields: ['is_active'] }] });

  M.CustomerDocument = sequelize.define('CustomerDocument', {
    id, lead_id: fk('leads', { allowNull: false }), consultation_id: fk('consultations'),
    name: str(200, false), document_type: str(80),
    status: enumOf(['required', 'requested', 'received', 'verified', 'rejected'], 'required'),
    storage_path: str(500), original_name: str(255), mime_type: str(100), size_bytes: { type: DataTypes.INTEGER, allowNull: true },
    uploaded_by: fk('users'), notes: str(500),
  }, { tableName: 'customer_documents', indexes: [{ fields: ['lead_id'] }] });

  M.ApplicationTracking = sequelize.define('ApplicationTracking', {
    id, lead_id: fk('leads', { allowNull: false }), consultation_id: fk('consultations'), scheme_id: fk('funding_schemes'),
    application_type: str(120, false), lender_or_agency: str(200), reference_number: str(100),
    status: enumOf(['draft', 'submitted', 'under_review', 'approved', 'rejected', 'disbursed', 'withdrawn'], 'draft'),
    submitted_at: date(), decision_at: date(),
    amount_requested: { type: DataTypes.DECIMAL(14, 2), allowNull: true }, amount_approved: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    remarks: text(), updated_by: fk('users'),
  }, { tableName: 'application_tracking', indexes: [{ fields: ['lead_id'] }, { fields: ['status'] }] });

  return M;
};
