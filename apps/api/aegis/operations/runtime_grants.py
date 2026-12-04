"""Reviewed runtime privileges shared by deployment and isolated recovery.

Pure SQL definitions; granting remains a host/deployment administrator action.
No owner credentials are passed to normal API or worker containers.
"""

RUNTIME_PERMISSIONS = (
    "GRANT USAGE ON SCHEMA public TO aegis_app",
    "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aegis_app",
    "REVOKE ALL ON alembic_version FROM aegis_app",
    "REVOKE UPDATE, DELETE ON audit_events, telemetry_events, detection_evidence, validation_results, rule_versions, schedule_occurrences, lab_verifications, runner_receipts, runner_cleanups, telemetry_collections FROM aegis_app",
    "REVOKE UPDATE, DELETE ON schedules, schedule_authorizations, runner_dispatches FROM aegis_app",
    "GRANT UPDATE (state, reason, next_due_at, occurrences_count) ON schedules TO aegis_app",
    "REVOKE UPDATE, DELETE ON rule_test_links FROM aegis_app",
    "GRANT UPDATE (retired_at, retired_by) ON rule_test_links TO aegis_app",
    "GRANT UPDATE (generation) ON runner_dispatches TO aegis_app",
    "GRANT UPDATE (revoked_at) ON schedule_authorizations TO aegis_app",
    "REVOKE UPDATE, DELETE ON scheduled_reports FROM aegis_app",
    "GRANT UPDATE (state, attempts, next_attempt_at, error_code, document, document_sha256, generated_at) ON scheduled_reports TO aegis_app",
    "REVOKE INSERT, UPDATE, DELETE ON attack_catalog_releases, attack_catalog_state, attack_techniques FROM aegis_app",
    "DO $$ BEGIN IF to_regclass('workspaces') IS NOT NULL THEN REVOKE INSERT, UPDATE, DELETE ON workspaces FROM aegis_app; REVOKE UPDATE ON workspace_memberships FROM aegis_app; GRANT UPDATE (role) ON workspace_memberships TO aegis_app; END IF; END $$",
    # Historical b7 recovery remains supported without Atomic tables.
    "DO $$ BEGIN IF to_regclass('atomic_documents') IS NOT NULL THEN REVOKE UPDATE, DELETE ON atomic_documents, atomic_entries, atomic_reviews FROM aegis_app; END IF; END $$",
    "DO $$ BEGIN IF to_regclass('user_mfa') IS NOT NULL THEN REVOKE UPDATE ON user_mfa FROM aegis_app; GRANT UPDATE (encrypted_secret, last_timecode, recovery_hashes, recovery_session_hash, recovery_expires_at) ON user_mfa TO aegis_app; END IF; END $$",
)
