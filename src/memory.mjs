import fs from 'node:fs';
import path from 'node:path';

/**
 * Carga automáticamente la memoria del proyecto estilo Claude Code.
 * Orden de prioridad: DEEPSEEK.md -> AGENTS.md -> CLAUDE.md
 */
const MEMORY_FILES = ['DEEPSEEK.md', 'AGENTS.md', 'CLAUDE.md'];
const MAX_MEMORY_CHARS = 8000;

export function loadProjectMemory(cwd = process.cwd()) {
  const loaded = [];
  for (const name of MEMORY_FILES) {
    const full = path.join(cwd, name);
    if (!fs.existsSync(full)) continue;
    try {
      let content = fs.readFileSync(full, 'utf8').trim();
      if (!content) continue;
      if (content.length > MAX_MEMORY_CHARS) {
        content = content.slice(0, MAX_MEMORY_CHARS) + '\n... [truncado por Token Saver]';
      }
      loaded.push({ name, path: full, content });
      // Tomamos el primero encontrado (prioridad DEEPSEEK.md > AGENTS.md > CLAUDE.md)
      break;
    } catch {
      // Ignorar errores de lectura
    }
  }
  return loaded;
}

export function formatMemoryForPrompt(memoryEntries) {
  if (!Array.isArray(memoryEntries) || memoryEntries.length === 0) return '';
  return memoryEntries
    .map((m) => `<project_memory file="${m.name}">\n${m.content}\n</project_memory>`)
    .join('\n\n');
}

export function initProjectMemoryFile(cwd = process.cwd()) {
  const target = path.join(cwd, 'DEEPSEEK.md');
  if (fs.existsSync(target)) {
    return { created: false, path: target, reason: 'Ya existe DEEPSEEK.md en este directorio.' };
  }

  const pkgPath = path.join(cwd, 'package.json');
  let projectName = path.basename(cwd);
  let scriptsHint = '';
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.name) projectName = pkg.name;
      if (pkg.scripts && typeof pkg.scripts === 'object') {
        scriptsHint = Object.entries(pkg.scripts)
          .slice(0, 6)
          .map(([k, v]) => `- \`npm run ${k}\`: \`${v}\``)
          .join('\n');
      }
    } catch {
      // Ignorar JSON inválido
    }
  }

  const template = [
    `# ${projectName} — Guía para DeepSeek Code CLI`,
    ``,
    `## Resumen`,
    `Describe brevemente qué hace este proyecto y su stack principal.`,
    ``,
    `## Comandos`,
    scriptsHint || `- Agrega aquí tus comandos de build, test y lint.`,
    ``,
    `## Convenciones`,
    `- Mantén los cambios mínimos y enfocados en la tarea.`,
    `- Prefiere editar archivos existentes antes de crear nuevos.`,
    `- Verifica con tests o checks antes de dar una tarea por terminada.`,
    ``,
  ].join('\n');

  fs.writeFileSync(target, template, 'utf8');
  return { created: true, path: target };
}
