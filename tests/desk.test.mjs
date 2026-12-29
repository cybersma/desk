import test from 'node:test';
import assert from 'node:assert/strict';

import { mapWorkspaceRole } from '../src/auth.js';
import { buildSessionCookie, signSession } from '../src/crypto.js';
import { autoCloseResolvedTickets, handleRequest } from '../src/index.js';
import { destroyWorkspaceData, exportWorkspaceSnapshot, restoreWorkspaceSnapshot, setWorkspaceLifecycle } from '../src/lifecycle.js';

function createMemoryD1() {
  const tables = new Map([
    ['desk_workspace_settings', []],
    ['desk_users', []],
    ['desk_sla_policies', []],
    ['desk_tickets', []],
    ['desk_comments', []],
  ]);

  function exec(sql, bindings) {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT lifecycle_status FROM desk_workspace_settings')) {
      const row = tables.get('desk_workspace_settings').find(r => r.workspace_id === bindings[0]);
      return { results: row ? [{ lifecycle_status: row.lifecycle_status }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT workspace_id, workspace_slug, lifecycle_status')) {
      const row = tables.get('desk_workspace_settings').find(r => r.workspace_slug === bindings[0]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT next_seq FROM desk_workspace_settings')) {
      const row = tables.get('desk_workspace_settings').find(r => r.workspace_id === bindings[0]);
      return { results: row ? [{ next_seq: row.next_seq }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('UPDATE desk_workspace_settings SET next_seq = ?')) {
      const row = tables.get('desk_workspace_settings').find(r => r.workspace_id === bindings[2]);
      if (row) row.next_seq = bindings[0];
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('INSERT INTO desk_workspace_settings')) {
      const list = tables.get('desk_workspace_settings');
      const idx = list.findIndex(r => r.workspace_id === bindings[0]);
      const row = { workspace_id: bindings[0], workspace_slug: bindings[1] || '', lifecycle_status: bindings[2], portal_title: 'IT Service Desk', next_seq: 1, updated_at: bindings[3] };
      if (idx >= 0) list[idx] = { ...list[idx], lifecycle_status: row.lifecycle_status, workspace_slug: row.workspace_slug || list[idx].workspace_slug };
      else list.push(row);
      return { results: [], meta: { changes: 1 } };
    }
    if (q.startsWith('INSERT INTO desk_tickets') && bindings.length === 14) {
      tables.get('desk_tickets').push({
        workspace_id: bindings[0], id: bindings[1], ticket_code: bindings[2],
        title: bindings[3], description: bindings[4], category: bindings[5], priority: bindings[6],
        status: 'open', requester_name: bindings[7], requester_email: bindings[8], requester_token: bindings[9],
        first_response_due_at: bindings[10], resolution_due_at: bindings[11],
        first_response_at: null, resolved_at: null, csat_score: null, csat_comment: null,
        it_asset_ticket_id: null, it_asset_ticket_code: null, docs_refs_json: '[]',
        created_at: bindings[12], updated_at: bindings[13],
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (q.startsWith("SELECT id FROM desk_tickets WHERE workspace_id = ? AND status = 'resolved'")) {
      const cutoff = Number(bindings[1] || 0);
      const rows = tables.get('desk_tickets').filter(r =>
        r.workspace_id === bindings[0]
        && r.status === 'resolved'
        && Number(r.resolved_at ?? r.updated_at ?? 0) <= cutoff,
      );
      return { results: rows.map(r => ({ id: r.id })), meta: { changes: 0 } };
    }
    if (q.startsWith("UPDATE desk_tickets SET status = 'closed'")) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[1] && r.id === bindings[2] && r.status === 'resolved');
      if (row) { row.status = 'closed'; row.updated_at = bindings[0]; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('SELECT * FROM desk_tickets WHERE workspace_id = ? AND upper(ticket_code) = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[0] && r.ticket_code.toUpperCase() === bindings[1]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[0] && r.id === bindings[1]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT * FROM desk_tickets WHERE workspace_id = ? ORDER BY')) {
      return { results: tables.get('desk_tickets').filter(r => r.workspace_id === bindings[0]).map(r => ({ ...r })), meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT id, status, first_response_at FROM desk_tickets')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[0] && r.id === bindings[1]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT id, status, requester_name, requester_email, requester_token FROM desk_tickets')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[0] && r.ticket_code.toUpperCase() === bindings[1]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('SELECT id, status, requester_token FROM desk_tickets')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[0] && r.ticket_code.toUpperCase() === bindings[1]);
      return { results: row ? [{ ...row }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('UPDATE desk_tickets SET it_asset_ticket_id = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[3] && r.id === bindings[4]);
      if (row) { row.it_asset_ticket_id = bindings[0]; row.it_asset_ticket_code = bindings[1]; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_tickets SET csat_score = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[4] && r.id === bindings[5]);
      if (row) { row.csat_score = bindings[0]; row.csat_comment = bindings[1]; row.status = bindings[2]; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_tickets SET status = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[6] && r.id === bindings[7]);
      if (row) { row.status = bindings[0]; row.priority = bindings[1]; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_tickets SET first_response_at = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[2] && r.id === bindings[3]);
      if (row) { row.first_response_at = bindings[0]; if (row.status === 'open') row.status = 'in_progress'; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('INSERT INTO desk_comments')) {
      tables.get('desk_comments').push({
        workspace_id: bindings[0], id: bindings[1], ticket_id: bindings[2],
        author_type: q.includes("'agent'") ? 'agent' : q.includes("'system'") ? 'system' : 'requester',
        author_name: q.includes("'system'") ? 'CyberSMA System' : bindings[3],
        author_email: q.includes("'system'") ? '' : bindings[4],
        body: q.includes("'system'") ? bindings[3] : bindings[5],
        is_internal: q.includes(', 1, ?') ? 1 : 0,
        created_at: bindings[bindings.length - 1],
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (q.startsWith('SELECT * FROM desk_comments')) {
      const onlyPub = q.includes('is_internal = 0');
      const rows = tables.get('desk_comments').filter(r => r.workspace_id === bindings[0] && r.ticket_id === bindings[1] && (!onlyPub || r.is_internal === 0));
      return { results: rows.map(r => ({ ...r })), meta: { changes: 0 } };
    }
    const selectAll = q.match(/^SELECT \* FROM (\w+) WHERE workspace_id = \?$/);
    if (selectAll) {
      return { results: (tables.get(selectAll[1]) || []).filter(r => r.workspace_id === bindings[0]).map(r => ({ ...r })), meta: { changes: 0 } };
    }
    const deleteAll = q.match(/^DELETE FROM (\w+) WHERE workspace_id = \?$/);
    if (deleteAll) {
      const list = tables.get(deleteAll[1]) || [];
      const kept = list.filter(r => r.workspace_id !== bindings[0]);
      tables.set(deleteAll[1], kept);
      return { results: [], meta: { changes: list.length - kept.length } };
    }
    const genericInsert = q.match(/^INSERT INTO (\w+) \(([^)]+)\) VALUES/);
    if (genericInsert && tables.has(genericInsert[1])) {
      const cols = genericInsert[2].split(',').map(c => c.trim());
      tables.get(genericInsert[1]).push(Object.fromEntries(cols.map((c, i) => [c, bindings[i]])));
      return { results: [], meta: { changes: 1 } };
    }
    return { results: [], meta: { changes: 0 } };
  }

  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...next) { args = next; return this; },
        async first() { return exec(sql, args).results[0] || null; },
        async all() { return exec(sql, args); },
        async run() { return exec(sql, args); },
        __exec: () => exec(sql, args),
      };
    },
    async batch(stmts) {
      return stmts.map(s => s.__exec());
    },
  };
}

function makeEnv(db) {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('desk asset') },
    DESK_SESSION_SECRET: 'test-desk-secret-0123456789abcdef',
    PORTAL_SERVICE_TOKEN: 'desk-token',
    PLATFORM_SSO_SERVICE_TOKEN: 'desk-token',
    DOCS_SERVICE_TOKEN: 'docs-token',
    IT_ASSET_SERVICE_TOKEN: 'asset-token',
    DOCS_SERVICE: {
      async fetch(req) {
        assert.equal(req.headers.get('x-portal-service-token'), 'docs-token');
        return new Response(JSON.stringify({
          ok: true,
          items: [{ id: 'd1', title: 'Hướng dẫn sửa VPN', visibility: 'public', url: 'https://docs-mkt.cybersma.org/#page=vpn' }],
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      },
    },
    IT_ASSET_SERVICE: {
      async fetch(req) {
        assert.equal(req.headers.get('x-portal-service-token'), 'asset-token');
        const url = new URL(req.url);
        if (url.pathname === '/api/integrations/portal/directory') {
          return new Response(JSON.stringify({
            ok: true,
            employees: [{ fullName: 'Nguyễn Văn A', email: 'a@company.com', department: 'MKT', laptops: [{ model: 'Dell 5440', serialNumber: 'SN123' }], desktopPcs: [], monitors: [], licenses: [] }],
          }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        if (url.pathname === '/api/integrations/portal/tickets' && req.method === 'POST') {
          return new Response(JSON.stringify({
            ok: true,
            status: 'ok',
            ticket: { id: 'it-1', ticketCode: 'TCK-2026-0099', title: 'Escalated' },
          }), { status: 201, headers: { 'content-type': 'application/json' } });
        }
        return new Response('not found', { status: 404 });
      },
    },
  };
}

test('Desk handles public submit, Docs suggestions, SLA, IT Asset sidebar, escalation, and CSAT', async () => {
  const env = makeEnv(createMemoryD1());
  await setWorkspaceLifecycle(env.DB, 'ws_mkt', 'resume', 'mkt');

  // Public Docs suggestion
  const suggest = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/docs-suggest?q=vpn'), env);
  assert.equal(suggest.status, 200);
  assert.equal((await suggest.json()).items[0].title, 'Hướng dẫn sửa VPN');

  // Public submit
  const created = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/tickets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      requesterName: 'Nguyễn Văn A',
      requesterEmail: 'a@company.com',
      title: 'Lỗi VPN không vào được',
      category: 'network',
      priority: 'high',
    }),
  }), env);
  assert.equal(created.status, 201);
  const cb = await created.json();
  assert.equal(cb.ticketCode, 'DSK-2026-0001');

  // Public track with valid vs invalid token
  const badTrack = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}?token=wrong`), env);
  assert.equal(badTrack.status, 404);
  const okTrack = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}?token=${cb.requesterToken}`), env);
  assert.equal(okTrack.status, 200);

  // Agent views ticket with IT Asset device context & escalates
  const agentToken = await signSession({
    userId: 'u_admin', email: 'admin@cybersma.org', name: 'IT Admin',
    workspaceId: 'ws_mkt', workspaceSlug: 'mkt', workspaceRole: 'owner',
    role: mapWorkspaceRole('owner'), exp: Math.floor(Date.now() / 1000) + 3600,
  }, env.DESK_SESSION_SECRET);
  const cookie = buildSessionCookie(agentToken).split(';')[0];

  const listRes = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/tickets', { headers: { cookie } }), env);
  const ticketId = (await listRes.json()).tickets[0].id;

  const detailRes = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}`, { headers: { cookie } }), env);
  const detail = await detailRes.json();
  assert.equal(detail.itAssetContext.employees[0].laptops[0].serialNumber, 'SN123');

  const escRes = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}/escalate-it-asset`, {
    method: 'POST', headers: { cookie },
  }), env);
  assert.equal(escRes.status, 201);
  assert.equal((await escRes.json()).itAssetTicketCode, 'TCK-2026-0099');

  // Resolve ticket -> CSAT auto-closes -> public & public-agent replies return 409, internal note still works
  await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}`, {
    method: 'PATCH',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'resolved' }),
  }), env);

  const csat = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}/csat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: cb.requesterToken, score: 5 }),
  }), env);
  assert.equal(csat.status, 200);
  assert.equal((await csat.json()).status, 'closed');

  const blockedPublicReply = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: cb.requesterToken, body: 'Still talking after close' }),
  }), env);
  assert.equal(blockedPublicReply.status, 409);

  const blockedAgentPublicReply = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}/comments`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'Public reply after close', isInternal: false }),
  }), env);
  assert.equal(blockedAgentPublicReply.status, 409);

  const allowedInternalNote = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}/comments`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'Internal audit note', isInternal: true }),
  }), env);
  assert.equal(allowedInternalNote.status, 201);

  // Snapshot / destroy / restore
  const snap = await exportWorkspaceSnapshot(env.DB, 'ws_mkt');
  assert.equal(snap.counts.desk_tickets, 1);
  const wiped = await destroyWorkspaceData(env.DB, 'ws_mkt');
  assert.ok(wiped.deletedRows >= 1);
  const restored = await restoreWorkspaceSnapshot(env.DB, 'ws_mkt', snap.snapshot);
  assert.equal(restored.restoredCounts.desk_tickets, 1);
});

test('autoCloseResolvedTickets closes stale resolved tickets after 3 days and ignores recent ones', async () => {
  const db = createMemoryD1();
  const now = 1_800_000_000;
  await db.prepare('INSERT INTO desk_tickets (workspace_id, id, ticket_code, title, status, resolved_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('ws_mkt', 't_old', 'DSK-2026-0010', 'Old resolved', 'resolved', now - 4 * 86400, now - 4 * 86400).run();
  await db.prepare('INSERT INTO desk_tickets (workspace_id, id, ticket_code, title, status, resolved_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('ws_mkt', 't_new', 'DSK-2026-0011', 'Recent resolved', 'resolved', now - 1 * 86400, now - 1 * 86400).run();

  const closedCount = await autoCloseResolvedTickets(db, 'ws_mkt', {}, now);
  assert.equal(closedCount, 1);

  const oldTicket = await db.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ?').bind('ws_mkt', 't_old').first();
  const newTicket = await db.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ?').bind('ws_mkt', 't_new').first();
  assert.equal(oldTicket.status, 'closed');
  assert.equal(newTicket.status, 'resolved');
});
