// Internal Employee OTP authentication backed by live IT Asset directory verification.
// Employee sessions use a dedicated cookie (`desk_employee_session`) so they can never
// access Agent SSO endpoints.

import {
  EMPLOYEE_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  buildEmployeeCookie,
  clearEmployeeCookie,
  randomOtpCode,
  readCookie,
  safeEqual,
  sha256Hex,
  signSession,
  verifySessionToken,
} from './crypto.js';
import { lookupItAssetDirectory } from './integrations.js';
import { isMailerConfigured, sendOtpEmail } from './mailer.js';

export const OTP_TTL_SECONDS = 600;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const OTP_MAX_REQUESTS_PER_WINDOW = 5;
export const OTP_RATE_WINDOW_SECONDS = 900;
export const OTP_MAX_ATTEMPTS = 5;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase().slice(0, 160);
}

export function isValidEmail(email) {
  return EMAIL_RE.test(email);
}

export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!local || !domain) return String(email || '');
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${'*'.repeat(Math.max(1, Math.min(4, local.length - head.length)))}@${domain}`;
}

async function hashOtp(workspaceId, email, code, secret) {
  return sha256Hex(`desk-otp:${workspaceId}:${email}:${code}:${secret}`);
}

export async function getEmployeeSession(request, env, expectedWorkspaceId = '') {
  const secret = env.DESK_SESSION_SECRET;
  if (!secret) return null;
  const token = readCookie(request, EMPLOYEE_COOKIE_NAME);
  const payload = await verifySessionToken(token, secret);
  if (!payload || payload.typ !== 'employee') return null;
  if (expectedWorkspaceId && payload.workspaceId !== expectedWorkspaceId) return null;
  return payload;
}

export function publicEmployeeProfile(session) {
  if (!session) return { authenticated: false, employee: null };
  return {
    authenticated: true,
    employee: {
      id: session.userId,
      employeeId: session.employeeId || '',
      username: session.username || '',
      fullName: session.fullName || session.email,
      email: session.email,
      department: session.department || '',
      jobTitle: session.jobTitle || '',
    },
  };
}

export async function verifyActiveEmployee(env, workspaceId, email) {
  const dir = await lookupItAssetDirectory(env, workspaceId, email);
  if (!dir.configured) {
    return {
      ok: false,
      status: 503,
      error: 'Chưa cấu hình kết nối IT Asset để đối chiếu nhân viên nội bộ.',
    };
  }
  if (!dir.available) {
    return {
      ok: false,
      status: 503,
      error: 'Không thể kết nối IT Asset để xác minh danh sách nhân viên. Vui lòng thử lại sau.',
    };
  }
  const match = (dir.employees || []).find(emp => normalizeEmail(emp?.email) === email);
  if (!match) {
    return {
      ok: false,
      status: 403,
      error: 'Email này không có trong danh sách nhân viên trên IT Asset. Chỉ nhân viên nội bộ mới được gửi yêu cầu.',
    };
  }
  const empStatus = String(match.status || 'ACTIVE').trim().toUpperCase();
  if (empStatus !== 'ACTIVE') {
    return {
      ok: false,
      status: 403,
      error: 'Hồ sơ nhân viên này hiện không hoạt động trên IT Asset. Vui lòng liên hệ IT.',
    };
  }
  return {
    ok: true,
    employee: {
      id: String(match.id || email),
      employeeId: String(match.employeeId || ''),
      username: String(match.username || ''),
      fullName: String(match.fullName || email).trim(),
      email,
      department: String(match.department || ''),
      jobTitle: String(match.jobTitle || ''),
    },
  };
}

export async function requestEmployeeOtp(env, ws, rawEmail, { fetchImpl = fetch, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const email = normalizeEmail(rawEmail);
  if (!isValidEmail(email)) {
    return { ok: false, status: 400, error: 'Vui lòng nhập email công ty hợp lệ.' };
  }
  if (!isMailerConfigured(env)) {
    return {
      ok: false,
      status: 503,
      error: 'Hệ thống gửi email OTP (Microsoft Graph API) chưa được cấu hình. Vui lòng liên hệ quản trị viên CyberSMA.',
    };
  }
  if (!env.DESK_SESSION_SECRET) {
    return { ok: false, status: 503, error: 'DESK_SESSION_SECRET chưa được cấu hình.' };
  }

  const check = await verifyActiveEmployee(env, ws.workspaceId, email);
  if (!check.ok) return check;

  const recentRes = await env.DB.prepare(
    'SELECT id, created_at FROM desk_otp_codes WHERE workspace_id = ? AND email = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 10',
  ).bind(ws.workspaceId, email, nowSec - OTP_RATE_WINDOW_SECONDS).all();
  const recent = recentRes?.results || [];
  if (recent.length > 0) {
    const latestAt = Number(recent[0].created_at || 0);
    const waitSec = OTP_RESEND_COOLDOWN_SECONDS - (nowSec - latestAt);
    if (waitSec > 0) {
      return {
        ok: false,
        status: 429,
        error: `Vui lòng đợi ${waitSec} giây trước khi gửi lại mã OTP.`,
        retryAfterSeconds: waitSec,
      };
    }
  }
  if (recent.length >= OTP_MAX_REQUESTS_PER_WINDOW) {
    return {
      ok: false,
      status: 429,
      error: 'Bạn đã yêu cầu OTP quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    };
  }

  const code = randomOtpCode();
  const codeHash = await hashOtp(ws.workspaceId, email, code, env.DESK_SESSION_SECRET);
  const otpId = crypto.randomUUID();

  // Invalidate any previous unconsumed OTPs for this email before storing the new one.
  await env.DB.batch([
    env.DB.prepare('UPDATE desk_otp_codes SET consumed_at = ? WHERE workspace_id = ? AND email = ? AND consumed_at IS NULL')
      .bind(nowSec, ws.workspaceId, email),
    env.DB.prepare(`INSERT INTO desk_otp_codes
      (workspace_id, id, email, code_hash, attempts, expires_at, consumed_at, created_at)
      VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`)
      .bind(ws.workspaceId, otpId, email, codeHash, nowSec + OTP_TTL_SECONDS, nowSec),
  ]);

  try {
    const mailResult = await sendOtpEmail(env, {
      to: email,
      code,
      fullName: check.employee.fullName,
      portalTitle: ws.portalTitle,
      workspaceSlug: ws.workspaceSlug,
      expiresMinutes: Math.round(OTP_TTL_SECONDS / 60),
    }, { fetchImpl });
    return {
      ok: true,
      status: 200,
      email: maskEmail(email),
      expiresInSeconds: OTP_TTL_SECONDS,
      cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      provider: mailResult.provider,
    };
  } catch (err) {
    // Mark this OTP consumed if delivery failed so it cannot stay dangling.
    await env.DB.prepare('UPDATE desk_otp_codes SET consumed_at = ? WHERE workspace_id = ? AND id = ?')
      .bind(nowSec, ws.workspaceId, otpId).run();
    return {
      ok: false,
      status: err?.status || 502,
      error: err?.message || 'Không thể gửi email OTP lúc này. Vui lòng thử lại sau.',
    };
  }
}

export async function verifyEmployeeOtp(env, ws, rawEmail, rawCode, { nowSec = Math.floor(Date.now() / 1000) } = {}) {
  const email = normalizeEmail(rawEmail);
  const code = String(rawCode || '').trim().replace(/\s+/g, '');
  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, error: 'Vui lòng nhập email hợp lệ và mã OTP gồm 6 chữ số.' };
  }
  if (!env.DESK_SESSION_SECRET) {
    return { ok: false, status: 503, error: 'DESK_SESSION_SECRET chưa được cấu hình.' };
  }

  const row = await env.DB.prepare(
    'SELECT * FROM desk_otp_codes WHERE workspace_id = ? AND email = ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1',
  ).bind(ws.workspaceId, email).first();
  if (!row || Number(row.expires_at || 0) <= nowSec) {
    return { ok: false, status: 401, error: 'Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng yêu cầu mã mới.' };
  }
  const attempts = Number(row.attempts || 0);
  if (attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, status: 429, error: 'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu mã mới.' };
  }

  const expectedHash = await hashOtp(ws.workspaceId, email, code, env.DESK_SESSION_SECRET);
  if (!safeEqual(expectedHash, String(row.code_hash || ''))) {
    const nextAttempts = attempts + 1;
    await env.DB.prepare(
      nextAttempts >= OTP_MAX_ATTEMPTS
        ? 'UPDATE desk_otp_codes SET attempts = ?, consumed_at = ? WHERE workspace_id = ? AND id = ?'
        : 'UPDATE desk_otp_codes SET attempts = ? WHERE workspace_id = ? AND id = ?',
    ).bind(...(nextAttempts >= OTP_MAX_ATTEMPTS ? [nextAttempts, nowSec, ws.workspaceId, row.id] : [nextAttempts, ws.workspaceId, row.id])).run();
    return {
      ok: false,
      status: 401,
      error: nextAttempts >= OTP_MAX_ATTEMPTS
        ? 'Mã OTP đã bị khóa do nhập sai 5 lần. Vui lòng yêu cầu mã mới.'
        : `Mã OTP không đúng. Còn ${OTP_MAX_ATTEMPTS - nextAttempts} lần thử.`,
    };
  }

  // Re-verify employee is still ACTIVE in IT Asset before issuing session.
  const check = await verifyActiveEmployee(env, ws.workspaceId, email);
  if (!check.ok) return check;

  await env.DB.prepare('UPDATE desk_otp_codes SET consumed_at = ? WHERE workspace_id = ? AND id = ?')
    .bind(nowSec, ws.workspaceId, row.id).run();

  const emp = check.employee;
  const session = {
    typ: 'employee',
    workspaceId: ws.workspaceId,
    workspaceSlug: ws.workspaceSlug || '',
    userId: emp.id,
    employeeId: emp.employeeId,
    username: emp.username,
    fullName: emp.fullName,
    email: emp.email,
    department: emp.department,
    jobTitle: emp.jobTitle,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const token = await signSession(session, env.DESK_SESSION_SECRET);
  return {
    ok: true,
    status: 200,
    employee: emp,
    setCookie: buildEmployeeCookie(token),
  };
}

export function clearEmployeeSessionResponse() {
  return new Response(JSON.stringify({ authenticated: false, employee: null }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': clearEmployeeCookie(),
    },
  });
}
