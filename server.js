const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { URL } = require('node:url');

// Environment configuration
const PORT = parseInt(process.env.PORT || '10000', 10);
const TARGET_MCP_URL = (process.env.TARGET_MCP_URL || '').trim();
const TARGET_MCP_TOKEN = (process.env.TARGET_MCP_TOKEN || '').trim();
const OAUTH_CLIENT_ID = (process.env.OAUTH_CLIENT_ID || 'gemini-tg-client').trim();
const OAUTH_CLIENT_SECRET = (process.env.OAUTH_CLIENT_SECRET || '').trim();
const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim();
const SIGNING_SECRET = (process.env.SIGNING_SECRET || OAUTH_CLIENT_SECRET || crypto.randomBytes(32).toString('hex')).trim();

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const CODE_TTL_SECONDS = 300; // 5 minutes

// Helpers
function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function signToken(payload) {
  const data = base64url(JSON.stringify(payload));
  const sig = base64url(crypto.createHmac('sha256', SIGNING_SECRET).update(data).digest());
  return `${data}.${sig}`;
}

function verifyToken(token, expectedType) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = base64url(crypto.createHmac('sha256', SIGNING_SECRET).update(data).digest());
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const payload = JSON.parse(base64urlDecode(data).toString('utf8'));
    if (expectedType && payload.typ !== expectedType) return null;
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function getBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderLoginPage(params, errorMsg = '') {
  const hiddenInputs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join('\n      ');

  return `<!doctype html>
<html lang="uz">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Gemini — Telegram ruxsat</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px}
    .card{background:#1e293b;border:1px solid #334155;border-radius:16px;padding:28px;max-width:380px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.4)}
    h1{font-size:20px;margin:0 0 8px}
    p{font-size:14px;color:#94a3b8;margin:0 0 20px;line-height:1.45}
    label{display:block;font-size:13px;margin-bottom:6px;color:#cbd5e1}
    input[type=password]{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#f8fafc;font-size:15px;margin-bottom:14px}
    button{width:100%;padding:12px;border:0;border-radius:10px;background:#3b82f6;color:#fff;font-size:15px;font-weight:600;cursor:pointer}
    button:hover{background:#2563eb}
    .err{background:#7f1d1d;color:#fecaca;padding:10px 12px;border-radius:8px;font-size:13px;margin-bottom:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>Telegram ko'prigiga ruxsat</h1>
    <p>Gemini sizning shaxsiy Telegram MCP-serveringizga ulanmoqchi. Tasdiqlash uchun <b>ADMIN_PASSWORD</b> ni kiriting.</p>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ''}
    <form method="POST" action="/authorize">
      ${hiddenInputs}
      <label for="pw">Parol</label>
      <input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Ruxsat berish</button>
    </form>
  </div>
</body>
</html>`;
}

// Forward /mcp request to target Render MCP server (supports SSE streaming)
function proxyMcp(req, res) {
  if (!TARGET_MCP_URL || !TARGET_MCP_TOKEN) {
    return sendJson(res, 500, { error: 'TARGET_MCP_URL or TARGET_MCP_TOKEN is not configured.' });
  }

  let target;
  try {
    target = new URL(TARGET_MCP_URL);
  } catch {
    return sendJson(res, 500, { error: 'Invalid TARGET_MCP_URL.' });
  }

  const client = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers };
  delete headers.host;
  delete headers['content-length'];
  delete headers.connection;
  headers.host = target.host;
  headers.authorization = `Bearer ${TARGET_MCP_TOKEN}`;

  const proxyReq = client.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: target.pathname + target.search,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const resHeaders = { ...proxyRes.headers };
      resHeaders['access-control-allow-origin'] = '*';
      res.writeHead(proxyRes.statusCode || 502, resHeaders);
      proxyRes.pipe(res);
    }
  );

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      sendJson(res, 502, { error: 'upstream_error', detail: err.message });
    } else {
      res.end();
    }
  });

  req.pipe(proxyReq);
}

const server = http.createServer(async (req, res) => {
  const baseUrl = getBaseUrl(req);
  const reqUrl = new URL(req.url || '/', baseUrl);
  const pathname = reqUrl.pathname;

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
    });
    return res.end();
  }

  // Health check
  if (pathname === '/' || pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'tg-mcp-oauth-proxy',
      configured: Boolean(TARGET_MCP_URL && TARGET_MCP_TOKEN && OAUTH_CLIENT_SECRET && ADMIN_PASSWORD),
    });
  }

  // RFC 9728: OAuth Protected Resource Metadata
  if (
    pathname === '/.well-known/oauth-protected-resource' ||
    pathname === '/.well-known/oauth-protected-resource/mcp'
  ) {
    return sendJson(res, 200, {
      resource: `${baseUrl}/mcp`,
      authorization_servers: [baseUrl],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp'],
    });
  }

  // RFC 8414: OAuth Authorization Server Metadata
  if (
    pathname === '/.well-known/oauth-authorization-server' ||
    pathname === '/.well-known/openid-configuration'
  ) {
    return sendJson(res, 200, {
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/authorize`,
      token_endpoint: `${baseUrl}/token`,
      registration_endpoint: `${baseUrl}/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic', 'none'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['mcp'],
    });
  }

  // RFC 7591: Dynamic Client Registration (optional convenience for MCP clients)
  if (pathname === '/register' && req.method === 'POST') {
    const raw = await readBody(req);
    let body = {};
    try {
      body = JSON.parse(raw.toString('utf8') || '{}');
    } catch {
      return sendJson(res, 400, { error: 'invalid_client_metadata' });
    }
    return sendJson(res, 201, {
      client_id: OAUTH_CLIENT_ID,
      client_secret: OAUTH_CLIENT_SECRET,
      client_name: body.client_name || 'Gemini Custom App',
      redirect_uris: body.redirect_uris || [],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: body.token_endpoint_auth_method || 'client_secret_post',
    });
  }

  // OAuth Authorization Endpoint (GET: show password prompt, POST: verify password & redirect)
  if (pathname === '/authorize') {
    if (req.method === 'GET') {
      const q = Object.fromEntries(reqUrl.searchParams.entries());
      if (!q.redirect_uri) {
        return sendJson(res, 400, { error: 'invalid_request', error_description: 'Missing redirect_uri' });
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(renderLoginPage(q));
    }

    if (req.method === 'POST') {
      const raw = await readBody(req);
      const form = new URLSearchParams(raw.toString('utf8'));
      const params = Object.fromEntries(form.entries());
      const submittedPw = params.password || '';
      delete params.password;

      if (!ADMIN_PASSWORD) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(renderLoginPage(params, 'Serverda ADMIN_PASSWORD sozlanmagan.'));
      }

      if (!safeEqual(submittedPw, ADMIN_PASSWORD)) {
        res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(renderLoginPage(params, 'Parol noto‘g‘ri. Qayta urinib ko‘ring.'));
      }

      if (!params.redirect_uri) {
        return sendJson(res, 400, { error: 'invalid_request', error_description: 'Missing redirect_uri' });
      }

      const code = signToken({
        typ: 'code',
        cid: params.client_id || OAUTH_CLIENT_ID,
        ru: params.redirect_uri,
        cc: params.code_challenge || '',
        ccm: params.code_challenge_method || '',
        exp: Math.floor(Date.now() / 1000) + CODE_TTL_SECONDS,
      });

      const redirect = new URL(params.redirect_uri);
      redirect.searchParams.set('code', code);
      if (params.state) redirect.searchParams.set('state', params.state);
      res.writeHead(302, { Location: redirect.toString(), 'Cache-Control': 'no-store' });
      return res.end();
    }
  }

  // OAuth Token Endpoint
  if (pathname === '/token' && req.method === 'POST') {
    const raw = await readBody(req);
    const contentType = String(req.headers['content-type'] || '');
    let params;
    if (contentType.includes('application/json')) {
      try {
        params = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return sendJson(res, 400, { error: 'invalid_request' });
      }
    } else {
      params = Object.fromEntries(new URLSearchParams(raw.toString('utf8')).entries());
    }

    // Parse client credentials from Basic header or body
    let clientId = params.client_id || '';
    let clientSecret = params.client_secret || '';
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Basic ')) {
      const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx !== -1) {
        clientId = decodeURIComponent(decoded.slice(0, idx));
        clientSecret = decodeURIComponent(decoded.slice(idx + 1));
      }
    }

    if (params.grant_type === 'authorization_code') {
      const codePayload = verifyToken(params.code, 'code');
      if (!codePayload) {
        return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid or expired code' });
      }
      if (codePayload.ru && params.redirect_uri && codePayload.ru !== params.redirect_uri) {
        return sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri mismatch' });
      }
      // Verify PKCE if present
      if (codePayload.cc) {
        if (!params.code_verifier) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Missing code_verifier' });
        }
        const computed = base64url(crypto.createHash('sha256').update(params.code_verifier).digest());
        if (!safeEqual(computed, codePayload.cc)) {
          return sendJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
        }
      } else if (OAUTH_CLIENT_SECRET && !safeEqual(clientSecret, OAUTH_CLIENT_SECRET)) {
        return sendJson(res, 401, { error: 'invalid_client' });
      }
    } else if (params.grant_type === 'refresh_token') {
      const refreshPayload = verifyToken(params.refresh_token, 'refresh');
      if (!refreshPayload) {
        return sendJson(res, 400, { error: 'invalid_grant', error_description: 'Invalid refresh token' });
      }
    } else {
      return sendJson(res, 400, { error: 'unsupported_grant_type' });
    }

    const now = Math.floor(Date.now() / 1000);
    const accessToken = signToken({ typ: 'access', cid: clientId || OAUTH_CLIENT_ID, exp: now + TOKEN_TTL_SECONDS });
    const refreshToken = signToken({ typ: 'refresh', cid: clientId || OAUTH_CLIENT_ID, exp: now + TOKEN_TTL_SECONDS * 3 });

    return sendJson(res, 200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: 'mcp',
    });
  }

  // Protected MCP Proxy Endpoint
  if (pathname === '/mcp' || pathname.startsWith('/mcp/')) {
    const auth = String(req.headers.authorization || '');
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const payload = verifyToken(bearer, 'access');
    if (!payload) {
      return sendJson(
        res,
        401,
        { error: 'unauthorized' },
        {
          'WWW-Authenticate': `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
        }
      );
    }
    return proxyMcp(req, res);
  }

  sendJson(res, 404, { error: 'not_found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`tg-mcp-oauth-proxy listening on port ${PORT}`);
});
