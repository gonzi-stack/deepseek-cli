import fs from 'node:fs';
import path from 'node:path';
import { SESSIONS_DIR, ensureDirs } from './config.mjs';
import { completeOnce } from './client.mjs';

export function createSessionId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `ds-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function saveSession(session) {
  ensureDirs();
  const file = path.join(SESSIONS_DIR, `${session.id}.json`);
  fs.writeFileSync(file, JSON.stringify(session, null, 2), 'utf8');
  return file;
}

export function loadSession(id) {
  const file = path.join(SESSIONS_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function generateSessionTitle({
  apiKey,
  auth,
  baseUrl,
  model,
  userText,
  assistantText,
}) {
  try {
    const res = await completeOnce({
      apiKey,
      auth,
      baseUrl,
      model,
      temperature: 0.2,
      maxTokens: 32,
      messages: [
        {
          role: 'system',
          content:
            'Genera un título MUY corto (3 a 6 palabras) para esta conversación de código, en el mismo idioma del usuario. Sin comillas, sin punto final, sin prefijos.',
        },
        {
          role: 'user',
          content: `Usuario: ${String(userText || '').slice(0, 400)}\nAsistente: ${String(assistantText || '').slice(0, 300)}`,
        },
      ],
    });
    const clean = (res.content || '')
      .replace(/["'`«»]/g, '')
      .replace(/\s+/g, ' ')
      .replace(/[.。]+$/, '')
      .trim()
      .slice(0, 60);
    return clean || null;
  } catch {
    return null;
  }
}

export function listSessions(limit = 12) {
  ensureDirs();
  const files = fs
    .readdirSync(SESSIONS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .slice(0, limit);

  return files.map((f) => {
    const id = f.slice(0, -5);
    try {
      const data = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), 'utf8'));
      const userMsg = (data.messages || []).find((m) => m.role === 'user');
      const preview = typeof userMsg?.content === 'string'
        ? userMsg.content.replace(/\s+/g, ' ').slice(0, 50)
        : '(sin mensajes)';
      return {
        id,
        title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null,
        model: data.model,
        updatedAt: data.updatedAt,
        messagesCount: (data.messages || []).length,
        preview,
      };
    } catch {
      return { id, title: null, model: '?', updatedAt: '', messagesCount: 0, preview: '(dañada)' };
    }
  });
}
