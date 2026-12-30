import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { exec } from 'node:child_process';
import { CONFIG_DIR, ensureDirs } from './config.mjs';

export const AUTH_FILE = path.join(CONFIG_DIR, 'auth.json');
export const ACCOUNT_TOKEN_HEADER = 'x-dsh-auth-token';
export const DEFAULT_PLATFORM_ORIGIN = 'https://platform.deepseek.com';

export function loadAuth() {
  ensureDirs();
  if (!fs.existsSync(AUTH_FILE)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
    if (data && typeof data.token === 'string' && data.token.length > 0) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAuth(auth) {
  ensureDirs();
  fs.writeFileSync(AUTH_FILE, JSON.stringify(auth, null, 2), { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(AUTH_FILE, 0o600); } catch {}
  }
}

export function clearAuth() {
  if (fs.existsSync(AUTH_FILE)) {
    fs.unlinkSync(AUTH_FILE);
    return true;
  }
  return false;
}

export function getClientIdentityHeaders() {
  const map = {
    darwin: 'desktop-mac',
    win32: 'desktop-win',
    linux: 'desktop-linux',
  };
  return {
    'x-client-platform': map[process.platform] || 'web',
    'x-client-version': '1.0.0',
  };
}

export function buildAuthHeaders({ auth, apiKey }) {
  if (auth?.token) {
    return {
      ...getClientIdentityHeaders(),
      [ACCOUNT_TOKEN_HEADER]: auth.token,
    };
  }
  if (apiKey) {
    return { Authorization: `Bearer ${apiKey}` };
  }
  return null;
}

export function openInBrowser(url) {
  const platform = process.platform;
  if (platform === 'win32') {
    exec(`start "" "${url}"`);
  } else if (platform === 'darwin') {
    exec(`open "${url}"`);
  } else {
    exec(`xdg-open "${url}"`);
  }
}

async function postPlatformJson(origin, method, body) {
  const res = await fetch(`${origin}/auth-api/v0/dsh/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getClientIdentityHeaders(),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text().catch(() => '');
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Respuesta inválida de DeepSeek Platform (${res.status}).`);
  }
  if (!res.ok || json.code !== 0) {
    const rawDetail = json.msg || json.message || json.detail || text.slice(0, 300);
    const detail = typeof rawDetail === 'string' ? rawDetail : JSON.stringify(rawDetail);
    throw new Error(`Error de autenticación (${res.status}): ${detail}`);
  }
  return json.data?.biz_data ?? json.data;
}

/**
 * Inicia sesión con cuenta de DeepSeek (flujo de autorización en navegador,
 * compatible con el protocolo de DeepSeek Harness: /auth-api/v0/dsh/*).
 */
export async function loginWithDeepSeekAccount({
  platformOrigin = DEFAULT_PLATFORM_ORIGIN,
  onUrl,
  onStatus,
  timeoutMs = 180000,
} = {}) {
  const origin = (platformOrigin || DEFAULT_PLATFORM_ORIGIN).replace(/\/+$/, '');

  // Servidor loopback temporal para recibir el callback del navegador
  let resolveCallback;
  let rejectCallback;
  const callbackPromise = new Promise((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/oauth/callback') {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const code = reqUrl.searchParams.get('code');
    const receivedState = reqUrl.searchParams.get('state') || '';
    const error = reqUrl.searchParams.get('error');

    if (error) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Autenticación cancelada o fallida.</h2><p>Puedes cerrar esta pestaña.</p>');
      rejectCallback(new Error(`Autenticación rechazada: ${error}`));
      return;
    }

    const validState =
      Buffer.byteLength(receivedState) === Buffer.byteLength(state) &&
      timingSafeEqual(Buffer.from(receivedState), Buffer.from(state));

    if (!code || !validState) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Código o estado de autorización inválido.</h2>');
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<html><body style="font-family:system-ui;background:#0f172a;color:#f1f5f9;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">' +
      '<div style="text-align:center;border:1px solid #38bdf8;border-radius:12px;padding:32px 48px">' +
      '<h2 style="color:#38bdf8;margin:0 0 8px">¡Sesión iniciada en DeepSeek CLI!</h2>' +
      '<p style="color:#94a3b8;margin:0">Ya puedes cerrar esta ventana y volver a la terminal.</p>' +
      '</div></body></html>'
    );
    resolveCallback(code);
  });

  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;

  const timer = setTimeout(() => {
    rejectCallback(new Error('Tiempo de espera agotado para iniciar sesión en el navegador.'));
  }, timeoutMs);

  try {
    if (onStatus) onStatus('Solicitando enlace de inicio de sesión a DeepSeek...');
    const init = await postPlatformJson(origin, 'auth_init', {
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      redirect_uri: redirectUri,
      locale: 'en_US',
      login_source: 'desktop',
    });

    const authorizeUrl = init?.authorize_url;
    const authorizeId = init?.authorize_id;
    if (!authorizeUrl || !authorizeId) {
      throw new Error('La plataforma de DeepSeek no devolvió authorize_url.');
    }

    if (onUrl) onUrl(authorizeUrl);
    openInBrowser(authorizeUrl);

    if (onStatus) onStatus('Esperando autorización en el navegador...');
    const code = await callbackPromise;

    if (onStatus) onStatus('Intercambiando código por token de sesión...');
    const exchanged = await postPlatformJson(origin, 'auth_exchange', {
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
      device_id: randomUUID(),
      device_model: `${os.platform()}-${os.arch()}`,
      os_version: `${os.platform()} ${os.release()}`,
    });

    const token = exchanged?.token;
    if (!token) {
      throw new Error('No se recibió un token de cuenta válido.');
    }

    const authRecord = {
      type: 'account',
      token,
      origin,
      user: exchanged?.user || null,
      loggedInAt: new Date().toISOString(),
    };
    saveAuth(authRecord);
    return authRecord;
  } finally {
    clearTimeout(timer);
    server.close();
  }
}
