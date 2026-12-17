-- DeftlyForge Initial Schema (Migration 0001)
-- Lightweight, migration-backed SQLite persistence for CAD project workspaces,
-- validation jobs, provenance manifests, revisions, immutable reviews, and audit logs.

CREATE TABLE IF NOT EXISTS df_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  root_path TEXT NOT NULL,
  default_profile TEXT NOT NULL DEFAULT 'strict-manifold',
  unit TEXT NOT NULL DEFAULT 'mm',
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_cad_files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  format TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  registered_at TEXT NOT NULL,
  UNIQUE(project_id, rel_path)
);

CREATE TABLE IF NOT EXISTS df_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  version TEXT NOT NULL,
  description TEXT NOT NULL,
  config_json TEXT NOT NULL,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  profile_name TEXT NOT NULL,
  status TEXT NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'cli',
  started_at TEXT NOT NULL,
  finished_at TEXT,
  duration_ms INTEGER,
  engine_version TEXT NOT NULL,
  wasm_sha256 TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS df_job_diagnostics (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES df_jobs(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  severity TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_artifacts (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES df_jobs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_provenance (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE REFERENCES df_jobs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  input_hashes_json TEXT NOT NULL,
  output_hashes_json TEXT NOT NULL,
  engine_version TEXT NOT NULL,
  wasm_sha256 TEXT NOT NULL,
  profile_snapshot_json TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  job_id TEXT NOT NULL REFERENCES df_jobs(id) ON DELETE RESTRICT,
  parent_revision_id TEXT REFERENCES df_revisions(id) ON DELETE SET NULL,
  metadata_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(project_id, label)
);

CREATE TABLE IF NOT EXISTS df_reviews (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES df_projects(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL REFERENCES df_revisions(id) ON DELETE CASCADE,
  requester TEXT NOT NULL,
  reviewer TEXT,
  status TEXT NOT NULL,
  decision_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_review_events (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL REFERENCES df_reviews(id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  event_type TEXT NOT NULL,
  comment TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS df_audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  status TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_df_jobs_project ON df_jobs(project_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_df_artifacts_job ON df_artifacts(job_id);
CREATE INDEX IF NOT EXISTS idx_df_revisions_project ON df_revisions(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_df_reviews_project ON df_reviews(project_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_df_audit_created ON df_audit_logs(created_at DESC);
