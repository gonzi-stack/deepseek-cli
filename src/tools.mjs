import fs from 'node:fs';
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
          query: { type: 'string', description: 'Texto o subcadena a buscar.' },
          path: { type: 'string', description: 'Directorio base (por defecto ".").' },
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

async function runWebFetch(rawUrl, maxOutputChars = 6000) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return { ok: false, output: `URL inválida: ${rawUrl}` };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, output: `Solo se permiten URLs http/https: ${rawUrl}` };
  }
  const res = await fetch(parsed.href, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; DeepSeekCLI/1.0)',
      Accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    return { ok: false, output: `Error al descargar ${parsed.href} (HTTP ${res.status}).` };
  }
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const body = await res.text();
  const text = ct.includes('html') ? stripHtmlToText(body) : body.trim();
  const header = `URL: ${parsed.href} (${res.status})\n\n`;
  return { ok: true, output: truncateToolOutput(header + text, maxOutputChars).text };
}

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.venv', '__pycache__']);

function resolvePath(cwd, p) {
  return path.isAbsolute(p) ? p : path.resolve(cwd, p || '.');
}

function searchRecursive(dir, query, results, limit = 50) {
  if (results.length >= limit) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const needle = query.toLowerCase();
  for (const entry of entries) {
    if (results.length >= limit) return;
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      searchRecursive(path.join(dir, entry.name), query, results, limit);
    } else if (entry.isFile()) {
      const full = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(full);
        if (stat.size > 512 * 1024) continue;
        const text = fs.readFileSync(full, 'utf8');
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needle)) {
            results.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
            if (results.length >= limit) return;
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
      const full = resolvePath(cwd, args.path);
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
      const full = resolvePath(cwd, args.path);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, String(args.content ?? ''), 'utf8');
      return { ok: true, output: `Archivo escrito correctamente: ${full} (${String(args.content ?? '').length} chars)` };
    }

    if (name === 'edit_file') {
      const full = resolvePath(cwd, args.path);
      if (!fs.existsSync(full)) return { ok: false, output: `Archivo no encontrado: ${full}` };
      const content = fs.readFileSync(full, 'utf8');
      const target = String(args.target ?? '');
      if (!content.includes(target)) {
        return { ok: false, output: `No se encontró el texto exacto (target) en ${full}.` };
      }
      const updated = content.replace(target, String(args.replacement ?? ''));
      fs.writeFileSync(full, updated, 'utf8');
      return { ok: true, output: `Archivo editado correctamente: ${full}` };
    }

    if (name === 'list_dir') {
      const full = resolvePath(cwd, args.path || '.');
      if (!fs.existsSync(full)) return { ok: false, output: `Directorio no encontrado: ${full}` };
      const entries = fs.readdirSync(full, { withFileTypes: true });
      const lines = entries.map((e) => (e.isDirectory() ? `[DIR]  ${e.name}` : `[FILE] ${e.name}`));
      return { ok: true, output: truncateToolOutput(lines.join('\n') || '(directorio vacío)', maxOutputChars).text };
    }

    if (name === 'search_text') {
      const base = resolvePath(cwd, args.path || '.');
      const results = [];
      searchRecursive(base, String(args.query || ''), results, 50);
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
