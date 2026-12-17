# Database tables (generated)

Generated from the Sequelize models by `npm run docs:schema`. All DATETIME columns are stored in UTC.

## roles

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| key | VARCHAR(50) | NO | UNIQUE |
| name | VARCHAR(100) | NO |  |
| description | VARCHAR(255) | YES |  |
| is_system | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## permissions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| key | VARCHAR(100) | NO | UNIQUE |
| name | VARCHAR(150) | NO |  |
| module | VARCHAR(50) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## role_permissions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| role_id | INTEGER | NO | FK → roles.id (CASCADE) |
| permission_id | INTEGER | NO | FK → permissions.id (CASCADE) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: UNIQUE (role_id, permission_id)

## departments

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(120) | NO | UNIQUE |
| description | VARCHAR(255) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## teams

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(120) | NO | UNIQUE |
| department_id | INTEGER | YES | FK → departments.id (SET NULL) |
| leader_user_id | INTEGER | YES | FK → users.id (SET NULL) |
| daily_call_target | INTEGER | NO |  |
| description | VARCHAR(255) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## users

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| employee_id | VARCHAR(30) | NO | UNIQUE |
| first_name | VARCHAR(80) | NO |  |
| last_name | VARCHAR(80) | YES |  |
| email | VARCHAR(190) | NO | UNIQUE |
| phone | VARCHAR(20) | YES |  |
| password_hash | VARCHAR(100) | NO |  |
| role_id | INTEGER | NO | FK → roles.id (RESTRICT) |
| department_id | INTEGER | YES | FK → departments.id (SET NULL) |
| team_id | INTEGER | YES | FK → teams.id (SET NULL) |
| status | ENUM | NO |  |
| daily_call_target | INTEGER | NO |  |
| availability_status | ENUM | NO |  |
| availability_since | DATETIME | YES |  |
| failed_login_attempts | INTEGER | NO |  |
| locked_until | DATETIME | YES |  |
| last_login_at | DATETIME | YES |  |
| last_seen_at | DATETIME | YES |  |
| password_changed_at | DATETIME | YES |  |
| must_change_password | TINYINT(1) | NO |  |
| password_reset_token_hash | VARCHAR(100) | YES |  |
| password_reset_expires_at | DATETIME | YES |  |
| preferences | JSON | YES |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (role_id); (team_id); (status)

Soft delete: `deleted_at`

## user_sessions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| session_uuid | VARCHAR(36) | NO | UNIQUE |
| ip_address | VARCHAR(64) | YES |  |
| user_agent | VARCHAR(255) | YES |  |
| started_at | DATETIME | NO |  |
| last_seen_at | DATETIME | YES |  |
| ended_at | DATETIME | YES |  |
| end_reason | VARCHAR(40) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (user_id, started_at)

## refresh_tokens

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| session_id | INTEGER | NO | FK → user_sessions.id (CASCADE) |
| token_hash | VARCHAR(100) | NO | UNIQUE |
| expires_at | DATETIME | NO |  |
| revoked_at | DATETIME | YES |  |
| replaced_by_id | INTEGER | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (user_id)

## agent_status_logs

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| session_id | INTEGER | YES | FK → user_sessions.id (SET NULL) |
| status | ENUM | NO |  |
| started_at | DATETIME | NO |  |
| ended_at | DATETIME | YES |  |
| duration_seconds | INTEGER | YES |  |
| reason | VARCHAR(60) | YES |  |
| created_at | DATETIME | NO |  |

Indexes: (user_id, started_at); (status)

## vonage_extensions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| extension_number | VARCHAR(20) | NO | UNIQUE |
| external_id | VARCHAR(64) | YES |  |
| vonage_user_id | VARCHAR(64) | YES |  |
| login_name | VARCHAR(190) | YES |  |
| email | VARCHAR(190) | YES |  |
| display_name | VARCHAR(160) | YES |  |
| location_id | VARCHAR(32) | YES |  |
| caller_id | VARCHAR(32) | YES |  |
| dids | JSON | YES |  |
| handsets | JSON | YES |  |
| dnd_enabled | TINYINT(1) | YES |  |
| device_registration_status | ENUM | NO |  |
| device_checked_at | DATETIME | YES |  |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| last_synced_at | DATETIME | YES |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (vonage_user_id)

## integration_tokens

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| provider | VARCHAR(40) | NO | UNIQUE |
| access_token_enc | TEXT | YES |  |
| refresh_token_enc | TEXT | YES |  |
| access_expires_at | DATETIME | YES |  |
| refresh_expires_at | DATETIME | YES |  |
| last_error | VARCHAR(255) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## audit_logs

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| action | VARCHAR(80) | NO |  |
| entity_type | VARCHAR(60) | YES |  |
| entity_id | VARCHAR(64) | YES |  |
| ip_address | VARCHAR(64) | YES |  |
| user_agent | VARCHAR(255) | YES |  |
| details | JSON | YES |  |
| created_at | DATETIME | NO |  |

Indexes: (entity_type, entity_id); (user_id, created_at); (action); (created_at)

## company_settings

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| key | VARCHAR(80) | NO | UNIQUE |
| value | JSON | YES |  |
| updated_by | INTEGER | YES | FK → users.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## notifications

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| type | ENUM | NO |  |
| title | VARCHAR(200) | NO |  |
| body | VARCHAR(1000) | YES |  |
| link | VARCHAR(255) | YES |  |
| data | JSON | YES |  |
| read_at | DATETIME | YES |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |

Indexes: (user_id, read_at); (created_at)

## api_sync_logs

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| api | ENUM | NO |  |
| operation | VARCHAR(80) | NO |  |
| status | ENUM | NO |  |
| records_fetched | INTEGER | NO |  |
| records_created | INTEGER | NO |  |
| records_updated | INTEGER | NO |  |
| error_message | VARCHAR(500) | YES |  |
| window_start | DATETIME | YES |  |
| window_end | DATETIME | YES |  |
| started_at | DATETIME | NO |  |
| finished_at | DATETIME | YES |  |
| triggered_by | INTEGER | YES | FK → users.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (api, operation, started_at)

## webhook_events

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| provider | VARCHAR(40) | NO |  |
| idempotency_key | VARCHAR(191) | NO | UNIQUE |
| event_type | VARCHAR(60) | YES |  |
| signature_valid | TINYINT(1) | YES |  |
| payload | JSON | YES |  |
| status | ENUM | NO |  |
| error | VARCHAR(500) | YES |  |
| processed_at | DATETIME | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (provider, created_at); (status)

## contacts

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(160) | NO |  |
| phone | VARCHAR(20) | NO |  |
| phone_normalized | VARCHAR(20) | NO |  |
| alternate_phone | VARCHAR(20) | YES |  |
| email | VARCHAR(190) | YES |  |
| company_name | VARCHAR(190) | YES |  |
| designation | VARCHAR(120) | YES |  |
| city | VARCHAR(100) | YES |  |
| state | VARCHAR(100) | YES |  |
| notes | TEXT | YES |  |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (phone_normalized); (name)

Soft delete: `deleted_at`

## lead_stages

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| key | VARCHAR(60) | NO | UNIQUE |
| name | VARCHAR(100) | NO |  |
| color | VARCHAR(20) | YES |  |
| sort_order | INTEGER | NO |  |
| is_qualified | TINYINT(1) | NO |  |
| is_won | TINYINT(1) | NO |  |
| is_lost | TINYINT(1) | NO |  |
| is_closed | TINYINT(1) | NO |  |
| is_active | TINYINT(1) | NO |  |
| is_system | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## leads

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_code | VARCHAR(20) | YES | UNIQUE |
| customer_name | VARCHAR(160) | NO |  |
| phone | VARCHAR(20) | NO |  |
| phone_normalized | VARCHAR(20) | NO |  |
| alternate_phone | VARCHAR(20) | YES |  |
| email | VARCHAR(190) | YES |  |
| business_name | VARCHAR(190) | YES |  |
| business_type | VARCHAR(80) | YES |  |
| industry | VARCHAR(100) | YES |  |
| city | VARCHAR(100) | YES |  |
| state | VARCHAR(100) | YES |  |
| business_registration_status | ENUM | NO |  |
| msme_registration_status | ENUM | NO |  |
| annual_turnover_range | VARCHAR(60) | YES |  |
| business_age | VARCHAR(40) | YES |  |
| funding_requirement | DECIMAL(14,2) | YES |  |
| funding_purpose | VARCHAR(255) | YES |  |
| existing_loan_info | VARCHAR(500) | YES |  |
| interested_services | JSON | YES |  |
| lead_source | VARCHAR(80) | YES |  |
| assigned_user_id | INTEGER | YES | FK → users.id (SET NULL) |
| campaign_id | INTEGER | YES | FK → campaigns.id (SET NULL) |
| stage_id | INTEGER | NO | FK → lead_stages.id (RESTRICT) |
| contact_id | INTEGER | YES | FK → contacts.id (SET NULL) |
| priority | ENUM | NO |  |
| follow_up_at | DATETIME | YES |  |
| contact_permission | ENUM | NO |  |
| interest_level | ENUM | YES |  |
| last_contacted_at | DATETIME | YES |  |
| call_count | INTEGER | NO |  |
| is_archived | TINYINT(1) | NO |  |
| archived_at | DATETIME | YES |  |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (phone_normalized); (assigned_user_id, stage_id); (campaign_id); (stage_id); (follow_up_at); (created_at); (is_archived); (customer_name); (business_name)

Soft delete: `deleted_at`

## lead_notes

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| call_id | INTEGER | YES | FK → call_logs.id (SET NULL) |
| note_type | ENUM | NO |  |
| body | TEXT | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (lead_id, created_at)

## lead_assignments

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| assigned_to | INTEGER | NO | FK → users.id (CASCADE) |
| assigned_by | INTEGER | YES | FK → users.id (SET NULL) |
| method | ENUM | NO |  |
| assigned_at | DATETIME | NO |  |
| unassigned_at | DATETIME | YES |  |
| created_at | DATETIME | NO |  |

Indexes: (lead_id); (assigned_to, assigned_at)

## lead_status_history

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| from_stage_id | INTEGER | YES | FK → lead_stages.id (SET NULL) |
| to_stage_id | INTEGER | NO | FK → lead_stages.id (RESTRICT) |
| changed_by | INTEGER | YES | FK → users.id (SET NULL) |
| call_id | INTEGER | YES | FK → call_logs.id (SET NULL) |
| reason | VARCHAR(255) | YES |  |
| created_at | DATETIME | NO |  |

Indexes: (lead_id, created_at); (to_stage_id, created_at)

## lead_tags

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(60) | NO | UNIQUE |
| color | VARCHAR(20) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## lead_tag_assignments

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| tag_id | INTEGER | NO | FK → lead_tags.id (CASCADE) |
| created_at | DATETIME | NO |  |

Indexes: UNIQUE (lead_id, tag_id)

## do_not_call_list

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| phone_normalized | VARCHAR(20) | NO | UNIQUE |
| reason | VARCHAR(255) | YES |  |
| source | ENUM | NO |  |
| added_by | INTEGER | YES | FK → users.id (SET NULL) |
| expires_at | DATETIME | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## contact_permissions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| phone_normalized | VARCHAR(20) | NO |  |
| permission | ENUM | NO |  |
| channel | ENUM | NO |  |
| source | VARCHAR(80) | YES |  |
| recorded_by | INTEGER | YES | FK → users.id (SET NULL) |
| notes | VARCHAR(500) | YES |  |
| created_at | DATETIME | NO |  |

Indexes: (phone_normalized, created_at); (lead_id)

## follow_ups

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| call_id | INTEGER | YES | FK → call_logs.id (SET NULL) |
| title | VARCHAR(200) | NO |  |
| notes | TEXT | YES |  |
| due_at | DATETIME | NO |  |
| reminder_at | DATETIME | YES |  |
| priority | ENUM | NO |  |
| status | ENUM | NO |  |
| completed_at | DATETIME | YES |  |
| reminder_sent_at | DATETIME | YES |  |
| overdue_notified_at | DATETIME | YES |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (user_id, status, due_at); (status, reminder_at); (lead_id)

## escalations

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| call_id | INTEGER | YES | FK → call_logs.id (SET NULL) |
| raised_by | INTEGER | NO | FK → users.id (CASCADE) |
| assigned_to | INTEGER | YES | FK → users.id (SET NULL) |
| reason | VARCHAR(500) | NO |  |
| status | ENUM | NO |  |
| resolution_notes | VARCHAR(500) | YES |  |
| resolved_by | INTEGER | YES | FK → users.id (SET NULL) |
| resolved_at | DATETIME | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (assigned_to, status)

## call_scripts

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(150) | NO |  |
| content | TEXT | NO |  |
| faqs | JSON | YES |  |
| objections | JSON | YES |  |
| is_active | TINYINT(1) | NO |  |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Soft delete: `deleted_at`

## campaigns

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(150) | NO | UNIQUE |
| description | TEXT | YES |  |
| status | ENUM | NO |  |
| priority | ENUM | NO |  |
| start_date | DATE | YES |  |
| end_date | DATE | YES |  |
| calling_hours_start | VARCHAR(5) | NO |  |
| calling_hours_end | VARCHAR(5) | NO |  |
| calling_days | JSON | YES |  |
| max_attempts | INTEGER | NO |  |
| retry_interval_minutes | INTEGER | NO |  |
| daily_target | INTEGER | NO |  |
| dialing_mode | ENUM | NO |  |
| auto_dial_enabled | TINYINT(1) | NO |  |
| auto_dial_delay_seconds | INTEGER | NO |  |
| require_disposition | TINYINT(1) | NO |  |
| distribution_method | ENUM | NO |  |
| script_id | INTEGER | YES | FK → call_scripts.id (SET NULL) |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (status)

Soft delete: `deleted_at`

## campaign_agents

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| campaign_id | INTEGER | NO | FK → campaigns.id (CASCADE) |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| daily_target | INTEGER | NO |  |
| is_active | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: UNIQUE (campaign_id, user_id)

## campaign_leads

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| campaign_id | INTEGER | NO | FK → campaigns.id (CASCADE) |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| assigned_user_id | INTEGER | YES | FK → users.id (SET NULL) |
| status | ENUM | NO |  |
| attempts | INTEGER | NO |  |
| last_attempt_at | DATETIME | YES |  |
| next_attempt_at | DATETIME | YES |  |
| locked_by_user_id | INTEGER | YES | FK → users.id (SET NULL) |
| locked_at | DATETIME | YES |  |
| last_disposition_type_id | INTEGER | YES | FK → disposition_types.id (SET NULL) |
| priority | INTEGER | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: UNIQUE (campaign_id, lead_id); (campaign_id, status, next_attempt_at); (locked_by_user_id)

## campaign_dispositions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| campaign_id | INTEGER | NO | FK → campaigns.id (CASCADE) |
| disposition_type_id | INTEGER | NO | FK → disposition_types.id (CASCADE) |
| created_at | DATETIME | NO |  |

Indexes: UNIQUE (campaign_id, disposition_type_id)

## campaign_sessions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| campaign_id | INTEGER | NO | FK → campaigns.id (CASCADE) |
| user_id | INTEGER | NO | FK → users.id (CASCADE) |
| status | ENUM | NO |  |
| mode | ENUM | NO |  |
| started_at | DATETIME | NO |  |
| paused_at | DATETIME | YES |  |
| ended_at | DATETIME | YES |  |
| total_paused_seconds | INTEGER | NO |  |
| calls_completed | INTEGER | NO |  |
| leads_skipped | INTEGER | NO |  |
| current_campaign_lead_id | INTEGER | YES | FK → campaign_leads.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (user_id, status); (campaign_id, started_at)

## disposition_types

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(100) | NO | UNIQUE |
| category | ENUM | NO |  |
| sub_dispositions | JSON | YES |  |
| color | VARCHAR(20) | YES |  |
| requires_follow_up | TINYINT(1) | NO |  |
| marks_dnc | TINYINT(1) | NO |  |
| is_connected_outcome | TINYINT(1) | NO |  |
| campaign_lead_outcome | ENUM | NO |  |
| maps_to_stage_id | INTEGER | YES | FK → lead_stages.id (SET NULL) |
| sort_order | INTEGER | NO |  |
| is_active | TINYINT(1) | NO |  |
| is_system | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

## call_logs

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| call_uuid | VARCHAR(36) | NO | UNIQUE |
| client_request_id | VARCHAR(64) | YES | UNIQUE |
| provider | ENUM | NO |  |
| provider_call_id | VARCHAR(128) | YES |  |
| provider_leg_id | VARCHAR(128) | YES |  |
| provider_report_id | VARCHAR(128) | YES |  |
| direction | ENUM | NO |  |
| status | ENUM | NO |  |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| extension_number | VARCHAR(20) | YES |  |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| contact_id | INTEGER | YES | FK → contacts.id (SET NULL) |
| campaign_id | INTEGER | YES | FK → campaigns.id (SET NULL) |
| campaign_lead_id | INTEGER | YES | FK → campaign_leads.id (SET NULL) |
| customer_number | VARCHAR(20) | YES |  |
| from_number | VARCHAR(40) | YES |  |
| to_number | VARCHAR(40) | YES |  |
| started_at | DATETIME | NO |  |
| ringing_at | DATETIME | YES |  |
| answered_at | DATETIME | YES |  |
| ended_at | DATETIME | YES |  |
| ring_duration_seconds | INTEGER | NO |  |
| talk_duration_seconds | INTEGER | NO |  |
| total_duration_seconds | INTEGER | NO |  |
| end_reason | VARCHAR(80) | YES |  |
| is_muted | TINYINT(1) | NO |  |
| recording_available | TINYINT(1) | NO |  |
| disposition_status | ENUM | NO |  |
| sync_source | ENUM | NO |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: UNIQUE (provider, provider_call_id); UNIQUE (provider, provider_report_id); (user_id, started_at); (started_at); (customer_number); (campaign_id, started_at); (lead_id); (status); (user_id, disposition_status); (extension_number, started_at)

## call_events

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| call_id | INTEGER | NO | FK → call_logs.id (CASCADE) |
| event_type | VARCHAR(40) | NO |  |
| from_status | VARCHAR(20) | YES |  |
| to_status | VARCHAR(20) | YES |  |
| source | ENUM | NO |  |
| provider_event_id | VARCHAR(128) | YES |  |
| idempotency_key | VARCHAR(191) | NO | UNIQUE |
| payload | JSON | YES |  |
| occurred_at | DATETIME | NO |  |
| created_at | DATETIME | NO |  |

Indexes: (call_id, occurred_at)

## call_recordings

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| call_id | INTEGER | YES | FK → call_logs.id (SET NULL) |
| provider | ENUM | NO |  |
| provider_recording_id | VARCHAR(64) | NO |  |
| provider_call_id | VARCHAR(128) | YES |  |
| provider_download_path | VARCHAR(500) | YES |  |
| extension_number | VARCHAR(20) | YES |  |
| caller_id | VARCHAR(40) | YES |  |
| dnis | VARCHAR(40) | YES |  |
| direction | VARCHAR(20) | YES |  |
| started_at | DATETIME | YES |  |
| ended_at | DATETIME | YES |  |
| duration_ms | INTEGER | NO |  |
| file_name | VARCHAR(255) | YES |  |
| file_size_bytes | BIGINT | YES |  |
| mime_type | VARCHAR(60) | YES |  |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| campaign_id | INTEGER | YES | FK → campaigns.id (SET NULL) |
| retention_until | DATETIME | YES |  |
| provider_deleted | TINYINT(1) | NO |  |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: UNIQUE (provider, provider_recording_id); (call_id); (started_at); (user_id, started_at); (provider_call_id)

## call_dispositions

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| call_id | INTEGER | NO | FK → call_logs.id (CASCADE) |
| disposition_type_id | INTEGER | NO | FK → disposition_types.id (RESTRICT) |
| sub_disposition | VARCHAR(100) | YES |  |
| notes | TEXT | YES |  |
| interest_level | ENUM | NO |  |
| follow_up_required | TINYINT(1) | NO |  |
| follow_up_at | DATETIME | YES |  |
| updated_stage_id | INTEGER | YES | FK → lead_stages.id (SET NULL) |
| user_id | INTEGER | YES | FK → users.id (SET NULL) |
| lead_id | INTEGER | YES | FK → leads.id (SET NULL) |
| duration_seconds | INTEGER | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (disposition_type_id, created_at); (user_id, created_at)

## recording_reviews

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| recording_id | INTEGER | NO | FK → call_recordings.id (CASCADE) |
| reviewer_id | INTEGER | YES | FK → users.id (SET NULL) |
| rating | TINYINT | YES |  |
| notes | TEXT | YES |  |
| criteria | JSON | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (recording_id); (reviewer_id, created_at)

## consultations

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| consultant_user_id | INTEGER | YES | FK → users.id (SET NULL) |
| scheduled_at | DATETIME | YES |  |
| duration_minutes | INTEGER | YES |  |
| mode | ENUM | NO |  |
| status | ENUM | NO |  |
| business_profile | TEXT | YES |  |
| growth_requirements | TEXT | YES |  |
| funding_requirements | TEXT | YES |  |
| interested_services | JSON | YES |  |
| notes | TEXT | YES |  |
| internal_remarks | TEXT | YES |  |
| document_checklist | JSON | YES |  |
| application_status | ENUM | NO |  |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| is_demo | TINYINT(1) | NO |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (lead_id); (consultant_user_id, scheduled_at); (status)

Soft delete: `deleted_at`

## funding_schemes

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| name | VARCHAR(200) | NO |  |
| description | TEXT | YES |  |
| eligibility | TEXT | YES |  |
| required_documents | TEXT | YES |  |
| benefits | TEXT | YES |  |
| official_source_url | VARCHAR(500) | NO |  |
| administering_body | VARCHAR(200) | YES |  |
| last_verified_at | DATE | YES |  |
| is_active | TINYINT(1) | NO |  |
| created_by | INTEGER | YES | FK → users.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |
| deleted_at | DATETIME | YES |  |

Indexes: (is_active)

Soft delete: `deleted_at`

## customer_documents

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| consultation_id | INTEGER | YES | FK → consultations.id (SET NULL) |
| name | VARCHAR(200) | NO |  |
| document_type | VARCHAR(80) | YES |  |
| status | ENUM | NO |  |
| storage_path | VARCHAR(500) | YES |  |
| original_name | VARCHAR(255) | YES |  |
| mime_type | VARCHAR(100) | YES |  |
| size_bytes | INTEGER | YES |  |
| uploaded_by | INTEGER | YES | FK → users.id (SET NULL) |
| notes | VARCHAR(500) | YES |  |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (lead_id)

## application_tracking

| Column | Type | Null | Key / reference |
|---|---|---|---|
| id | INTEGER | YES | PK |
| lead_id | INTEGER | NO | FK → leads.id (CASCADE) |
| consultation_id | INTEGER | YES | FK → consultations.id (SET NULL) |
| scheme_id | INTEGER | YES | FK → funding_schemes.id (SET NULL) |
| application_type | VARCHAR(120) | NO |  |
| lender_or_agency | VARCHAR(200) | YES |  |
| reference_number | VARCHAR(100) | YES |  |
| status | ENUM | NO |  |
| submitted_at | DATETIME | YES |  |
| decision_at | DATETIME | YES |  |
| amount_requested | DECIMAL(14,2) | YES |  |
| amount_approved | DECIMAL(14,2) | YES |  |
| remarks | TEXT | YES |  |
| updated_by | INTEGER | YES | FK → users.id (SET NULL) |
| created_at | DATETIME | NO |  |
| updated_at | DATETIME | NO |  |

Indexes: (lead_id); (status)

