import test from 'node:test';
import assert from 'node:assert/strict';

import { mapWorkspaceRole } from '../src/auth.js';
import { buildSessionCookie, signSession } from '../src/crypto.js';
import { requestEmployeeOtp, verifyEmployeeOtp } from '../src/employee-auth.js';
import { autoCloseResolvedTickets, handleRequest } from '../src/index.js';
import { destroyWorkspaceData, exportWorkspaceSnapshot, restoreWorkspaceSnapshot, setWorkspaceLifecycle } from '../src/lifecycle.js';
import { clearGraphTokenCache, sendOtpEmail } from '../src/mailer.js';

function createMemoryD1() {
  const tables = new Map([
    ['desk_workspace_settings', []],
    ['desk_users', []],
    ['desk_sla_policies', []],
    ['desk_tickets', []],
    ['desk_comments', []],
    ['desk_otp_codes', []],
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
    if (q.startsWith('SELECT id, created_at FROM desk_otp_codes WHERE workspace_id = ? AND email = ? AND created_at >= ?')) {
      const rows = tables.get('desk_otp_codes')
        .filter(r => r.workspace_id === bindings[0] && r.email === bindings[1] && Number(r.created_at) >= Number(bindings[2]))
        .sort((a, b) => Number(b.created_at) - Number(a.created_at));
      return { results: rows.map(r => ({ id: r.id, created_at: r.created_at })), meta: { changes: 0 } };
    }
    if (q.startsWith('UPDATE desk_otp_codes SET consumed_at = ? WHERE workspace_id = ? AND email = ? AND consumed_at IS NULL')) {
      let changes = 0;
      for (const r of tables.get('desk_otp_codes')) {
        if (r.workspace_id === bindings[1] && r.email === bindings[2] && r.consumed_at === null) {
          r.consumed_at = bindings[0];
          changes += 1;
        }
      }
      return { results: [], meta: { changes } };
    }
    if (q.startsWith('INSERT INTO desk_otp_codes')) {
      tables.get('desk_otp_codes').push({
        workspace_id: bindings[0], id: bindings[1], email: bindings[2], code_hash: bindings[3],
        attempts: 0, expires_at: bindings[4], consumed_at: null, created_at: bindings[5],
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (q.startsWith('SELECT * FROM desk_otp_codes WHERE workspace_id = ? AND email = ? AND consumed_at IS NULL')) {
      const rows = tables.get('desk_otp_codes')
        .filter(r => r.workspace_id === bindings[0] && r.email === bindings[1] && r.consumed_at === null)
        .sort((a, b) => Number(b.created_at) - Number(a.created_at));
      return { results: rows.length ? [{ ...rows[0] }] : [], meta: { changes: 0 } };
    }
    if (q.startsWith('UPDATE desk_otp_codes SET attempts = ?, consumed_at = ? WHERE workspace_id = ? AND id = ?')) {
      const row = tables.get('desk_otp_codes').find(r => r.workspace_id === bindings[2] && r.id === bindings[3]);
      if (row) { row.attempts = bindings[0]; row.consumed_at = bindings[1]; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_otp_codes SET attempts = ? WHERE workspace_id = ? AND id = ?')) {
      const row = tables.get('desk_otp_codes').find(r => r.workspace_id === bindings[1] && r.id === bindings[2]);
      if (row) row.attempts = bindings[0];
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_otp_codes SET consumed_at = ? WHERE workspace_id = ? AND id = ?')) {
      const row = tables.get('desk_otp_codes').find(r => r.workspace_id === bindings[1] && r.id === bindings[2]);
      if (row) row.consumed_at = bindings[0];
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('INSERT INTO desk_tickets') && bindings.length === 14) {
      tables.get('desk_tickets').push({
        workspace_id: bindings[0], id: bindings[1], ticket_code: bindings[2],
        title: bindings[3], description: bindings[4], category: bindings[5], priority: bindings[6],
        status: 'open', requester_name: bindings[7], requester_email: bindings[8], requester_token: bindings[9],
        first_response_due_at: bindings[10], resolution_due_at: bindings[11],
        first_response_at: null, resolved_at: null, assignee_id: null, assignee_name: null,
        csat_score: null, csat_comment: null,
        it_asset_ticket_id: null, it_asset_ticket_code: null, docs_refs_json: '[]',
        created_at: bindings[12], updated_at: bindings[13],
      });
      return { results: [], meta: { changes: 1 } };
    }
    if (q.startsWith('SELECT * FROM desk_tickets WHERE workspace_id = ? AND lower(requester_email) = lower(?)')) {
      const email = String(bindings[1]).toLowerCase();
      return {
        results: tables.get('desk_tickets').filter(r => r.workspace_id === bindings[0] && String(r.requester_email || '').toLowerCase() === email).map(r => ({ ...r })),
        meta: { changes: 0 },
      };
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
    if (q.startsWith('SELECT * FROM desk_tickets WHERE workspace_id = ? AND status = ? ORDER BY')) {
      return {
        results: tables.get('desk_tickets').filter(r => r.workspace_id === bindings[0] && r.status === bindings[1]).map(r => ({ ...r })),
        meta: { changes: 0 },
      };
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
    if (q.startsWith('SELECT id, status, requester_email, requester_token FROM desk_tickets')) {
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
      if (row) {
        row.status = bindings[0];
        row.priority = bindings[1];
        row.assignee_id = bindings[2];
        row.assignee_name = bindings[3];
        row.resolved_at = bindings[4];
        row.updated_at = bindings[5];
      }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('UPDATE desk_tickets SET first_response_at = ?')) {
      const row = tables.get('desk_tickets').find(r => r.workspace_id === bindings[2] && r.id === bindings[3]);
      if (row) { row.first_response_at = bindings[0]; if (row.status === 'open') row.status = 'in_progress'; }
      return { results: [], meta: { changes: row ? 1 : 0 } };
    }
    if (q.startsWith('INSERT INTO desk_comments')) {
      const isSystemLiteral = q.includes("'CyberSMA System'");
      const isInternalDynamic = q.includes("VALUES (?, ?, ?, 'system', ?, '', ?, ?, ?)");
      tables.get('desk_comments').push({
        workspace_id: bindings[0], id: bindings[1], ticket_id: bindings[2],
        author_type: q.includes("'agent'") ? 'agent' : q.includes("'system'") ? 'system' : 'requester',
        author_name: isSystemLiteral ? 'CyberSMA System' : bindings[3],
        author_email: (isSystemLiteral || isInternalDynamic) ? '' : bindings[4],
        body: isSystemLiteral ? bindings[3] : (isInternalDynamic ? bindings[4] : bindings[5]),
        is_internal: isInternalDynamic ? Number(bindings[5]) : (q.includes(', 1, ?') ? 1 : 0),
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
    __tables: tables,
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

function makeEnv(db, extra = {}) {
  return {
    DB: db,
    ASSETS: { fetch: async () => new Response('desk asset') },
    DESK_SESSION_SECRET: 'test-desk-secret-0123456789abcdef',
    PORTAL_SERVICE_TOKEN: 'desk-token',
    PLATFORM_SSO_SERVICE_TOKEN: 'desk-token',
    DOCS_SERVICE_TOKEN: 'docs-token',
    IT_ASSET_SERVICE_TOKEN: 'asset-token',
    M365_TENANT_ID: 'tenant-123',
    M365_CLIENT_ID: 'client-456',
    M365_CLIENT_SECRET: 'secret-789',
    M365_SENDER_EMAIL: 'no-reply@cybersma.org',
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
          const q = (url.searchParams.get('q') || '').toLowerCase();
          const all = [
            {
              id: 'u1', employeeId: 'EMP01', username: 'anv', fullName: 'Nguyễn Văn A',
              email: 'a@company.com', department: 'MKT', jobTitle: 'Marketer', status: 'ACTIVE',
              laptops: [{ model: 'Dell 5440', serialNumber: 'SN123' }], desktopPcs: [], monitors: [], licenses: [],
            },
            {
              id: 'u2', employeeId: 'EMP02', username: 'old', fullName: 'Nhân viên nghỉ',
              email: 'inactive@company.com', department: 'HR', jobTitle: 'Staff', status: 'INACTIVE',
              laptops: [], desktopPcs: [], monitors: [], licenses: [],
            },
          ];
          return new Response(JSON.stringify({
            ok: true,
            employees: all.filter(emp => !q || emp.email.includes(q)),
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
    ...extra,
  };
}

test('Desk requires employee OTP, enforces IT Asset ACTIVE status, isolates sessions, and supports my-tickets + Agent flow', async () => {
  clearGraphTokenCache();
  const db = createMemoryD1();
  const env = makeEnv(db);
  await setWorkspaceLifecycle(env.DB, 'ws_mkt', 'resume', 'mkt');
  const ws = { workspaceId: 'ws_mkt', workspaceSlug: 'mkt', lifecycle: 'active', portalTitle: 'IT Service Desk' };

  // Public Docs suggestion still works
  const suggest = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/docs-suggest?q=vpn'), env);
  assert.equal(suggest.status, 200);
  assert.equal((await suggest.json()).items[0].title, 'Hướng dẫn sửa VPN');

  // Unauthenticated submit is blocked (internal-only portal)
  const unauthSubmit = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/tickets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Should fail without OTP' }),
  }), env);
  assert.equal(unauthSubmit.status, 401);

  // Unknown email & INACTIVE employee blocked from requesting OTP
  const unknownOtp = await requestEmployeeOtp(env, ws, 'outsider@gmail.com');
  assert.equal(unknownOtp.status, 403);
  const inactiveOtp = await requestEmployeeOtp(env, ws, 'inactive@company.com');
  assert.equal(inactiveOtp.status, 403);

  // ACTIVE employee requests OTP via Microsoft Graph API
  let capturedOtp = '';
  let graphCalls = [];
  const mockGraphFetch = async (url, init) => {
    graphCalls.push(String(url));
    if (String(url).includes('login.microsoftonline.com')) {
      return new Response(JSON.stringify({ access_token: 'fake-ms-token', expires_in: 3600 }), { status: 200 });
    }
    const payload = JSON.parse(init.body);
    const match = String(payload.message.subject).match(/\b(\d{6})\b/);
    capturedOtp = match ? match[1] : '';
    assert.equal(payload.message.toRecipients[0].emailAddress.address, 'a@company.com');
    assert.equal(payload.saveToSentItems, true);
    return new Response(null, { status: 202 });
  };

  const otpReq = await requestEmployeeOtp(env, ws, 'a@company.com', { fetchImpl: mockGraphFetch, nowSec: 1_800_000_000 });
  assert.equal(otpReq.ok, true);
  assert.equal(otpReq.provider, 'm365_graph');
  assert.match(capturedOtp, /^\d{6}$/);
  assert.equal(graphCalls.length, 2);

  // Immediate resend hits 60s cooldown
  const cooldown = await requestEmployeeOtp(env, ws, 'a@company.com', { fetchImpl: mockGraphFetch, nowSec: 1_800_000_010 });
  assert.equal(cooldown.status, 429);

  // Wrong OTP rejected, valid OTP returns employee session cookie
  const badVerify = await verifyEmployeeOtp(env, ws, 'a@company.com', '000000' === capturedOtp ? '111111' : '000000', { nowSec: 1_800_000_020 });
  assert.equal(badVerify.status, 401);

  const okVerify = await verifyEmployeeOtp(env, ws, 'a@company.com', capturedOtp, { nowSec: 1_800_000_030 });
  assert.equal(okVerify.ok, true);
  assert.equal(okVerify.employee.employeeId, 'EMP01');
  const empCookie = okVerify.setCookie.split(';')[0];

  // Employee session CANNOT access Agent endpoints
  const empTryAgent = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/tickets', {
    headers: { cookie: empCookie },
  }), env);
  assert.equal(empTryAgent.status, 401);

  // Employee submits ticket (spoofed requesterEmail in body is ignored!)
  const created = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/tickets', {
    method: 'POST',
    headers: { cookie: empCookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      requesterName: 'Spoofed Name',
      requesterEmail: 'spoof@evil.com',
      title: 'Lỗi VPN không vào được',
      category: 'network',
      priority: 'high',
    }),
  }), env);
  assert.equal(created.status, 201);
  const cb = await created.json();
  assert.equal(cb.ticketCode, 'DSK-2026-0001');

  // Employee reads own tickets & detail WITHOUT tracking token
  const myTicketsRes = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/my-tickets', {
    headers: { cookie: empCookie },
  }), env);
  assert.equal(myTicketsRes.status, 200);
  const myList = (await myTicketsRes.json()).tickets;
  assert.equal(myList.length, 1);
  assert.equal(myList[0].requesterEmail, 'a@company.com');
  assert.equal(myList[0].requesterName, 'Nguyễn Văn A');

  const empDetailRes = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}`, {
    headers: { cookie: empCookie },
  }), env);
  assert.equal(empDetailRes.status, 200);

  // Legacy bad token without employee cookie still rejected
  const badTrack = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}?token=wrong`), env);
  assert.equal(badTrack.status, 404);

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

  // Resolve -> Employee rates CSAT with session (no token!) -> auto-closes -> replies blocked
  await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/tickets/${ticketId}`, {
    method: 'PATCH',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'resolved' }),
  }), env);

  const csat = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}/csat`, {
    method: 'POST',
    headers: { cookie: empCookie, 'content-type': 'application/json' },
    body: JSON.stringify({ score: 5 }),
  }), env);
  assert.equal(csat.status, 200);
  assert.equal((await csat.json()).status, 'closed');

  const blockedPublicReply = await handleRequest(new Request(`https://desk-mkt.cybersma.org/api/public/tickets/${cb.ticketCode}/comments`, {
    method: 'POST',
    headers: { cookie: empCookie, 'content-type': 'application/json' },
    body: JSON.stringify({ body: 'Still talking after close' }),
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

  // Snapshot skips ephemeral OTP table, destroy wipes both durable + OTP rows
  const snap = await exportWorkspaceSnapshot(env.DB, 'ws_mkt');
  assert.equal(snap.counts.desk_tickets, 1);
  assert.equal(snap.snapshot.tables.desk_otp_codes, undefined);
  assert.equal(db.__tables.get('desk_otp_codes').length, 1);
  const wiped = await destroyWorkspaceData(env.DB, 'ws_mkt');
  assert.ok(wiped.deletedRows >= 2);
  assert.equal(db.__tables.get('desk_otp_codes').length, 0);
  const restored = await restoreWorkspaceSnapshot(env.DB, 'ws_mkt', snap.snapshot);
  assert.equal(restored.restoredCounts.desk_tickets, 1);
});

test('sendOtpEmail falls back to Resend when Microsoft Graph fails', async () => {
  clearGraphTokenCache();
  const calls = [];
  const env = {
    M365_TENANT_ID: 'tenant-123',
    M365_CLIENT_ID: 'client-456',
    M365_CLIENT_SECRET: 'secret-789',
    M365_SENDER_EMAIL: 'no-reply@cybersma.org',
    RESEND_API_KEY: 're_test_key',
    MAIL_FROM: 'CyberSMA Desk <no-reply@cybersma.org>',
  };
  const result = await sendOtpEmail(env, {
    to: 'a@company.com',
    code: '654321',
    fullName: 'Nguyễn Văn A',
    portalTitle: 'IT Service Desk',
    workspaceSlug: 'mkt',
  }, {
    fetchImpl: async url => {
      calls.push(String(url));
      if (String(url).includes('login.microsoftonline.com')) {
        return new Response(JSON.stringify({ error: 'temporary_failure' }), { status: 500 });
      }
      if (String(url).includes('api.resend.com')) {
        return new Response(JSON.stringify({ id: 'resend-id-1' }), { status: 200 });
      }
      return new Response('unexpected', { status: 500 });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'resend');
  assert.equal(calls.length, 2);
});

test('sendOtpEmail prefers PLATFORM_SERVICE shared mail when available', async () => {
  const env = {
    PLATFORM_SSO_SERVICE_TOKEN: 'desk-token',
    PLATFORM_SERVICE: {
      async fetch(req) {
        assert.equal(new URL(req.url).pathname, '/api/internal/mail/send');
        assert.equal(req.headers.get('x-portal-service-token'), 'desk-token');
        const body = JSON.parse(await req.text());
        assert.equal(body.product, 'desk');
        assert.equal(body.to, 'a@company.com');
        return new Response(JSON.stringify({ ok: true, provider: 'm365_graph', product: 'desk' }), { status: 200 });
      },
    },
  };
  const result = await sendOtpEmail(env, {
    to: 'a@company.com',
    code: '112233',
    fullName: 'Nguyễn Văn A',
    portalTitle: 'IT Service Desk',
    workspaceSlug: 'mkt',
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'platform:m365_graph');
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

test('POST /api/integrations/portal/actions supports CRUD without recursion, and public ticket emits desk.ticket.created', async () => {
  const db = createMemoryD1();
  const emitted = [];
  const waitPromises = [];
  const ctx = { waitUntil: p => waitPromises.push(p) };
  const env = makeEnv(db, {
    PLATFORM_SERVICE: {
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/api/internal/autos/events') {
          emitted.push(JSON.parse(await req.text()));
          return new Response(JSON.stringify({ ok: true, triggered: 1 }), { status: 200 });
        }
        return new Response('ok', { status: 200 });
      },
    },
  });
  await setWorkspaceLifecycle(db, 'ws_mkt', 'resume', 'mkt');
  const authHeaders = { 'content-type': 'application/json', 'x-portal-service-token': 'desk-token' };

  // Unauthorized rejected
  const unauth = await handleRequest(new Request('https://cybersma-desk.internal/api/integrations/portal/actions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ workspaceId: 'ws_mkt', action: 'list_tickets' }),
  }), env, ctx);
  assert.equal(unauth.status, 401);

  // create_ticket via portal actions (MUST NOT emit autos event to prevent loops)
  const createRes = await handleRequest(new Request('https://cybersma-desk.internal/api/integrations/portal/actions', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ workspaceId: 'ws_mkt', action: 'create_ticket', title: 'Monitor sập', priority: 'urgent', category: 'network' }),
  }), env, ctx);
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json();
  assert.equal(createdBody.ok, true);
  assert.equal(createdBody.ticket.ticketCode, 'DSK-2026-0001');
  assert.equal(emitted.length, 0);

  // add_comment
  const cmtRes = await handleRequest(new Request('https://cybersma-desk.internal/api/integrations/portal/actions', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ workspaceId: 'ws_mkt', action: 'add_comment', ticketCode: 'DSK-2026-0001', body: 'Đã kiểm tra thiết bị.', authorName: 'CyberSMA Autos' }),
  }), env, ctx);
  assert.equal(cmtRes.status, 200);
  assert.equal((await cmtRes.json()).isInternal, true);

  // update_ticket
  const updRes = await handleRequest(new Request('https://cybersma-desk.internal/api/integrations/portal/actions', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ workspaceId: 'ws_mkt', action: 'update_ticket', ticketCode: 'DSK-2026-0001', status: 'in_progress', assigneeName: 'IT Bot' }),
  }), env, ctx);
  assert.equal(updRes.status, 200);
  const updBody = await updRes.json();
  assert.equal(updBody.ticket.status, 'in_progress');
  assert.equal(updBody.ticket.assigneeName, 'IT Bot');

  // list_tickets
  const listRes = await handleRequest(new Request('https://cybersma-desk.internal/api/integrations/portal/actions', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ workspaceId: 'ws_mkt', action: 'list_tickets', status: 'in_progress' }),
  }), env, ctx);
  assert.equal(listRes.status, 200);
  assert.equal((await listRes.json()).count, 1);

  // Public ticket creation emits desk.ticket.created
  const ws = { workspaceId: 'ws_mkt', workspaceSlug: 'mkt', lifecycle: 'active', portalTitle: 'IT Service Desk' };
  let capturedOtp = '';
  const mockGraph = async (url, init) => {
    if (String(url).includes('login.microsoftonline.com')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
    capturedOtp = String(JSON.parse(init.body).message.subject).match(/\b(\d{6})\b/)[1];
    return new Response(null, { status: 202 });
  };
  await requestEmployeeOtp(env, ws, 'a@company.com', { fetchImpl: mockGraph, nowSec: 1_800_000_000 });
  const verified = await verifyEmployeeOtp(env, ws, 'a@company.com', capturedOtp, { nowSec: 1_800_000_010 });
  const empCookie = verified.setCookie.split(';')[0];

  const pubRes = await handleRequest(new Request('https://desk-mkt.cybersma.org/api/public/tickets', {
    method: 'POST',
    headers: { cookie: empCookie, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Không vào được WiFi', category: 'network', priority: 'high' }),
  }), env, ctx);
  assert.equal(pubRes.status, 201);
  await Promise.all(waitPromises);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].workspaceId, 'ws_mkt');
  assert.equal(emitted[0].eventType, 'desk.ticket.created');
  assert.equal(emitted[0].payload.title, 'Không vào được WiFi');
});

test('desk-demo serves interactive demo HTML without touching D1', async () => {
  const fetchedPaths = [];
  const env = {
    DB: {
      prepare() {
        throw new Error('desk-demo must not query D1');
      },
    },
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname;
        fetchedPaths.push(p);
        return new Response(`<html>${p}</html>`, { status: 200, headers: { 'content-type': 'text/html' } });
      },
    },
  };

  const demoRoot = await handleRequest(new Request('https://desk-demo.cybersma.org/'), env, {});
  assert.equal(demoRoot.status, 200);
  assert.equal(demoRoot.headers.get('cache-control'), 'no-store');
  assert.equal(fetchedPaths[0], '/demo.html');

  const demoInfo = await handleRequest(new Request('https://desk-demo.cybersma.org/api/public/info'), env, {});
  assert.equal(demoInfo.status, 200);
  assert.equal((await demoInfo.json()).authMode, 'demo');

  const demoApi = await handleRequest(new Request('https://desk-demo.cybersma.org/api/tickets'), env, {});
  assert.equal(demoApi.status, 403);
  assert.equal((await demoApi.json()).demo, true);

  const tenantRoot = await handleRequest(new Request('https://desk-mkt.cybersma.org/'), env, {});
  assert.equal(tenantRoot.status, 200);
  assert.equal(fetchedPaths[1], '/');
});
