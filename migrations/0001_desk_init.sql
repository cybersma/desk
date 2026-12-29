-- CyberSMA Desk Shared D1 initial migration (prefix: desk_)
-- Strictly follows CyberSMA Shared D1 Standard (cybersma-saas-shared).

CREATE TABLE IF NOT EXISTS desk_workspace_settings (
  workspace_id TEXT PRIMARY KEY,
  workspace_slug TEXT NOT NULL DEFAULT '',
  lifecycle_status TEXT NOT NULL DEFAULT 'active',
  portal_title TEXT NOT NULL DEFAULT 'IT Service Desk',
  next_seq INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS desk_idx_ws_slug
  ON desk_workspace_settings (workspace_slug);

CREATE TABLE IF NOT EXISTS desk_users (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  workspace_role TEXT NOT NULL DEFAULT 'viewer',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, email)
);

CREATE INDEX IF NOT EXISTS desk_idx_users_ws
  ON desk_users (workspace_id, email);

CREATE TABLE IF NOT EXISTS desk_sla_policies (
  workspace_id TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  first_response_mins INTEGER NOT NULL,
  resolution_mins INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, priority)
);

CREATE TABLE IF NOT EXISTS desk_tickets (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  ticket_code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'support',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  requester_name TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  requester_token TEXT NOT NULL,
  assignee_id TEXT,
  assignee_name TEXT,
  first_response_at INTEGER,
  first_response_due_at INTEGER NOT NULL,
  resolution_due_at INTEGER NOT NULL,
  resolved_at INTEGER,
  csat_score INTEGER,
  csat_comment TEXT,
  it_asset_ticket_id TEXT,
  it_asset_ticket_code TEXT,
  docs_refs_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id),
  UNIQUE (workspace_id, ticket_code)
);

CREATE INDEX IF NOT EXISTS desk_idx_tickets_ws_status
  ON desk_tickets (workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS desk_idx_tickets_ws_email
  ON desk_tickets (workspace_id, requester_email);

CREATE TABLE IF NOT EXISTS desk_comments (
  workspace_id TEXT NOT NULL,
  id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  author_type TEXT NOT NULL CHECK (author_type IN ('requester', 'agent', 'system')),
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0 CHECK (is_internal IN (0, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, id)
);

CREATE INDEX IF NOT EXISTS desk_idx_comments_ws_ticket
  ON desk_comments (workspace_id, ticket_id, created_at ASC);
