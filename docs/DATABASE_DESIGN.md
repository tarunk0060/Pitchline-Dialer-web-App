# Database design (MySQL 8)

* **44 application tables** + `SequelizeMeta` (migration history), InnoDB, `utf8mb4_unicode_ci`.
* **92 foreign-key constraints**, unique constraints and indexes as listed in `DATABASE_TABLES.md`.
* Source of truth: the Sequelize models (`server/src/models`). The v1 migration builds the schema from them (tables → indexes → foreign keys, which allows the `users.team_id ↔ teams.leader_user_id` cycle). `database/schema.sql` is a `mysqldump --no-data` of a migrated database, so all three always match.
* Regenerate the table reference and full diagram with `npm run docs:schema` (writes `docs/DATABASE_TABLES.md` and `docs/erd.mmd`).

## Conventions

| Convention | Detail |
|---|---|
| Time | All `DATETIME` columns hold **UTC** (`timezone: '+00:00'` in Sequelize; raw SQL formats dates as UTC). Display time zone is a setting (default Asia/Kolkata) |
| Timestamps | `created_at`, `updated_at` on every table (append-only logs omit `updated_at`) |
| Soft delete | `deleted_at` on users, contacts, leads, campaigns, call_scripts, consultations, funding_schemes |
| Provider identifiers | `call_logs (provider, provider_call_id)` and `(provider, provider_report_id)` unique; `call_recordings (provider, provider_recording_id)` unique — prevents duplicates during sync |
| Idempotency | `call_events.idempotency_key` and `webhook_events.idempotency_key` unique; `call_logs.client_request_id` unique (browser-generated per dial) |
| Demo data | `is_demo` on users, leads, contacts, campaigns, calls, recordings, follow-ups, consultations, extensions, notifications. Live mode refuses to dial demo leads |
| Secrets | No secrets in plain text. Passwords bcrypt; refresh/reset tokens SHA-256 hashed; Vonage tokens AES-256-GCM encrypted (`APP_ENCRYPTION_KEY`) |
| Recordings | Only metadata is stored. Audio stays with Vonage and is streamed through the API; provider download paths are never serialised to clients |
| Sensitive data | Lead fields are limited to what the consultation needs; existing-loan information is a short optional free-text field with guidance not to store account numbers |

## Core relationships

```mermaid
erDiagram
  roles ||--o{ users : role_id
  roles ||--o{ role_permissions : role_id
  permissions ||--o{ role_permissions : permission_id
  departments |o--o{ users : department_id
  teams |o--o{ users : team_id
  users |o--o{ teams : leader_user_id
  users ||--o{ user_sessions : user_id
  user_sessions ||--o{ refresh_tokens : session_id
  users ||--o{ agent_status_logs : user_id
  users |o--o| vonage_extensions : user_id
  lead_stages ||--o{ leads : stage_id
  users |o--o{ leads : assigned_user_id
  campaigns |o--o{ leads : campaign_id
  contacts |o--o{ leads : contact_id
  leads ||--o{ lead_notes : lead_id
  leads ||--o{ lead_assignments : lead_id
  leads ||--o{ lead_status_history : lead_id
  leads ||--o{ lead_tag_assignments : lead_id
  lead_tags ||--o{ lead_tag_assignments : tag_id
  campaigns ||--o{ campaign_agents : campaign_id
  users ||--o{ campaign_agents : user_id
  campaigns ||--o{ campaign_leads : campaign_id
  leads ||--o{ campaign_leads : lead_id
  campaigns ||--o{ campaign_sessions : campaign_id
  campaigns ||--o{ campaign_dispositions : campaign_id
  disposition_types ||--o{ campaign_dispositions : disposition_type_id
  call_scripts |o--o{ campaigns : script_id
  users |o--o{ call_logs : user_id
  leads |o--o{ call_logs : lead_id
  campaigns |o--o{ call_logs : campaign_id
  campaign_leads |o--o{ call_logs : campaign_lead_id
  call_logs ||--o{ call_events : call_id
  call_logs ||--o| call_dispositions : call_id
  disposition_types ||--o{ call_dispositions : disposition_type_id
  call_logs |o--o{ call_recordings : call_id
  call_recordings ||--o{ recording_reviews : recording_id
  leads |o--o{ follow_ups : lead_id
  users ||--o{ follow_ups : user_id
  leads ||--o{ consultations : lead_id
  leads ||--o{ customer_documents : lead_id
  leads ||--o{ application_tracking : lead_id
  funding_schemes |o--o{ application_tracking : scheme_id
  leads |o--o{ contact_permissions : lead_id
  users ||--o{ notifications : user_id
  users |o--o{ audit_logs : user_id
```

The complete diagram (all 92 relationships) is in `docs/erd.mmd` (render with any Mermaid viewer).

## Table groups

| Group | Tables |
|---|---|
| Identity & access | `users`, `roles`, `permissions`, `role_permissions`, `user_sessions`, `refresh_tokens`, `departments`, `teams`, `agent_status_logs`, `vonage_extensions`, `integration_tokens` |
| CRM | `contacts`, `leads`, `lead_stages`, `lead_notes`, `lead_assignments`, `lead_status_history`, `lead_tags`, `lead_tag_assignments`, `follow_ups`, `escalations` |
| Compliance | `do_not_call_list`, `contact_permissions` |
| Campaigns | `campaigns`, `campaign_agents`, `campaign_leads`, `campaign_sessions`, `campaign_dispositions`, `call_scripts` |
| Calls | `call_logs`, `call_events`, `call_recordings`, `call_dispositions`, `disposition_types`, `recording_reviews` |
| Consultation | `consultations`, `funding_schemes`, `customer_documents`, `application_tracking` |
| System | `notifications`, `webhook_events`, `api_sync_logs`, `company_settings`, `audit_logs` |

Tables added beyond the requested list: `lead_stages` (customisable pipeline), `campaign_dispositions` (campaign-specific dispositions), `escalations` (team-leader approvals), `integration_tokens` (encrypted Vonage tokens).

## Key indexes

* `call_logs`: `(user_id, started_at)`, `(started_at)`, `(customer_number)`, `(campaign_id, started_at)`, `(user_id, disposition_status)`, `(extension_number, started_at)`, unique provider IDs.
* `campaign_leads`: unique `(campaign_id, lead_id)`, queue index `(campaign_id, status, next_attempt_at)`.
* `leads`: `phone_normalized` (duplicate detection, DNC joins), `(assigned_user_id, stage_id)`, `stage_id`, `follow_up_at`, `created_at`.
* `follow_ups`: `(user_id, status, due_at)`, `(status, reminder_at)` for the reminder job.
* `agent_status_logs`: `(user_id, started_at)`; `audit_logs`: `(entity_type, entity_id)`, `(user_id, created_at)`.

## Transactions

Lead creation/import rows, assignment, stage changes, call creation (with per-agent row lock), state transitions (row lock), dispositions (stage + note + follow-up + DNC + campaign outcome), campaign-lead reservation, DNC propagation, role permission replacement, retention clean-up and token rotation all run in database transactions.
