// Cross-SaaS integration clients via Cloudflare Service Bindings.
// Never throws on optional upstream lookups so Desk stays resilient even when Docs or IT Asset is paused.

function serviceFetcher(binding) {
  if (binding?.fetch) {
    return (url, init = {}) => {
      const { signal: _signal, ...rest } = init || {};
      return binding.fetch(new Request(String(url), rest));
    };
  }
  return fetch;
}

export async function searchDocsSuggestions(env, workspaceId, query, { includeInternal = false, limit = 5 } = {}) {
  const baseUrl = env.DOCS_INTERNAL_URL || 'https://cybersma-docs.internal';
  const token = env.DOCS_SERVICE_TOKEN || env.PORTAL_SERVICE_TOKEN || '';
  if (!token || (!env.DOCS_SERVICE && !env.DOCS_INTERNAL_URL)) {
    return { available: false, items: [] };
  }
  try {
    const target = new URL('/api/integrations/portal/search', baseUrl);
    target.searchParams.set('workspaceId', workspaceId);
    target.searchParams.set('q', String(query || '').trim());
    target.searchParams.set('visibility', includeInternal ? 'all' : 'public');
    target.searchParams.set('limit', String(limit));
    const res = await serviceFetcher(env.DOCS_SERVICE)(target.toString(), {
      method: 'GET',
      headers: { 'x-portal-service-token': token },
    });
    if (!res.ok) return { available: false, items: [] };
    const body = await res.json().catch(() => null);
    return { available: true, items: Array.isArray(body?.items) ? body.items : [] };
  } catch {
    return { available: false, items: [] };
  }
}

export async function lookupItAssetDirectory(env, workspaceId, query) {
  const baseUrl = env.IT_ASSET_INTERNAL_URL || 'https://it-asset.internal';
  const token = env.IT_ASSET_SERVICE_TOKEN || '';
  if (!token || (!env.IT_ASSET_SERVICE && !env.IT_ASSET_INTERNAL_URL)) {
    return { available: false, configured: false, employees: [] };
  }
  try {
    const target = new URL('/api/integrations/portal/directory', baseUrl);
    target.searchParams.set('workspaceId', workspaceId);
    target.searchParams.set('q', String(query || '').trim());
    const res = await serviceFetcher(env.IT_ASSET_SERVICE)(target.toString(), {
      method: 'GET',
      headers: { 'x-portal-service-token': token },
    });
    if (!res.ok) return { available: false, configured: true, employees: [], status: res.status };
    const body = await res.json().catch(() => null);
    return {
      available: true,
      configured: true,
      employees: Array.isArray(body?.employees) ? body.employees : [],
    };
  } catch {
    return { available: false, configured: true, employees: [] };
  }
}

export async function escalateTicketToItAsset(env, workspaceId, payload) {
  const baseUrl = env.IT_ASSET_INTERNAL_URL || 'https://it-asset.internal';
  const token = env.IT_ASSET_SERVICE_TOKEN || '';
  if (!token || (!env.IT_ASSET_SERVICE && !env.IT_ASSET_INTERNAL_URL)) {
    throw Object.assign(new Error('Chưa cấu hình kết nối IT Asset Service.'), { status: 503 });
  }
  const target = new URL('/api/integrations/portal/tickets', baseUrl);
  const res = await serviceFetcher(env.IT_ASSET_SERVICE)(target.toString(), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-portal-service-token': token,
    },
    body: JSON.stringify({ workspaceId, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.ok !== true || !body?.ticket?.id) {
    throw Object.assign(new Error(body?.error || `IT Asset trả về lỗi HTTP ${res.status}`), {
      status: res.status >= 400 && res.status < 600 ? res.status : 502,
    });
  }
  return body.ticket;
}
