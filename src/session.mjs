import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { SESSIONS_DIR, ensureDirs } from './config.mjs';
import { completeOnce } from './client.mjs';

export function createSessionId() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const suffix = randomBytes(4).toString('hex');
  return `ds-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${suffix}`;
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

export function exportSessionToMarkdown({
  sessionId,
  title,
  model,
  cwd,
  messages,
  stats,
  outputPath,
}) {
  const safeSlug = String(title || sessionId || 'deepseek-session')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'deepseek-session';

  const target = outputPath
    ? (path.isAbsolute(outputPath) ? outputPath : path.resolve(cwd || process.cwd(), outputPath))
    : path.join(cwd || process.cwd(), `${safeSlug}.md`);

  const finalPath = target.toLowerCase().endsWith('.md') ? target : `${target}.md`;

  const lines = [
    `# ${title || sessionId || 'DeepSeek Code CLI Session'}`,
    ``,
    `- **Session ID:** \`${sessionId}\``,
    `- **Model:** \`${model}\``,
    `- **Workspace:** \`${cwd}\``,
    `- **Exported:** ${new Date().toISOString()}`,
  ];

  if (stats) {
    lines.push(
      `- **Tokens:** prompt \`${stats.totalPromptTokens || 0}\` · cache hit \`${stats.totalCacheHitTokens || 0}\` · completion \`${stats.totalCompletionTokens || 0}\` · saved \`${stats.totalSavedTokens || 0}\``,
      `- **Estimated cost:** $${Number(stats.totalCostUsd || 0).toFixed(5)} USD`
    );
  }

  lines.push('', '---', '');

  const visible = (messages || []).filter((m) => m.role !== 'system');
  for (const m of visible) {
    if (m.role === 'user') {
      let content = '';
      if (typeof m.content === 'string') {
        content = m.content.trim();
      } else if (Array.isArray(m.content)) {
        const texts = m.content.filter((p) => p?.type === 'text' && p.text).map((p) => p.text.trim());
        const imgCount = m.content.filter((p) => p?.type === 'image_url').length;
        if (imgCount > 0) texts.push(`_[${imgCount} imagen${imgCount > 1 ? 'es' : ''} adjunta${imgCount > 1 ? 's' : ''}]_`);
        content = texts.join('\n\n');
      }
      if (m._isCompactionSummary || content.startsWith('<conversation_compaction_summary>')) {
        const clean = content.replace(/<\/?conversation_compaction_summary>/g, '').trim();
        lines.push('### Compaction Summary', '', clean, '', '---', '');
      } else {
        lines.push('## User', '', content, '');
      }
      continue;
    }

    if (m.role === 'assistant') {
      if (m._isCompactionSummary) continue;
      lines.push(`## DeepSeek (${model})`, '');
      if (typeof m.content === 'string' && m.content.trim()) {
        lines.push(m.content.trim(), '');
      }
      if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        lines.push('**Tools used:**');
        for (const tc of m.tool_calls) {
          const name = tc.function?.name || 'tool';
          let detail = '';
          try {
            const parsed = JSON.parse(tc.function?.arguments || '{}');
            detail = parsed.path || parsed.command || parsed.query || parsed.url || parsed.role || parsed.name || '';
          } catch {
            detail = '';
          }
          lines.push(detail ? `- \`${name}\`: \`${String(detail).slice(0, 120)}\`` : `- \`${name}\``);
        }
        lines.push('');
      }
    }
  }

  fs.mkdirSync(path.dirname(finalPath), { recursive: true });
  fs.writeFileSync(finalPath, lines.join('\n'), 'utf8');
  return finalPath;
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
