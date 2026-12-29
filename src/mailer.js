// Shared CyberSMA platform email sender for Desk employee OTP.
// Primary: Microsoft Graph API (client_credentials, CyberSMA's shared M365 mailbox).
// Optional fallback / alternative: Resend HTTPS API or custom Webhook.
// Never logs client secrets, access tokens, API keys, or raw OTP codes.

const TOKEN_SKEW_MS = 60_000;
let cachedGraphToken = { cacheKey: '', accessToken: '', expiresAtMs: 0 };

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function clearGraphTokenCache() {
  cachedGraphToken = { cacheKey: '', accessToken: '', expiresAtMs: 0 };
}

export function hasM365GraphConfig(env) {
  return Boolean(
    env?.M365_TENANT_ID
    && env?.M365_CLIENT_ID
    && env?.M365_CLIENT_SECRET
    && env?.M365_SENDER_EMAIL,
  );
}

export function hasResendConfig(env) {
  return Boolean(env?.RESEND_API_KEY && (env?.MAIL_FROM || env?.RESEND_FROM));
}

export function hasWebhookConfig(env) {
  return Boolean(env?.MAIL_WEBHOOK_URL);
}

export function hasPlatformMailConfig(env) {
  return Boolean(
    (env?.PLATFORM_SERVICE?.fetch || env?.PLATFORM_MAIL_URL)
    && (env?.PLATFORM_SSO_SERVICE_TOKEN || env?.PORTAL_SERVICE_TOKEN),
  );
}

export function resolveConfiguredProviders(env) {
  const preferred = String(env?.MAIL_PROVIDER || '').trim().toLowerCase();
  const available = [];
  if (hasPlatformMailConfig(env)) available.push('platform_service');
  if (hasM365GraphConfig(env)) available.push('m365_graph');
  if (hasResendConfig(env)) available.push('resend');
  if (hasWebhookConfig(env)) available.push('webhook');
  if (!preferred || preferred === 'auto') return available;
  return [preferred, ...available.filter(name => name !== preferred)].filter(name => available.includes(name));
}

export function hasLocalMailProvider(env) {
  return hasM365GraphConfig(env) || hasResendConfig(env) || hasWebhookConfig(env);
}

export function isMailerConfigured(env) {
  return resolveConfiguredProviders(env).length > 0;
}

export async function isMailerConfiguredAsync(env, { fetchImpl = fetch } = {}) {
  if (hasLocalMailProvider(env)) return true;
  if (!hasPlatformMailConfig(env)) return false;
  try {
    const statusUrl = env.PLATFORM_MAIL_STATUS_URL || 'https://cybersma.org/api/internal/mail/status';
    const token = env.PLATFORM_SSO_SERVICE_TOKEN || env.PORTAL_SERVICE_TOKEN;
    const requester = env.PLATFORM_SERVICE?.fetch
      ? (url, init) => env.PLATFORM_SERVICE.fetch(new Request(String(url), init))
      : fetchImpl;
    const res = await requester(statusUrl, {
      method: 'GET',
      headers: { 'x-portal-service-token': token },
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return data?.configured === true;
  } catch {
    return false;
  }
}

async function sendViaPlatformService(env, payload, fetchImpl = fetch) {
  const sendUrl = env.PLATFORM_MAIL_URL || 'https://cybersma.org/api/internal/mail/send';
  const token = env.PLATFORM_SSO_SERVICE_TOKEN || env.PORTAL_SERVICE_TOKEN;
  const requester = env.PLATFORM_SERVICE?.fetch
    ? (url, init) => env.PLATFORM_SERVICE.fetch(new Request(String(url), init))
    : fetchImpl;
  const res = await requester(sendUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-service-token': token,
    },
    body: JSON.stringify({
      to: payload.to,
      toName: payload.toName,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      replyTo: payload.replyTo,
      product: 'desk',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok !== true) {
    throw Object.assign(
      new Error(`CyberSMA Platform mail lỗi: ${String(data?.message || data?.error || `HTTP ${res.status}`).slice(0, 200)}`),
      { status: res.status || 502 },
    );
  }
  return { ok: true, provider: `platform:${data.provider || 'm365_graph'}` };
}

async function getMicrosoftGraphToken(env, fetchImpl = fetch) {
  const tenantId = String(env.M365_TENANT_ID).trim();
  const clientId = String(env.M365_CLIENT_ID).trim();
  const clientSecret = String(env.M365_CLIENT_SECRET);
  const cacheKey = `${tenantId}:${clientId}`;
  const now = Date.now();
  if (cachedGraphToken.cacheKey === cacheKey && cachedGraphToken.accessToken && cachedGraphToken.expiresAtMs - TOKEN_SKEW_MS > now) {
    return cachedGraphToken.accessToken;
  }
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'https://graph.microsoft.com/.default',
  });
  const res = await fetchImpl(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    const errText = String(data?.error_description || data?.error || `HTTP ${res.status}`).slice(0, 200);
    throw new Error(`Microsoft Entra ID token lỗi: ${errText}`);
  }
  const expiresInMs = Math.max(60, Number(data.expires_in || 3600)) * 1000;
  cachedGraphToken = {
    cacheKey,
    accessToken: data.access_token,
    expiresAtMs: now + expiresInMs,
  };
  return data.access_token;
}

async function sendViaM365Graph(env, payload, fetchImpl = fetch) {
  const accessToken = await getMicrosoftGraphToken(env, fetchImpl);
  const senderEmail = String(env.M365_SENDER_EMAIL).trim();
  const senderName = String(env.M365_SENDER_NAME || env.MAIL_FROM_NAME || 'CyberSMA Desk').trim();
  const saveToSentItems = String(env.M365_SAVE_TO_SENT_ITEMS || 'true').toLowerCase() !== 'false';
  const sendUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(senderEmail)}/sendMail`;
  const message = {
    subject: payload.subject,
    body: {
      contentType: 'HTML',
      content: payload.html,
    },
    from: {
      emailAddress: { address: senderEmail, name: senderName },
    },
    toRecipients: [{
      emailAddress: { address: payload.to, name: payload.toName || payload.to },
    }],
  };
  if (payload.replyTo) {
    message.replyTo = [{ emailAddress: { address: payload.replyTo } }];
  }
  const res = await fetchImpl(sendUrl, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ message, saveToSentItems }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) clearGraphTokenCache();
    const errBody = await res.json().catch(() => ({}));
    const errMsg = String(errBody?.error?.message || `HTTP ${res.status}`).slice(0, 200);
    throw new Error(`Microsoft Graph sendMail lỗi: ${errMsg}`);
  }
  return { ok: true, provider: 'm365_graph' };
}

async function sendViaResend(env, payload, fetchImpl = fetch) {
  const from = String(env.MAIL_FROM || env.RESEND_FROM).trim();
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Resend API lỗi: ${String(data?.message || data?.error || `HTTP ${res.status}`).slice(0, 200)}`);
  }
  return { ok: true, provider: 'resend', id: data?.id || null };
}

async function sendViaWebhook(env, payload, fetchImpl = fetch) {
  const headers = { 'content-type': 'application/json' };
  if (env.MAIL_WEBHOOK_TOKEN) headers.authorization = `Bearer ${env.MAIL_WEBHOOK_TOKEN}`;
  const res = await fetchImpl(env.MAIL_WEBHOOK_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Mail webhook lỗi: HTTP ${res.status}`);
  }
  return { ok: true, provider: 'webhook' };
}

export async function sendMail(env, payload, { fetchImpl = fetch } = {}) {
  const providers = resolveConfiguredProviders(env);
  if (!providers.length) {
    throw Object.assign(new Error('Hệ thống gửi email OTP chưa được cấu hình (Microsoft Graph API).'), { status: 503 });
  }
  let lastError = null;
  for (const provider of providers) {
    try {
      if (provider === 'platform_service') return await sendViaPlatformService(env, payload, fetchImpl);
      if (provider === 'm365_graph') return await sendViaM365Graph(env, payload, fetchImpl);
      if (provider === 'resend') return await sendViaResend(env, payload, fetchImpl);
      if (provider === 'webhook') return await sendViaWebhook(env, payload, fetchImpl);
    } catch (err) {
      lastError = err;
    }
  }
  throw Object.assign(new Error(lastError?.message || 'Không thể gửi email OTP lúc này.'), { status: 502 });
}

export function buildOtpEmail({ code, fullName, portalTitle, workspaceSlug, expiresMinutes = 10 }) {
  const safeName = escapeHtml(fullName || 'anh/chị');
  const safeTitle = escapeHtml(portalTitle || 'IT Service Desk');
  const safeSlug = escapeHtml(workspaceSlug || '');
  const safeCode = escapeHtml(code);
  const hostText = safeSlug ? `desk-${safeSlug}.cybersma.org` : 'CyberSMA Desk';
  const subject = `[${portalTitle || 'CyberSMA Desk'}] Mã xác thực OTP: ${code}`;
  const text = [
    `Xin chào ${fullName || 'anh/chị'},`,
    '',
    `Mã OTP đăng nhập ${portalTitle || 'IT Service Desk'} (${hostText}) của bạn là: ${code}`,
    `Mã có hiệu lực trong ${expiresMinutes} phút và chỉ dùng một lần.`,
    '',
    'Nếu bạn không yêu cầu mã này, vui lòng bỏ qua email.',
    '',
    '— CyberSMA Desk',
  ].join('\n');
  const html = `
<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #dfe5f0;border-radius:12px;color:#152238;background:#ffffff">
  <div style="font-size:13px;font-weight:700;color:#c9620f;text-transform:uppercase;letter-spacing:.04em;margin-bottom:8px">CyberSMA Desk</div>
  <h2 style="margin:0 0 12px;font-size:20px">${safeTitle}</h2>
  <p style="margin:0 0 14px;font-size:14px;line-height:1.5">Xin chào <strong>${safeName}</strong>,</p>
  <p style="margin:0 0 14px;font-size:14px;line-height:1.5">Đây là mã OTP một lần để đăng nhập cổng hỗ trợ nội bộ (<code>${hostText}</code>):</p>
  <div style="margin:18px 0;padding:16px;text-align:center;background:#fff8f2;border:1px solid #fed7aa;border-radius:10px;font-size:32px;font-weight:800;letter-spacing:8px;color:#c9620f">${safeCode}</div>
  <p style="margin:0 0 10px;font-size:13px;color:#61718a">Mã có hiệu lực trong <strong>${expiresMinutes} phút</strong>. Tuyệt đối không chia sẻ mã này cho người khác.</p>
  <p style="margin:0;font-size:12px;color:#94a3b8">Nếu bạn không yêu cầu đăng nhập, vui lòng bỏ qua email này.</p>
</div>`.trim();
  return { subject, text, html };
}

export async function sendOtpEmail(env, params, options = {}) {
  const { subject, text, html } = buildOtpEmail(params);
  return sendMail(env, {
    to: params.to,
    toName: params.fullName || params.to,
    subject,
    text,
    html,
    replyTo: env?.MAIL_REPLY_TO || undefined,
  }, options);
}
