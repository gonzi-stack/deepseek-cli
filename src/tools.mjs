import fs from 'node:fs';
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import { exec } from 'node:child_process';
import { truncateToolOutput } from './tokens.mjs';
import { loadSkillBody } from './skills.mjs';

export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Lee un archivo de texto con rango de líneas opcional para ahorrar tokens.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Ruta relativa o absoluta del archivo.' },
          startLine: { type: 'number', description: 'Línea inicial (1-indexada).' },
          endLine: { type: 'number', description: 'Línea final (inclusive).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Crea o sobrescribe un archivo con el contenido indicado.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Ruta del archivo.' },
          content: { type: 'string', description: 'Contenido completo del archivo.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Reemplaza un bloque exacto de texto en un archivo existente.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Ruta del archivo.' },
          target: { type: 'string', description: 'Texto exacto a reemplazar.' },
          replacement: { type: 'string', description: 'Nuevo texto.' },
          replace_all: { type: 'boolean', description: 'Reemplazar todas las ocurrencias exactas (por defecto false).' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Lista archivos y carpetas en un directorio.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directorio (por defecto ".").' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_text',
      description: 'Busca una cadena de texto en archivos del proyecto (ignora node_modules y .git).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Texto o expresión regular a buscar.' },
          path: { type: 'string', description: 'Directorio base (por defecto ".").' },
          regex: { type: 'boolean', description: 'Interpretar query como expresión regular (por defecto false).' },
          caseSensitive: { type: 'boolean', description: 'Sensible a mayúsculas/minúsculas (por defecto false).' },
          ext: { type: 'string', description: 'Filtrar por extensión (ej. ".mjs", ".py").' },
          maxPerFile: { type: 'number', description: 'Máximo de coincidencias por archivo (por defecto 10).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Ejecuta un comando de terminal en el directorio de trabajo actual.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Comando a ejecutar.' },
        },
        required: ['command'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Busca información actualizada en la web y devuelve resultados compactos (título, URL y extracto).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Consulta de búsqueda web.' },
          maxResults: { type: 'number', description: 'Número máximo de resultados (por defecto 5, máx 10).' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description: 'Descarga una URL pública (HTTP/HTTPS) y extrae su texto limpio para lectura rápida.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'URL completa (https://...).' },
        },
        required: ['url'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_skill',
      description: 'Carga el cuerpo completo de una skill listada en <available_skills>. Úsala solo cuando la tarea la necesite.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Nombre exacto de la skill (ej. deepseek-debug).' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_tasks',
      description: 'Crea o actualiza el checklist en vivo de tareas largas (3+ pasos). En la primera llamada destaca los requisitos clave pedidos por el usuario; llámala en paralelo con tus tools reales para ahorrar tokens.',
      parameters: {
        type: 'object',
        properties: {
          requirements: {
            type: 'array',
            items: { type: 'string' },
            description: 'Opcional (en la llamada inicial): lista corta de requisitos clave pedidos por el usuario.',
          },
          tasks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Título corto (3-7 palabras).' },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'done', 'failed'],
                },
              },
              required: ['title', 'status'],
            },
            description: 'Lista completa ordenada de pasos (2 a 10).',
          },
        },
        required: ['tasks'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'spawn_subagent',
      description: 'Lanza un subagente DeepSeek aislado de solo lectura para investigar código o la web sin llenar el contexto principal. Devuelve un resumen conciso.',
      parameters: {
        type: 'object',
        properties: {
          role: { type: 'string', description: 'Rol corto del subagente (ej. "Investigador", "Auditor").' },
          task: { type: 'string', description: 'Instrucción clara y acotada para el subagente.' },
        },
        required: ['task'],
      },
    },
  },
];

function stripHtmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeDuckDuckGoUrl(rawHref) {
  try {
    const u = new URL(rawHref.startsWith('//') ? `https:${rawHref}` : rawHref);
    const uddg = u.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    return u.href;
  } catch {
    return rawHref;
  }
}

async function runWebSearch(query, maxResults = 5) {
  const limit = Math.max(1, Math.min(10, Number(maxResults) || 5));
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) DeepSeekCLI/1.0',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    return { ok: false, output: `Error en búsqueda web (HTTP ${res.status}).` };
  }
  const html = await res.text();
  const results = [];
  const blockRe = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>/gi;

  const links = [];
  let m;
  while ((m = blockRe.exec(html)) !== null && links.length < limit) {
    links.push({
      url: decodeDuckDuckGoUrl(m[1]),
      title: stripHtmlToText(m[2]),
    });
  }

  const snippets = [];
  while ((m = snippetRe.exec(html)) !== null && snippets.length < limit) {
    snippets.push(stripHtmlToText(m[1] || m[2] || ''));
  }

  for (let i = 0; i < links.length; i++) {
    const sn = snippets[i] ? `\n   ${snippets[i]}` : '';
    results.push(`${i + 1}. ${links[i].title}\n   ${links[i].url}${sn}`);
  }

  if (results.length === 0) {
    return { ok: true, output: `No se encontraron resultados web para "${query}".` };
  }
  return { ok: true, output: results.join('\n\n') };
}

export function isBlockedIp(ip) {
  if (!ip) return true;
  let normalized = String(ip).trim().toLowerCase();
  // Desenvolver IPv4-mapped IPv6 en decimal (::ffff:127.0.0.1) o hex (::ffff:7f00:1)
  if (normalized.startsWith('::ffff:')) {
    const rest = normalized.slice(7);
    if (net.isIP(rest) === 4) {
      normalized = rest;
    } else {
      const hexParts = rest.split(':');
      if (hexParts.length === 2 && hexParts.every((h) => /^[0-9a-f]{1,4}$/.test(h))) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        normalized = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      } else {
        return true;
      }
    }
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true;                          // 0.0.0.0/8
    if (a === 10) return true;                         // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT / metadata)
    if (a === 127) return true;                        // 127.0.0.0/8
    if (a === 169 && b === 254) return true;           // 169.254.0.0/16 (cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true;  // 172.16.0.0/12
    if (a === 192 && b === 168) return true;           // 192.168.0.0/16
    return false;
  }
  if (version === 6) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7
    if (/^fe[89ab]/.test(normalized)) return true;                              // fe80::/10
    return false;
  }
  // IP inválida o no reconocida: bloquear por defecto
  return true;
}

export async function validateSafeUrl(rawUrl, { resolveDns = true } = {}) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return { ok: false, error: `URL inválida: ${rawUrl}` };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: `Solo se permiten URLs http/https: ${rawUrl}` };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost')) {
    return { ok: false, error: `Host bloqueado por protección SSRF: ${parsed.hostname}` };
  }
  if (net.isIP(host) && isBlockedIp(host)) {
    return { ok: false, error: `IP privada/reservada bloqueada por protección SSRF: ${host}` };
  }
  if (resolveDns && !net.isIP(host)) {
    try {
      const addrs = await dns.promises.lookup(host, { all: true });
      for (const entry of addrs) {
        if (isBlockedIp(entry.address)) {
          return { ok: false, error: `Host "${host}" resuelve a IP privada/bloqueada (${entry.address}).` };
        }
      }
    } catch {
      return { ok: false, error: `No se pudo resolver el host: ${host}` };
    }
  }
  return { ok: true, url: parsed };
}

export async function runWebFetch(rawUrl, maxOutputChars = 6000, { maxRedirects = 5 } = {}) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await validateSafeUrl(currentUrl, { resolveDns: true });
    if (!check.ok) {
      return { ok: false, output: check.error };
    }
    const res = await fetch(check.url.href, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; DeepSeekCLI/1.0)',
        Accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {});
      const loc = res.headers.get('location');
      if (!loc) {
        return { ok: false, output: `Redirección sin cabecera Location (${res.status}).` };
      }
      currentUrl = new URL(loc, check.url).href;
      continue;
    }

    if (!res.ok) {
      return { ok: false, output: `Error al descargar ${check.url.href} (HTTP ${res.status}).` };
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const body = await res.text();
    const text = ct.includes('html') ? stripHtmlToText(body) : body.trim();
    const header = `URL: ${check.url.href} (${res.status})\n\n`;
    return { ok: true, output: truncateToolOutput(header + text, maxOutputChars).text };
  }
  return { ok: false, output: `Demasiadas redirecciones al descargar ${rawUrl}.` };
}

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', '__pycache__']);

function realpathNearest(targetPath, depth = 0) {
  if (depth > 16) return path.resolve(targetPath);
  let cur = path.resolve(targetPath);
  const tail = [];
  while (true) {
    let stat = null;
    try {
      stat = fs.lstatSync(cur);
    } catch {
      stat = null;
    }
    if (stat) {
      if (stat.isSymbolicLink()) {
        try {
          const linkTarget = fs.readlinkSync(cur);
          const resolvedLink = path.isAbsolute(linkTarget)
            ? linkTarget
            : path.resolve(path.dirname(cur), linkTarget);
          return realpathNearest(path.join(resolvedLink, ...tail), depth + 1);
        } catch {
          return path.resolve(targetPath);
        }
      }
      break;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  try {
    const realBase = fs.realpathSync(cur);
    return path.join(realBase, ...tail);
  } catch {
    return path.resolve(targetPath);
  }
}

export function resolveSafePath(cwd, p) {
  const realCwd = fs.realpathSync(path.resolve(cwd));
  const candidate = path.isAbsolute(p || '.')
    ? path.resolve(p)
    : path.resolve(cwd, p || '.');
  const realTarget = realpathNearest(candidate);
  const rel = path.relative(realCwd, realTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Acceso denegado fuera del workspace (${realCwd}): ${p}`);
  }
  return realTarget;
}

function findClosestLines(content, target, count = 3) {
  const targetFirst = String(target || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '';
  if (!targetFirst) return [];
  const tTokens = new Set(targetFirst.toLowerCase().split(/[^a-z0-9_]+/).filter((t) => t.length >= 2));
  const lines = content.split(/\r?\n/);
  const scored = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    let score = 0;
    const low = trimmed.toLowerCase();
    if (low.includes(targetFirst.toLowerCase())) score += 10;
    const lTokens = low.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2);
    for (const tok of lTokens) {
      if (tTokens.has(tok)) score += 1;
    }
    if (score > 0) scored.push({ line: i + 1, text: trimmed.slice(0, 120), score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count);
}

function searchRecursive(dir, matcher, results, { limit = 50, ext = '', maxPerFile = 10 } = {}) {
  if (results.length >= limit) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const normalizedExt = ext ? (ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`) : '';
  for (const entry of entries) {
    if (results.length >= limit) return;
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      searchRecursive(path.join(dir, entry.name), matcher, results, { limit, ext: normalizedExt, maxPerFile });
    } else if (entry.isFile()) {
      if (normalizedExt && path.extname(entry.name).toLowerCase() !== normalizedExt) continue;
      const full = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(full);
        if (stat.size > 512 * 1024) continue;
        const text = fs.readFileSync(full, 'utf8');
        const lines = text.split(/\r?\n/);
        let fileHits = 0;
        for (let i = 0; i < lines.length; i++) {
          if (matcher(lines[i])) {
            results.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
            fileHits++;
            if (results.length >= limit || fileHits >= maxPerFile) break;
          }
        }
      } catch {
        // Ignorar archivos binarios o ilegibles
      }
    }
  }
}

export async function executeTool(name, args, cwd, maxOutputChars = 6000, disabledSkills = []) {
  try {
    if (name === 'read_file') {
      const full = resolveSafePath(cwd, args.path);
      if (!fs.existsSync(full)) return { ok: false, output: `Archivo no encontrado: ${full}` };
      const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
      const start = Math.max(1, Number(args.startLine) || 1);
      const end = Math.min(lines.length, Number(args.endLine) || lines.length);
      const numbered = [];
      for (let i = start; i <= end; i++) {
        numbered.push(`${i}: ${lines[i - 1]}`);
      }
      const raw = `Archivo: ${full} (líneas ${start}-${end} de ${lines.length})\n` + numbered.join('\n');
      return { ok: true, output: truncateToolOutput(raw, maxOutputChars).text };
    }

    if (name === 'write_file') {
      const full = resolveSafePath(cwd, args.path);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, String(args.content ?? ''), 'utf8');
      return { ok: true, output: `Archivo escrito correctamente: ${full} (${String(args.content ?? '').length} chars)` };
    }

    if (name === 'edit_file') {
      const full = resolveSafePath(cwd, args.path);
      if (!fs.existsSync(full)) return { ok: false, output: `Archivo no encontrado: ${full}` };
      const content = fs.readFileSync(full, 'utf8');
      const target = String(args.target ?? '');
      const replacement = String(args.replacement ?? '');
      const replaceAll = Boolean(args.replace_all);

      if (!target) {
        return { ok: false, output: 'El campo target no puede estar vacío.' };
      }

      // Contar ocurrencias exactas sin regex
      let occurrences = 0;
      let searchFrom = 0;
      while (true) {
        const idx = content.indexOf(target, searchFrom);
        if (idx === -1) break;
        occurrences++;
        searchFrom = idx + target.length;
      }

      if (occurrences === 0) {
        const suggestions = findClosestLines(content, target, 3);
        const hint = suggestions.length > 0
          ? `\nLíneas similares:\n${suggestions.map((s) => `  ${s.line}: ${s.text}`).join('\n')}`
          : '';
        return { ok: false, output: `No se encontró el texto exacto (target) en ${full}.${hint}` };
      }

      if (occurrences > 1 && !replaceAll) {
        return {
          ok: false,
          output: `Se encontraron ${occurrences} ocurrencias exactas de target en ${full}. Agrega más contexto o usa replace_all: true.`,
        };
      }

      // Usar función replacer para preservar literalmente $&, $`, $' y $$
      const updated = replaceAll
        ? content.replaceAll(target, () => replacement)
        : content.replace(target, () => replacement);
      fs.writeFileSync(full, updated, 'utf8');
      return {
        ok: true,
        output: `Archivo editado correctamente: ${full} (${replaceAll ? occurrences : 1} reemplazo${replaceAll && occurrences > 1 ? 's' : ''})`,
      };
    }

    if (name === 'list_dir') {
      const full = resolveSafePath(cwd, args.path || '.');
      if (!fs.existsSync(full)) return { ok: false, output: `Directorio no encontrado: ${full}` };
      const entries = fs.readdirSync(full, { withFileTypes: true });
      const lines = entries.map((e) => (e.isDirectory() ? `[DIR]  ${e.name}` : `[FILE] ${e.name}`));
      return { ok: true, output: truncateToolOutput(lines.join('\n') || '(directorio vacío)', maxOutputChars).text };
    }

    if (name === 'search_text') {
      const base = resolveSafePath(cwd, args.path || '.');
      const rawQuery = String(args.query || '');
      const caseSensitive = Boolean(args.caseSensitive);
      const useRegex = Boolean(args.regex);
      const maxPerFile = Math.max(1, Math.min(50, Number(args.maxPerFile) || 10));
      let matcher;
      if (useRegex) {
        let re;
        try {
          re = new RegExp(rawQuery, caseSensitive ? '' : 'i');
        } catch (err) {
          return { ok: false, output: `Regex inválida "${rawQuery}": ${err?.message || err}` };
        }
        matcher = (line) => re.test(line);
      } else {
        const needle = caseSensitive ? rawQuery : rawQuery.toLowerCase();
        matcher = (line) => (caseSensitive ? line : line.toLowerCase()).includes(needle);
      }
      const results = [];
      searchRecursive(base, matcher, results, { limit: 50, ext: args.ext || '', maxPerFile });
      return {
        ok: true,
        output: results.length > 0 ? results.join('\n') : `Sin coincidencias para "${args.query}"`,
      };
    }

    if (name === 'run_command') {
      const cmd = String(args.command || '');
      const result = await new Promise((resolve) => {
        exec(cmd, { cwd, timeout: 60000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
          const out = [stdout, stderr].filter(Boolean).join('\n').trim();
          if (err) {
            resolve({ ok: false, output: `Exit ${err.code ?? 1}:\n${out || err.message}` });
          } else {
            resolve({ ok: true, output: out || '(comando finalizado sin salida)' });
          }
        });
      });
      return { ok: result.ok, output: truncateToolOutput(result.output, maxOutputChars).text };
    }

    if (name === 'read_skill') {
      const skillRes = loadSkillBody(args.name, cwd, disabledSkills);
      return { ok: skillRes.ok, output: truncateToolOutput(skillRes.output, maxOutputChars).text };
    }

    if (name === 'web_search') {
      const searchRes = await runWebSearch(String(args.query || ''), args.maxResults);
      return { ok: searchRes.ok, output: truncateToolOutput(searchRes.output, maxOutputChars).text };
    }

    if (name === 'web_fetch') {
      return await runWebFetch(args.url, maxOutputChars);
    }

    return { ok: false, output: `Herramienta desconocida: ${name}` };
  } catch (err) {
    return { ok: false, output: `Error ejecutando ${name}: ${err?.message || err}` };
  }
}
