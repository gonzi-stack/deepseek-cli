import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USER_SKILLS_DIR, ensureDirs } from './config.mjs';
import { estimateTokens } from './tokens.mjs';

const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Carga progresiva de Skills (estilo AGENTS.md / Claude Code).
 * - Las skills de fábrica (CLI_ROOT/.agents/skills) son internas y NUNCA se muestran en /skill ni /skills.
 * - Las skills del usuario viven en ~/.deepseek-cli/skills/<slug>/SKILL.md.
 * - En el system prompt solo se inyecta `name` y `description` (ahorro masivo de tokens).
 * - El cuerpo completo del SKILL.md se carga únicamente bajo demanda con `read_skill`.
 */

export function parseFrontmatter(content) {
  const m = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/.exec(content || '');
  if (!m) return { name: '', description: '', body: String(content || '').trim() };
  const meta = m[1];
  const body = (m[2] || '').trim();
  const nameMatch = /^name:\s*(.+)$/m.exec(meta);
  const descMatch = /^description:\s*(.+)$/m.exec(meta);
  return {
    name: nameMatch ? nameMatch[1].trim().replace(/^["']|["']$/g, '') : '',
    description: descMatch ? descMatch[1].trim().replace(/^["']|["']$/g, '') : '',
    body,
  };
}

export function slugifySkillName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function formatSkillFile({ name, description, body }) {
  const safeName = String(name || '').trim();
  const safeDesc = String(description || '').replace(/\r?\n/g, ' ').trim();
  const safeBody = String(body || '').trim();
  return [
    '---',
    `name: ${safeName}`,
    `description: ${safeDesc}`,
    '---',
    '',
    safeBody,
    '',
  ].join('\n');
}

function scanSkillsDir(dir, map, source = 'builtin') {
  if (!fs.existsSync(dir)) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillDir = path.join(dir, entry.name);
    const skillPath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;
    try {
      const raw = fs.readFileSync(skillPath, 'utf8');
      const parsed = parseFrontmatter(raw);
      const name = parsed.name || entry.name;
      const description = parsed.description || 'Skill personalizada.';
      map.set(name, {
        name,
        slug: entry.name,
        description,
        body: parsed.body,
        path: skillPath,
        dir: skillDir,
        source,
      });
    } catch {
      // Ignorar skill ilegible
    }
  }
}

/**
 * Lista EXCLUSIVAMENTE las skills propias del usuario (~/.deepseek-cli/skills/).
 * Nunca expone skills internas/de fábrica del CLI.
 */
export function listUserSkills(disabledSkills = []) {
  ensureDirs();
  const disabledSet = new Set(Array.isArray(disabledSkills) ? disabledSkills : []);
  const map = new Map();
  scanSkillsDir(USER_SKILLS_DIR, map, 'user');
  return Array.from(map.values())
    .map((s) => {
      const enabled = !disabledSet.has(s.name);
      const catalogTokens = estimateTokens(`- ${s.name}: ${s.description}`);
      const bodyTokens = estimateTokens(s.body);
      return {
        name: s.name,
        slug: s.slug,
        description: s.description,
        body: s.body,
        path: s.path,
        dir: s.dir,
        enabled,
        catalogTokens,
        bodyTokens,
        totalTokens: catalogTokens + bodyTokens,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getUserSkillsTokenSummary(skills) {
  const list = Array.isArray(skills) ? skills : [];
  const enabled = list.filter((s) => s.enabled);
  const catalogTokens = enabled.reduce((acc, s) => acc + (s.catalogTokens || 0), 0);
  const bodyTokens = enabled.reduce((acc, s) => acc + (s.bodyTokens || 0), 0);
  return {
    totalCount: list.length,
    enabledCount: enabled.length,
    disabledCount: list.length - enabled.length,
    catalogTokens,
    bodyTokens,
    totalTokens: catalogTokens + bodyTokens,
  };
}

export function createUserSkill({ name, description, body }) {
  ensureDirs();
  const slug = slugifySkillName(name);
  if (!slug) {
    return { ok: false, error: 'Nombre de skill inválido.' };
  }
  const cleanName = String(name || slug).trim();
  const cleanDesc = String(description || '').trim();
  const cleanBody = String(body || '').trim();
  if (!cleanDesc) {
    return { ok: false, error: 'La descripción es obligatoria.' };
  }
  if (!cleanBody) {
    return { ok: false, error: 'El contenido de la skill no puede estar vacío.' };
  }
  const skillDir = path.join(USER_SKILLS_DIR, slug);
  const skillPath = path.join(skillDir, 'SKILL.md');
  if (fs.existsSync(skillPath)) {
    return { ok: false, error: `Ya existe una skill con el nombre "${slug}". Usa /skill editar para modificarla.` };
  }
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(skillPath, formatSkillFile({ name: cleanName, description: cleanDesc, body: cleanBody }), 'utf8');
  return { ok: true, name: cleanName, slug, path: skillPath };
}

export function importUserSkillFromFile(filePath) {
  ensureDirs();
  const cleaned = String(filePath || '').trim().replace(/^["']|["']$/g, '');
  if (!cleaned) return { ok: false, error: 'Ruta de archivo vacía.' };
  const abs = path.resolve(cleaned);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { ok: false, error: `Archivo no encontrado: ${abs}` };
  }
  const raw = fs.readFileSync(abs, 'utf8');
  const parsed = parseFrontmatter(raw);
  const fallbackName = path.basename(abs, path.extname(abs)).toLowerCase() === 'skill'
    ? path.basename(path.dirname(abs))
    : path.basename(abs, path.extname(abs));
  const name = parsed.name || fallbackName;
  const description = parsed.description || `Imported skill (${name}).`;
  const body = parsed.body;
  return createUserSkill({ name, description, body });
}

export function updateUserSkill({ name, description, body }) {
  const skills = listUserSkills();
  const found = skills.find((s) => s.name === name || s.slug === name);
  if (!found) {
    return { ok: false, error: `Skill de usuario "${name}" no encontrada.` };
  }
  const nextDesc = description !== undefined ? String(description).trim() : found.description;
  const nextBody = body !== undefined ? String(body).trim() : found.body;
  if (!nextDesc) return { ok: false, error: 'La descripción no puede estar vacía.' };
  if (!nextBody) return { ok: false, error: 'El contenido no puede estar vacío.' };
  fs.writeFileSync(
    found.path,
    formatSkillFile({ name: found.name, description: nextDesc, body: nextBody }),
    'utf8'
  );
  return { ok: true, name: found.name, slug: found.slug, path: found.path };
}

export function deleteUserSkill(name) {
  const skills = listUserSkills();
  const found = skills.find((s) => s.name === name || s.slug === name);
  if (!found) {
    return { ok: false, error: `Skill de usuario "${name}" no encontrada.` };
  }
  fs.rmSync(found.dir, { recursive: true, force: true });
  return { ok: true, name: found.name, slug: found.slug };
}

/**
 * Lista todas las skills ACTIVAS para el modelo:
 * 1) Builtin internas (ocultas al usuario)
 * 2) Locales del repo actual (si cwd !== CLI_ROOT)
 * 3) Skills del usuario HABILITADAS únicamente
 */
export function listSkills(cwd = process.cwd(), disabledSkills = []) {
  const disabledSet = new Set(Array.isArray(disabledSkills) ? disabledSkills : []);
  const map = new Map();
  // 1. Skills internas del CLI
  scanSkillsDir(path.join(CLI_ROOT, '.agents', 'skills'), map, 'builtin');
  // 2. Skills locales del repo actual
  if (path.resolve(cwd) !== CLI_ROOT) {
    scanSkillsDir(path.join(cwd, '.agents', 'skills'), map, 'project');
  }
  // 3. Skills del usuario (solo si están habilitadas)
  const userMap = new Map();
  scanSkillsDir(USER_SKILLS_DIR, userMap, 'user');
  for (const [name, s] of userMap.entries()) {
    if (!disabledSet.has(name)) {
      map.set(name, s);
    }
  }
  return Array.from(map.values())
    .map(({ name, description, path: p, source }) => ({ name, description, path: p, source }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function formatSkillsCatalog(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return '';
  const lines = skills.map((s) => `- ${s.name}: ${s.description}`);
  return [
    `<available_skills>`,
    `Carga una skill solo cuando la tarea la necesite usando la herramienta read_skill(name). Un cambio trivial no necesita ninguna.`,
    ...lines,
    `</available_skills>`,
  ].join('\n');
}

export function loadSkillBody(name, cwd = process.cwd(), disabledSkills = []) {
  const key = String(name || '').trim();
  if (!key) return { ok: false, output: 'Debes indicar el nombre de la skill.' };
  const skills = listSkills(cwd, disabledSkills);
  const found = skills.find((s) => s.name === key);
  if (!found) {
    return { ok: false, output: `Skill "${key}" no encontrada o deshabilitada.` };
  }
  try {
    const raw = fs.readFileSync(found.path, 'utf8');
    const parsed = parseFrontmatter(raw);
    return {
      ok: true,
      name: found.name,
      output: `<skill name="${found.name}">\n${parsed.body}\n</skill>`,
    };
  } catch (err) {
    return { ok: false, output: `Error leyendo skill "${key}": ${err?.message || err}` };
  }
}
