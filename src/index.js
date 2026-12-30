import {
  canManageTickets,
  createSsoSessionResponse,
  extractTenantDeskSlug,
  getSession,
  isPortalServiceAuthorized,
  publicAuthMe,
  requestOrigin,
  upsertSsoUser,
  verifyPlatformSsoToken,
} from './auth.js';
import { clearSessionCookie, randomToken, safeEqual } from './crypto.js';
import {
  clearEmployeeSessionResponse,
  getEmployeeSession,
  publicEmployeeProfile,
  requestEmployeeOtp,
  verifyEmployeeOtp,
} from './employee-auth.js';
import { escalateTicketToItAsset, lookupItAssetDirectory, searchDocsSuggestions } from './integrations.js';
import {
  destroyWorkspaceData,
  exportWorkspaceSnapshot,
  getWorkspaceLifecycle,
  restoreWorkspaceSnapshot,
  setWorkspaceLifecycle,
} from './lifecycle.js';
import { isMailerConfiguredAsync } from './mailer.js';
import { sharedDeskUsage } from './usage.js';

const DEFAULT_SLA_MINS = {
  urgent: { firstResponse: 30, resolution: 240 },
  high: { firstResponse: 120, resolution: 480 },
  medium: { firstResponse: 240, resolution: 1440 },
  low: { firstResponse: 480, resolution: 2880 },
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function healthResponse() {
  return json({
    status: 'ok',
    product: 'desk',
    contractVersion: '1',
    deploymentStatus: 'active',
    db: 'cybersma-saas-shared',
    prefix: 'desk',
    timestamp: new Date().toISOString(),
  });
}

async function readJson(request) {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function mapDeskTicket(row, { includeSecret = false } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const done = ['resolved', 'closed'].includes(row.status);
  const firstResponseBreached = !row.first_response_at && Number(row.first_response_due_at || 0) < nowSec;
  const resolutionBreached = !done && Number(row.resolution_due_at || 0) < nowSec;
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    title: row.title,
    description: row.description || '',
    category: row.category || 'support',
    priority: row.priority || 'medium',
    status: row.status || 'open',
    requesterName: row.requester_name,
    requesterEmail: row.requester_email,
    ...(includeSecret ? { requesterToken: row.requester_token } : {}),
    assigneeId: row.assignee_id || null,
    assigneeName: row.assignee_name || null,
    firstResponseAt: row.first_response_at ? Number(row.first_response_at) : null,
    firstResponseDueAt: Number(row.first_response_due_at || 0),
    resolutionDueAt: Number(row.resolution_due_at || 0),
    resolvedAt: row.resolved_at ? Number(row.resolved_at) : null,
    firstResponseBreached,
    resolutionBreached,
    csatScore: row.csat_score ? Number(row.csat_score) : null,
    csatComment: row.csat_comment || null,
    itAssetTicketId: row.it_asset_ticket_id || null,
    itAssetTicketCode: row.it_asset_ticket_code || null,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function mapComment(row) {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    authorType: row.author_type,
    authorName: row.author_name,
    authorEmail: row.author_email || '',
    body: row.body,
    isInternal: Number(row.is_internal || 0) === 1,
    createdAt: Number(row.created_at || 0),
  };
}

function trackUsage(ctx, env, workspaceId, startMs, readRows = 1, writeRows = 0) {
  sharedDeskUsage.record(workspaceId, {
    requests: 1,
    cpuMs: Math.max(1, Date.now() - startMs),
    d1ReadRows: readRows,
    d1WriteRows: writeRows,
  });
  const promise = sharedDeskUsage.maybeFlush(env);
  if (ctx?.waitUntil) ctx.waitUntil(promise);
  else promise.catch(() => {});
}

async function resolvePublicWorkspace(request, env) {
  const slug = extractTenantDeskSlug(request);
  if (!slug) return null;
  const row = await env.DB.prepare(
    'SELECT workspace_id, workspace_slug, lifecycle_status, portal_title, next_seq FROM desk_workspace_settings WHERE lower(workspace_slug) = lower(?) LIMIT 1',
  ).bind(slug).first();
  if (!row) return null;
  return {
    workspaceId: row.workspace_id,
    workspaceSlug: row.workspace_slug,
    lifecycle: row.lifecycle_status || 'active',
    portalTitle: row.portal_title || 'IT Service Desk',
    nextSeq: Number(row.next_seq || 1),
  };
}

async function requireSession(request, env, { write = false } = {}) {
  const session = await getSession(request, env);
  if (!session) return { error: json({ error: 'Chưa đăng nhập CyberSMA SSO.' }, 401) };
  const lifecycle = await getWorkspaceLifecycle(env.DB, session.workspaceId);
  if (lifecycle !== 'active') return { error: json({ error: `Desk của workspace đang ${lifecycle}.` }, 503) };
  if (write) {
    if (!canManageTickets(session)) return { error: json({ error: 'Tài khoản Viewer chỉ có quyền xem.' }, 403) };
    const allowed = await sharedDeskUsage.ensureAllowed(env, session.workspaceId);
    if (!allowed) {
      return {
        error: json({
          error: 'Workspace đã chạm 100% hạn mức tài nguyên. Bật x2 hạn mức trong CyberSMA Portal để tiếp tục.',
          errorCode: 'WORKSPACE_QUOTA_EXCEEDED',
        }, 429),
      };
    }
  }
  return { session };
}

async function resolveSlaMinutes(db, workspaceId, priority) {
  const fallback = DEFAULT_SLA_MINS[priority] || DEFAULT_SLA_MINS.medium;
  const row = await db.prepare(
    'SELECT first_response_mins, resolution_mins FROM desk_sla_policies WHERE workspace_id = ? AND priority = ? LIMIT 1',
  ).bind(workspaceId, priority).first();
  if (!row) return fallback;
  return {
    firstResponse: Number(row.first_response_mins || fallback.firstResponse),
    resolution: Number(row.resolution_mins || fallback.resolution),
  };
}

async function nextTicketCode(db, workspaceId, nowSec) {
  const settings = await db.prepare(
    'SELECT next_seq FROM desk_workspace_settings WHERE workspace_id = ? LIMIT 1',
  ).bind(workspaceId).first();
  const seq = Math.max(1, Number(settings?.next_seq || 1));
  await db.prepare(
    'UPDATE desk_workspace_settings SET next_seq = ?, updated_at = ? WHERE workspace_id = ?',
  ).bind(seq + 1, nowSec, workspaceId).run();
  const year = new Date(nowSec * 1000).getUTCFullYear();
  return `DSK-${year}-${String(seq).padStart(4, '0')}`;
}

function mapCategoryToItAsset(category) {
  const map = { hardware: 'DEVICE', software: 'SOFTWARE', network: 'NETWORK', access: 'USER' };
  return map[category] || 'OTHER';
}

const DEFAULT_AUTO_CLOSE_DAYS = 3;

function emitAutosEvent(ctx, env, workspaceId, eventType, payload = {}) {
  const token = env.PORTAL_SERVICE_TOKEN || env.PLATFORM_SSO_SERVICE_TOKEN || '';
  if (!token || !env.PLATFORM_SERVICE?.fetch || !workspaceId || !eventType) return;
  const target = env.PLATFORM_AUTOS_EVENTS_URL || 'https://cybersma.org/api/internal/autos/events';
  const promise = env.PLATFORM_SERVICE.fetch(new Request(target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-service-token': token,
    },
    body: JSON.stringify({ workspaceId, eventType, payload }),
  })).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(promise);
}

export async function autoCloseResolvedTickets(db, workspaceId, env = {}, nowSec = Math.floor(Date.now() / 1000)) {
  const days = Math.max(1, Number(env.AUTO_CLOSE_RESOLVED_DAYS || DEFAULT_AUTO_CLOSE_DAYS));
  const cutoff = nowSec - days * 86400;
  const res = await db.prepare(
    "SELECT id FROM desk_tickets WHERE workspace_id = ? AND status = 'resolved' AND COALESCE(resolved_at, updated_at) <= ? LIMIT 20",
  ).bind(workspaceId, cutoff).all();
  const stale = res?.results || [];
  if (!stale.length) return 0;

  const statements = [];
  for (const row of stale) {
    statements.push(
      db.prepare("UPDATE desk_tickets SET status = 'closed', updated_at = ? WHERE workspace_id = ? AND id = ? AND status = 'resolved'")
        .bind(nowSec, workspaceId, row.id),
      db.prepare(`INSERT INTO desk_comments
        (workspace_id, id, ticket_id, author_type, author_name, author_email, body, is_internal, created_at)
        VALUES (?, ?, ?, 'system', 'CyberSMA System', '', ?, 1, ?)`)
        .bind(workspaceId, crypto.randomUUID(), row.id, `Tự động đóng sau ${days} ngày không có phản hồi mới.`, nowSec),
    );
  }
  await db.batch(statements);
  return stale.length;
}

export async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const startMs = Date.now();

  if (path === '/api/health') return healthResponse();

  // Interactive standalone demo on desk-demo.<domain> (zero D1 reads/writes, zero emails)
  const isDemoHost = extractTenantDeskSlug(request) === 'demo';
  if (isDemoHost && request.method === 'GET' && (path === '/' || path === '/demo' || path === '/demo.html')) {
    const assetUrl = new URL('/demo.html', request.url);
    let res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET', headers: request.headers }));
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (loc) {
        const nextUrl = new URL(loc, request.url);
        res = await env.ASSETS.fetch(new Request(nextUrl.toString(), { method: 'GET', headers: request.headers }));
      }
    }
    const headers = new Headers(res.headers);
    headers.set('cache-control', 'no-store');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
  if (isDemoHost && path === '/api/public/info' && request.method === 'GET') {
    return json({ portalTitle: 'IT Service Desk (Demo)', workspaceSlug: 'demo', authMode: 'demo', mailConfigured: false });
  }
  if (isDemoHost && path.startsWith('/api/')) {
    return json({ error: 'Bản demo chạy dữ liệu giả lập trên trình duyệt.', demo: true }, 403);
  }

  // --- Portal integration endpoints (Service Token) ---
  if (path.startsWith('/api/integrations/portal/')) {
    if (!isPortalServiceAuthorized(request, env)) {
      return json({ error: 'Portal service chưa được xác thực' }, 401);
    }
    if (path === '/api/integrations/portal/health' && request.method === 'GET') return healthResponse();
    const body = await readJson(request);
    const workspaceId = String(body.workspaceId || '').trim();
    try {
      if (path === '/api/integrations/portal/lifecycle' && request.method === 'POST') {
        return json(await setWorkspaceLifecycle(env.DB, workspaceId, String(body.action || 'resume'), String(body.workspaceSlug || '')));
      }
      if (path === '/api/integrations/portal/snapshot' && request.method === 'POST') {
        return json(await exportWorkspaceSnapshot(env.DB, workspaceId));
      }
      if (path === '/api/integrations/portal/destroy' && request.method === 'POST') {
        return json(await destroyWorkspaceData(env.DB, workspaceId));
      }
      if (path === '/api/integrations/portal/restore' && request.method === 'POST') {
        return json(await restoreWorkspaceSnapshot(env.DB, workspaceId, body.snapshot));
      }
      if (path === '/api/integrations/portal/actions' && request.method === 'POST') {
        if (!workspaceId || workspaceId.toLowerCase() === 'legacy') {
          return json({ error: 'workspaceId không hợp lệ.' }, 400);
        }
        const action = String(body.action || '').trim().toLowerCase();
        const nowSec = Math.floor(Date.now() / 1000);
        if (action === 'create_ticket') {
          const title = String(body.title || '').trim().slice(0, 200);
          if (!title) return json({ error: 'Thiếu tiêu đề ticket.' }, 400);
          const description = String(body.description || '').trim().slice(0, 4000);
          const priority = ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : 'medium';
          const category = ['hardware', 'software', 'access', 'network', 'support', 'other'].includes(body.category) ? body.category : 'support';
          const requesterName = String(body.requesterName || 'CyberSMA Autos').trim().slice(0, 120);
          const requesterEmail = String(body.requesterEmail || 'autos@cybersma.org').trim().toLowerCase().slice(0, 160);
          const sla = await resolveSlaMinutes(env.DB, workspaceId, priority);
          const ticketCode = await nextTicketCode(env.DB, workspaceId, nowSec);
          const id = crypto.randomUUID();
          const requesterToken = randomToken(18);
          await env.DB.prepare(`INSERT INTO desk_tickets
            (workspace_id, id, ticket_code, title, description, category, priority, status, requester_name, requester_email, requester_token,
             first_response_due_at, resolution_due_at, docs_refs_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, '[]', ?, ?)`)
            .bind(
              workspaceId, id, ticketCode, title, description, category, priority,
              requesterName, requesterEmail, requesterToken,
              nowSec + sla.firstResponse * 60,
              nowSec + sla.resolution * 60,
              nowSec, nowSec,
            ).run();
          const row = await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1').bind(workspaceId, id).first();
          return json({ ok: true, ticket: row ? mapDeskTicket(row) : { id, ticketCode, title, priority, status: 'open' } }, 201);
        }
        if (action === 'list_tickets') {
          const statusFilter = String(body.status || '').trim().toLowerCase();
          const breachedOnly = Boolean(body.breachedOnly);
          const limit = Math.min(50, Math.max(1, Number(body.limit || 20)));
          const res = statusFilter && ['open', 'in_progress', 'waiting', 'resolved', 'closed'].includes(statusFilter)
            ? await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').bind(workspaceId, statusFilter, limit).all()
            : await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?').bind(workspaceId, limit).all();
          let tickets = (res?.results || []).map(row => mapDeskTicket(row));
          if (breachedOnly) tickets = tickets.filter(t => t.firstResponseBreached || t.resolutionBreached);
          return json({ ok: true, count: tickets.length, tickets });
        }
        if (action === 'add_comment' || action === 'update_ticket') {
          const refId = String(body.ticketId || '').trim();
          const refCode = String(body.ticketCode || '').trim().toUpperCase();
          const row = refId
            ? await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1').bind(workspaceId, refId).first()
            : (refCode
              ? await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND upper(ticket_code) = ? LIMIT 1').bind(workspaceId, refCode).first()
              : null);
          if (!row) return json({ error: 'Không tìm thấy ticket Desk.' }, 404);
          if (action === 'add_comment') {
            const message = String(body.body || body.message || '').trim().slice(0, 4000);
            if (!message) return json({ error: 'Nội dung ghi chú trống.' }, 400);
            const authorName = String(body.authorName || 'CyberSMA Autos').trim().slice(0, 120);
            const isInternal = body.isInternal === false ? 0 : 1;
            const commentId = crypto.randomUUID();
            await env.DB.batch([
              env.DB.prepare(`INSERT INTO desk_comments
                (workspace_id, id, ticket_id, author_type, author_name, author_email, body, is_internal, created_at)
                VALUES (?, ?, ?, 'system', ?, '', ?, ?, ?)`)
                .bind(workspaceId, commentId, row.id, authorName, message, isInternal, nowSec),
              env.DB.prepare('UPDATE desk_tickets SET updated_at = ? WHERE workspace_id = ? AND id = ?')
                .bind(nowSec, workspaceId, row.id),
            ]);
            return json({ ok: true, commentId, ticketId: row.id, ticketCode: row.ticket_code, isInternal: isInternal === 1 });
          }
          const status = ['open', 'in_progress', 'waiting', 'resolved', 'closed'].includes(body.status) ? body.status : row.status;
          const priority = ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : row.priority;
          const assigneeName = body.assigneeName !== undefined ? String(body.assigneeName || '').trim().slice(0, 120) : row.assignee_name;
          const resolvedAt = ['resolved', 'closed'].includes(status) ? (row.resolved_at || nowSec) : null;
          await env.DB.prepare(
            'UPDATE desk_tickets SET status = ?, priority = ?, assignee_id = ?, assignee_name = ?, resolved_at = ?, updated_at = ? WHERE workspace_id = ? AND id = ?',
          ).bind(status, priority, row.assignee_id || null, assigneeName, resolvedAt, nowSec, workspaceId, row.id).run();
          const updated = await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1').bind(workspaceId, row.id).first();
          return json({ ok: true, ticket: updated ? mapDeskTicket(updated) : { ...mapDeskTicket(row), status, priority, assigneeName } });
        }
        return json({ error: `Action Desk không hợp lệ: "${action}".` }, 400);
      }
    } catch (err) {
      return json({ error: err?.message || 'Portal operation failed' }, err?.status || 400);
    }
    return json({ error: 'Not found' }, 404);
  }

  // --- CyberSMA SSO ---
  if (path === '/__desk_access' && request.method === 'GET') {
    const access = url.searchParams.get('access') || '';
    if (access) {
      return Response.redirect(`${requestOrigin(request)}/__desk_sso_callback?access=${encodeURIComponent(access)}`, 302);
    }
    const startUrl = env.PLATFORM_SSO_START_URL;
    if (!startUrl) return new Response('SSO Platform chưa được cấu hình', { status: 503 });
    const target = new URL(startUrl);
    target.searchParams.set('product', 'desk');
    target.searchParams.set('return_to', `${requestOrigin(request)}/__desk_sso_callback`);
    return Response.redirect(target.toString(), 302);
  }
  if (path === '/__desk_sso_callback' && request.method === 'GET') {
    const access = url.searchParams.get('access') || '';
    if (!access) return Response.redirect(`${requestOrigin(request)}/__desk_access`, 302);
    try {
      const identity = await verifyPlatformSsoToken(access, env);
      const userId = await upsertSsoUser(env.DB, identity);
      return await createSsoSessionResponse(identity, userId, env, '/');
    } catch (err) {
      return new Response(err?.message || 'SSO không thành công', { status: 401 });
    }
  }
  if (path === '/api/auth/me' && request.method === 'GET') {
    const session = await getSession(request, env);
    return json(publicAuthMe(session));
  }
  if (path === '/api/auth/logout' && request.method === 'POST') {
    return new Response(JSON.stringify({ authenticated: false }), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'set-cookie': clearSessionCookie(),
      },
    });
  }

  // --- Public Self-Service Portal (Employee OTP + IT Asset Verification) ---
  if (path === '/api/public/info' && request.method === 'GET') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws) return json({ error: 'Desk của workspace chưa được kích hoạt.' }, 404);
    if (ws.lifecycle !== 'active') return json({ error: `Desk đang ở trạng thái ${ws.lifecycle}.` }, 503);
    return json({
      portalTitle: ws.portalTitle,
      workspaceSlug: ws.workspaceSlug,
      authMode: 'employee_otp',
      mailConfigured: await isMailerConfiguredAsync(env),
    });
  }
  if (path === '/api/public/auth/me' && request.method === 'GET') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws) return json({ authenticated: false, employee: null });
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    return json(publicEmployeeProfile(empSession));
  }
  if (path === '/api/public/auth/otp/request' && request.method === 'POST') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws) return json({ error: 'Desk của workspace chưa được kích hoạt.' }, 404);
    if (ws.lifecycle !== 'active') return json({ error: `Desk đang ở trạng thái ${ws.lifecycle}.` }, 503);
    const body = await readJson(request);
    const result = await requestEmployeeOtp(env, ws, body.email);
    const { status, ...payload } = result;
    if (result.ok) trackUsage(ctx, env, ws.workspaceId, startMs, 2, 2);
    return json(payload, status);
  }
  if (path === '/api/public/auth/otp/verify' && request.method === 'POST') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws) return json({ error: 'Desk của workspace chưa được kích hoạt.' }, 404);
    if (ws.lifecycle !== 'active') return json({ error: `Desk đang ở trạng thái ${ws.lifecycle}.` }, 503);
    const body = await readJson(request);
    const result = await verifyEmployeeOtp(env, ws, body.email, body.code);
    if (!result.ok) {
      const { status, ...payload } = result;
      return json(payload, status);
    }
    trackUsage(ctx, env, ws.workspaceId, startMs, 2, 1);
    return json({ ok: true, employee: result.employee }, 200, { 'set-cookie': result.setCookie });
  }
  if (path === '/api/public/auth/logout' && request.method === 'POST') {
    return clearEmployeeSessionResponse();
  }
  if (path === '/api/public/my-tickets' && request.method === 'GET') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws || ws.lifecycle !== 'active') return json({ error: 'Không tìm thấy Desk.' }, 404);
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    if (!empSession) return json({ error: 'Vui lòng đăng nhập bằng OTP email công ty.' }, 401);
    await autoCloseResolvedTickets(env.DB, ws.workspaceId, env);
    const res = await env.DB.prepare(
      'SELECT * FROM desk_tickets WHERE workspace_id = ? AND lower(requester_email) = lower(?) ORDER BY created_at DESC LIMIT 100',
    ).bind(ws.workspaceId, empSession.email).all();
    trackUsage(ctx, env, ws.workspaceId, startMs, 5, 0);
    return json({ tickets: (res?.results || []).map(row => mapDeskTicket(row)) });
  }
  if (path === '/api/public/docs-suggest' && request.method === 'GET') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws || ws.lifecycle !== 'active') return json({ items: [] });
    const q = url.searchParams.get('q') || '';
    if (q.trim().length < 2) return json({ items: [] });
    const result = await searchDocsSuggestions(env, ws.workspaceId, q, { includeInternal: false, limit: 4 });
    return json(result);
  }
  if (path === '/api/public/tickets' && request.method === 'POST') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws) return json({ error: 'Desk của workspace chưa được kích hoạt.' }, 404);
    if (ws.lifecycle !== 'active') return json({ error: `Desk đang tạm dừng (${ws.lifecycle}).` }, 503);
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    if (!empSession) {
      return json({
        error: 'Vui lòng xác thực email công ty bằng mã OTP trước khi gửi yêu cầu.',
        errorCode: 'EMPLOYEE_AUTH_REQUIRED',
      }, 401);
    }
    const body = await readJson(request);
    const title = String(body.title || '').trim().slice(0, 200);
    const description = String(body.description || '').trim().slice(0, 4000);
    const requesterName = String(empSession.fullName || empSession.email).trim().slice(0, 120);
    const requesterEmail = String(empSession.email || '').trim().toLowerCase().slice(0, 160);
    if (!title) {
      return json({ error: 'Vui lòng nhập tiêu đề yêu cầu.' }, 400);
    }
    const priority = ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : 'medium';
    const category = ['hardware', 'software', 'access', 'network', 'support', 'other'].includes(body.category) ? body.category : 'support';
    const nowSec = Math.floor(Date.now() / 1000);
    const sla = await resolveSlaMinutes(env.DB, ws.workspaceId, priority);
    const ticketCode = await nextTicketCode(env.DB, ws.workspaceId, nowSec);
    const id = crypto.randomUUID();
    const requesterToken = randomToken(18);
    await env.DB.prepare(`INSERT INTO desk_tickets
      (workspace_id, id, ticket_code, title, description, category, priority, status, requester_name, requester_email, requester_token,
       first_response_due_at, resolution_due_at, docs_refs_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, '[]', ?, ?)`)
      .bind(
        ws.workspaceId, id, ticketCode, title, description, category, priority,
        requesterName, requesterEmail, requesterToken,
        nowSec + sla.firstResponse * 60,
        nowSec + sla.resolution * 60,
        nowSec, nowSec,
      ).run();
    trackUsage(ctx, env, ws.workspaceId, startMs, 3, 3);
    const trackingUrl = `${requestOrigin(request)}/#track=${encodeURIComponent(ticketCode)}&token=${encodeURIComponent(requesterToken)}`;
    emitAutosEvent(ctx, env, ws.workspaceId, 'desk.ticket.created', {
      ticketId: id,
      ticketCode,
      title,
      description,
      category,
      priority,
      requesterName,
      requesterEmail,
      trackingUrl,
    });
    return json({
      ok: true,
      ticketCode,
      requesterToken,
      trackingUrl,
      firstResponseDueAt: nowSec + sla.firstResponse * 60,
      resolutionDueAt: nowSec + sla.resolution * 60,
    }, 201);
  }
  const trackMatch = /^\/api\/public\/tickets\/([^/]+)$/.exec(path);
  if (trackMatch && request.method === 'GET') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws || ws.lifecycle !== 'active') return json({ error: 'Không tìm thấy Desk.' }, 404);
    const ticketCode = decodeURIComponent(trackMatch[1]).toUpperCase();
    const token = String(url.searchParams.get('token') || '');
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    const row = await env.DB.prepare(
      'SELECT * FROM desk_tickets WHERE workspace_id = ? AND upper(ticket_code) = ? LIMIT 1',
    ).bind(ws.workspaceId, ticketCode).first();
    const ownsBySession = Boolean(row && empSession && String(row.requester_email || '').toLowerCase() === empSession.email);
    const ownsByToken = Boolean(row && token && safeEqual(token, row.requester_token));
    if (!ownsBySession && !ownsByToken) {
      return json({ error: 'Mã ticket hoặc quyền truy cập không hợp lệ.' }, 404);
    }
    const autoClosed = await autoCloseResolvedTickets(env.DB, ws.workspaceId, env);
    const freshRow = autoClosed > 0
      ? await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1').bind(ws.workspaceId, row.id).first() || row
      : row;
    const commentsRes = await env.DB.prepare(
      'SELECT * FROM desk_comments WHERE workspace_id = ? AND ticket_id = ? AND is_internal = 0 ORDER BY created_at ASC',
    ).bind(ws.workspaceId, freshRow.id).all();
    return json({ ticket: mapDeskTicket(freshRow), comments: (commentsRes?.results || []).map(mapComment) });
  }
  const trackReplyMatch = /^\/api\/public\/tickets\/([^/]+)\/comments$/.exec(path);
  if (trackReplyMatch && request.method === 'POST') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws || ws.lifecycle !== 'active') return json({ error: 'Không tìm thấy Desk.' }, 404);
    const ticketCode = decodeURIComponent(trackReplyMatch[1]).toUpperCase();
    const body = await readJson(request);
    const token = String(body.token || '');
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    const message = String(body.body || '').trim().slice(0, 4000);
    if (!message) return json({ error: 'Nội dung phản hồi trống.' }, 400);
    const row = await env.DB.prepare(
      'SELECT id, status, requester_name, requester_email, requester_token FROM desk_tickets WHERE workspace_id = ? AND upper(ticket_code) = ? LIMIT 1',
    ).bind(ws.workspaceId, ticketCode).first();
    const ownsBySession = Boolean(row && empSession && String(row.requester_email || '').toLowerCase() === empSession.email);
    const ownsByToken = Boolean(row && token && safeEqual(token, row.requester_token));
    if (!ownsBySession && !ownsByToken) {
      return json({ error: 'Mã ticket hoặc quyền truy cập không hợp lệ.' }, 404);
    }
    if (row.status === 'closed') {
      return json({ error: 'Ticket đã đóng. Vui lòng tạo yêu cầu mới nếu cần hỗ trợ thêm.' }, 409);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const commentId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO desk_comments
        (workspace_id, id, ticket_id, author_type, author_name, author_email, body, is_internal, created_at)
        VALUES (?, ?, ?, 'requester', ?, ?, ?, 0, ?)`)
        .bind(ws.workspaceId, commentId, row.id, row.requester_name, row.requester_email, message, nowSec),
      env.DB.prepare("UPDATE desk_tickets SET status = CASE WHEN status IN ('waiting', 'resolved') THEN 'open' ELSE status END, resolved_at = CASE WHEN status = 'resolved' THEN NULL ELSE resolved_at END, updated_at = ? WHERE workspace_id = ? AND id = ?")
        .bind(nowSec, ws.workspaceId, row.id),
    ]);
    return json({ ok: true, id: commentId }, 201);
  }
  const csatMatch = /^\/api\/public\/tickets\/([^/]+)\/csat$/.exec(path);
  if (csatMatch && request.method === 'POST') {
    const ws = await resolvePublicWorkspace(request, env);
    if (!ws || ws.lifecycle !== 'active') return json({ error: 'Không tìm thấy Desk.' }, 404);
    const ticketCode = decodeURIComponent(csatMatch[1]).toUpperCase();
    const body = await readJson(request);
    const token = String(body.token || '');
    const empSession = await getEmployeeSession(request, env, ws.workspaceId);
    const score = Math.round(Number(body.score || 0));
    if (score < 1 || score > 5) return json({ error: 'Điểm đánh giá phải từ 1 đến 5 sao.' }, 400);
    const row = await env.DB.prepare(
      'SELECT id, status, requester_email, requester_token FROM desk_tickets WHERE workspace_id = ? AND upper(ticket_code) = ? LIMIT 1',
    ).bind(ws.workspaceId, ticketCode).first();
    const ownsBySession = Boolean(row && empSession && String(row.requester_email || '').toLowerCase() === empSession.email);
    const ownsByToken = Boolean(row && token && safeEqual(token, row.requester_token));
    if (!ownsBySession && !ownsByToken) {
      return json({ error: 'Mã ticket hoặc quyền truy cập không hợp lệ.' }, 404);
    }
    const nextStatus = row.status === 'resolved' ? 'closed' : (row.status || 'closed');
    await env.DB.prepare(
      'UPDATE desk_tickets SET csat_score = ?, csat_comment = ?, status = ?, updated_at = ? WHERE workspace_id = ? AND id = ?',
    ).bind(score, String(body.comment || '').trim().slice(0, 500), nextStatus, Math.floor(Date.now() / 1000), ws.workspaceId, row.id).run();
    return json({ ok: true, csatScore: score, status: nextStatus });
  }

  // --- Agent Workspace APIs ---
  if (path === '/api/tickets' && request.method === 'GET') {
    const auth = await requireSession(request, env);
    if (auth.error) return auth.error;
    await autoCloseResolvedTickets(env.DB, auth.session.workspaceId, env);
    const status = url.searchParams.get('status') || '';
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const res = status
      ? await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC LIMIT 100').bind(auth.session.workspaceId, status).all()
      : await env.DB.prepare('SELECT * FROM desk_tickets WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100').bind(auth.session.workspaceId).all();
    let tickets = (res?.results || []).map(row => mapDeskTicket(row));
    if (q) {
      tickets = tickets.filter(t =>
        (`${t.ticketCode} ${t.title} ${t.requesterName} ${t.requesterEmail}`).toLowerCase().includes(q),
      );
    }
    const counts = {
      open: tickets.filter(t => t.status === 'open').length,
      in_progress: tickets.filter(t => t.status === 'in_progress').length,
      waiting: tickets.filter(t => t.status === 'waiting').length,
      resolved: tickets.filter(t => ['resolved', 'closed'].includes(t.status)).length,
      breached: tickets.filter(t => t.resolutionBreached || t.firstResponseBreached).length,
    };
    trackUsage(ctx, env, auth.session.workspaceId, startMs, 10, 0);
    return json({ tickets, counts });
  }

  if (path === '/api/docs/search' && request.method === 'GET') {
    const auth = await requireSession(request, env);
    if (auth.error) return auth.error;
    const q = url.searchParams.get('q') || '';
    return json(await searchDocsSuggestions(env, auth.session.workspaceId, q, { includeInternal: true, limit: 8 }));
  }

  if (path === '/api/it-asset/directory' && request.method === 'GET') {
    const auth = await requireSession(request, env);
    if (auth.error) return auth.error;
    const q = url.searchParams.get('q') || '';
    return json(await lookupItAssetDirectory(env, auth.session.workspaceId, q));
  }

  const escalateMatch = /^\/api\/tickets\/([^/]+)\/escalate-it-asset$/.exec(path);
  if (escalateMatch && request.method === 'POST') {
    const auth = await requireSession(request, env, { write: true });
    if (auth.error) return auth.error;
    const id = decodeURIComponent(escalateMatch[1]);
    const row = await env.DB.prepare(
      'SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1',
    ).bind(auth.session.workspaceId, id).first();
    if (!row) return json({ error: 'Không tìm thấy ticket Desk.' }, 404);
    if (row.it_asset_ticket_id) {
      return json({ ok: true, alreadyLinked: true, itAssetTicketId: row.it_asset_ticket_id, itAssetTicketCode: row.it_asset_ticket_code });
    }
    const body = await readJson(request);
    const allowedTemplates = ['STANDARD', 'DEVICE_SWAP', 'ONBOARDING', 'RESIGN', 'MAILING', 'ACCESS'];
    const template = allowedTemplates.includes(String(body.template || '').toUpperCase())
      ? String(body.template).toUpperCase()
      : 'STANDARD';
    const descParts = [];
    if (row.description) descParts.push(row.description.trim());
    descParts.push(`Chuyển từ CyberSMA Desk (${row.ticket_code}) bởi ${auth.session.name || auth.session.email} | Người yêu cầu: ${row.requester_name} <${row.requester_email}>`);
    try {
      const itTicket = await escalateTicketToItAsset(env, auth.session.workspaceId, {
        title: `[${row.ticket_code}] ${row.title}`,
        description: descParts.join(' | '),
        template,
        category: mapCategoryToItAsset(row.category),
        priority: String(row.priority || 'medium').toUpperCase(),
        fullName: row.requester_name,
        email: row.requester_email,
        createdBy: auth.session.email,
      });
      const nowSec = Math.floor(Date.now() / 1000);
      await env.DB.batch([
        env.DB.prepare('UPDATE desk_tickets SET it_asset_ticket_id = ?, it_asset_ticket_code = ?, updated_at = ? WHERE workspace_id = ? AND id = ?')
          .bind(itTicket.id, itTicket.ticketCode, nowSec, auth.session.workspaceId, row.id),
        env.DB.prepare(`INSERT INTO desk_comments
          (workspace_id, id, ticket_id, author_type, author_name, author_email, body, is_internal, created_at)
          VALUES (?, ?, ?, 'system', 'CyberSMA System', '', ?, 1, ?)`)
          .bind(auth.session.workspaceId, crypto.randomUUID(), row.id, `Đã đẩy sang IT Asset (${template}): ${itTicket.ticketCode} (${itTicket.title}).`, nowSec),
      ]);
      trackUsage(ctx, env, auth.session.workspaceId, startMs, 2, 3);
      return json({ ok: true, itAssetTicketId: itTicket.id, itAssetTicketCode: itTicket.ticketCode, template }, 201);
    } catch (err) {
      return json({ error: err?.message || 'Không thể đẩy ticket sang IT Asset.' }, err?.status || 502);
    }
  }

  const commentsMatch = /^\/api\/tickets\/([^/]+)\/comments$/.exec(path);
  if (commentsMatch && request.method === 'POST') {
    const auth = await requireSession(request, env, { write: true });
    if (auth.error) return auth.error;
    const id = decodeURIComponent(commentsMatch[1]);
    const body = await readJson(request);
    const message = String(body.body || '').trim().slice(0, 4000);
    const isInternal = body.isInternal ? 1 : 0;
    if (!message) return json({ error: 'Nội dung trả lời trống.' }, 400);
    const row = await env.DB.prepare(
      'SELECT id, status, first_response_at FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1',
    ).bind(auth.session.workspaceId, id).first();
    if (!row) return json({ error: 'Không tìm thấy ticket.' }, 404);
    if (row.status === 'closed' && !isInternal) {
      return json({ error: 'Ticket đã đóng. Chỉ có thể thêm ghi chú nội bộ hoặc mở lại ticket.' }, 409);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const commentId = crypto.randomUUID();
    const setFirstResponse = !isInternal && !row.first_response_at;
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO desk_comments
        (workspace_id, id, ticket_id, author_type, author_name, author_email, body, is_internal, created_at)
        VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?)`)
        .bind(auth.session.workspaceId, commentId, row.id, auth.session.name || auth.session.email, auth.session.email, message, isInternal, nowSec),
      env.DB.prepare(
        setFirstResponse
          ? "UPDATE desk_tickets SET first_response_at = ?, status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END, updated_at = ? WHERE workspace_id = ? AND id = ?"
          : 'UPDATE desk_tickets SET updated_at = ? WHERE workspace_id = ? AND id = ?',
      ).bind(...(setFirstResponse ? [nowSec, nowSec, auth.session.workspaceId, row.id] : [nowSec, auth.session.workspaceId, row.id])),
    ]);
    trackUsage(ctx, env, auth.session.workspaceId, startMs, 2, 3);
    return json({ ok: true, id: commentId, isInternal: isInternal === 1 }, 201);
  }

  const ticketMatch = /^\/api\/tickets\/([^/]+)$/.exec(path);
  if (ticketMatch) {
    const id = decodeURIComponent(ticketMatch[1]);
    if (request.method === 'GET') {
      const auth = await requireSession(request, env);
      if (auth.error) return auth.error;
      const row = await env.DB.prepare(
        'SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1',
      ).bind(auth.session.workspaceId, id).first();
      if (!row) return json({ error: 'Không tìm thấy ticket.' }, 404);
      const commentsRes = await env.DB.prepare(
        'SELECT * FROM desk_comments WHERE workspace_id = ? AND ticket_id = ? ORDER BY created_at ASC',
      ).bind(auth.session.workspaceId, row.id).all();
      const itAsset = await lookupItAssetDirectory(env, auth.session.workspaceId, row.requester_email);
      return json({
        ticket: mapDeskTicket(row),
        comments: (commentsRes?.results || []).map(mapComment),
        itAssetContext: itAsset,
      });
    }
    if (request.method === 'PATCH') {
      const auth = await requireSession(request, env, { write: true });
      if (auth.error) return auth.error;
      const existing = await env.DB.prepare(
        'SELECT * FROM desk_tickets WHERE workspace_id = ? AND id = ? LIMIT 1',
      ).bind(auth.session.workspaceId, id).first();
      if (!existing) return json({ error: 'Không tìm thấy ticket.' }, 404);
      const body = await readJson(request);
      const status = ['open', 'in_progress', 'waiting', 'resolved', 'closed'].includes(body.status) ? body.status : existing.status;
      const priority = ['low', 'medium', 'high', 'urgent'].includes(body.priority) ? body.priority : existing.priority;
      const assigneeId = body.assignToMe ? auth.session.userId : (body.assigneeId !== undefined ? body.assigneeId : existing.assignee_id);
      const assigneeName = body.assignToMe ? (auth.session.name || auth.session.email) : (body.assigneeName !== undefined ? body.assigneeName : existing.assignee_name);
      const nowSec = Math.floor(Date.now() / 1000);
      const resolvedAt = ['resolved', 'closed'].includes(status) ? (existing.resolved_at || nowSec) : null;
      await env.DB.prepare(
        'UPDATE desk_tickets SET status = ?, priority = ?, assignee_id = ?, assignee_name = ?, resolved_at = ?, updated_at = ? WHERE workspace_id = ? AND id = ?',
      ).bind(status, priority, assigneeId, assigneeName, resolvedAt, nowSec, auth.session.workspaceId, id).run();
      trackUsage(ctx, env, auth.session.workspaceId, startMs, 1, 2);
      return json({ ok: true, id, status, priority, assigneeName });
    }
  }

  if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404);
  return env.ASSETS.fetch(request);
}

export default {
  fetch: handleRequest,
};
