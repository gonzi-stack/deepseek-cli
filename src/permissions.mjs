/**
 * Motor de permisos granulares estilo Claude Code.
 *
 * Modos:
 * - default:            lectura/búsqueda permitidas; escritura/edición/comandos preguntan.
 * - acceptEdits:        lectura, búsqueda y ediciones permitidas; comandos preguntan.
 * - plan:               solo lectura y búsqueda (bloquea write_file, edit_file y run_command).
 * - bypassPermissions:  todo permitido sin preguntar (salvo reglas deny explícitas).
 */

export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'bypassPermissions'];

export const READ_ONLY_TOOLS = new Set([
  'read_file',
  'read_skill',
  'update_tasks',
  'list_dir',
  'search_text',
  'web_search',
  'web_fetch',
  'spawn_subagent',
]);

export const EDIT_TOOLS = new Set(['write_file', 'edit_file']);
export const SHELL_TOOLS = new Set(['run_command']);

export const DEFAULT_PERMISSIONS = {
  mode: 'default',
  allow: [],   // ej: ['read_file', 'run_command:npm test']
  deny: [      // bloqueos de seguridad por defecto
    'run_command:rm -rf /',
    'run_command:format ',
    'run_command:shutdown ',
    'run_command:mkfs',
    'run_command:dd if=',
    'run_command:rd /s /q',
    'run_command:remove-item -recurse -force',
  ],
};

function normalizeShellSegment(segment) {
  return String(segment || '')
    .replace(/["'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const SHELL_WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'nohup']);

function isDangerousRmRoot(segment) {
  const tokens = normalizeShellSegment(segment).split(' ').filter(Boolean);
  let idx = 0;
  // Saltar wrappers (sudo, env, command, doas, nohup) y asignaciones VAR=valor
  while (idx < tokens.length) {
    if (SHELL_WRAPPERS.has(tokens[idx]) || /^[a-z_][a-z0-9_]*=/.test(tokens[idx])) {
      idx++;
      continue;
    }
    break;
  }
  if (idx >= tokens.length || tokens[idx] !== 'rm') return false;
  let hasRecursive = false;
  let hasForce = false;
  const targets = [];
  for (let i = idx + 1; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === '--recursive') { hasRecursive = true; continue; }
    if (tok === '--force') { hasForce = true; continue; }
    if (tok.startsWith('-') && !tok.startsWith('--')) {
      if (tok.includes('r')) hasRecursive = true;
      if (tok.includes('f')) hasForce = true;
      continue;
    }
    targets.push(tok);
  }
  return hasRecursive && hasForce && targets.some((t) => t === '/' || t === '/*');
}

function matchesDenyCommandRule(rulePattern, rawCommand) {
  const normRule = normalizeShellSegment(rulePattern);
  if (!normRule) return false;
  const segments = String(rawCommand || '').split(/&&|\|\||[;|\r\n]/);
  for (const seg of segments) {
    const normSeg = normalizeShellSegment(seg);
    if (!normSeg) continue;
    if (normRule === 'rm -rf /' && isDangerousRmRoot(seg)) return true;
    if (normSeg.includes(normRule)) return true;
  }
  return false;
}

function matchesAllowSegment(pattern, segment) {
  const normSeg = String(segment || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const normPattern = String(pattern || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normSeg || !normPattern) return false;
  // Match exacto del segmento normalizado (evita ej. "find ." -> "find . -delete")
  return normSeg === normPattern;
}

const DANGEROUS_ALLOW_METACHARS = /(\$\(|`|>|<|(?<!&)&(?!&))/;

function isCommandAllowedByRules(allowList, rawCommand) {
  const raw = String(rawCommand || '').trim();
  if (!raw) return null;
  const fullNorm = raw.replace(/\s+/g, ' ').toLowerCase();

  // Regla global run_command o match exacto del comando completo
  for (const rule of allowList) {
    if (!rule || typeof rule !== 'string') continue;
    const trimmed = rule.trim();
    if (trimmed === 'run_command') return trimmed;
    if (trimmed.startsWith('run_command:')) {
      const pattern = trimmed.slice('run_command:'.length).trim();
      if (pattern && fullNorm === pattern.replace(/\s+/g, ' ').toLowerCase()) {
        return trimmed;
      }
    }
  }

  // Si contiene comentarios shell (#), sustitución ($( / `), & simple (background / cmd.exe),
  // o redirecciones (>, >>, <), nunca auto-aprobar por prefijo.
  if (/(^|\s)#/.test(raw) || DANGEROUS_ALLOW_METACHARS.test(raw)) return null;

  const segments = raw.split(/&&|\|\||[;|\r\n]/).map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) return null;

  const rulePatterns = allowList
    .filter((r) => typeof r === 'string' && r.trim().startsWith('run_command:'))
    .map((r) => ({ rule: r.trim(), pattern: r.trim().slice('run_command:'.length).trim() }))
    .filter((r) => r.pattern.length > 0);

  if (rulePatterns.length === 0) return null;

  let matchedRule = null;
  for (const seg of segments) {
    const found = rulePatterns.find((rp) => matchesAllowSegment(rp.pattern, seg));
    if (!found) return null;
    matchedRule = found.rule;
  }
  return matchedRule;
}

function matchesRule(rule, toolName, args, isDeny = false) {
  if (!rule || typeof rule !== 'string') return false;
  const trimmed = rule.trim();
  if (trimmed === toolName) return true;
  if (trimmed.startsWith(`${toolName}:`)) {
    const pattern = trimmed.slice(toolName.length + 1).trim();
    if (!pattern) return false;
    if (toolName === 'run_command' && args?.command) {
      if (isDeny) {
        return matchesDenyCommandRule(pattern, args.command);
      }
      return isCommandAllowedByRules([trimmed], args.command) !== null;
    }
    const haystack = String(args?.command || args?.path || args?.url || args?.query || '').toLowerCase();
    return haystack.includes(pattern.toLowerCase());
  }
  return false;
}

const INLINE_EVAL_PATTERNS = [
  /^node\s+(-e|--eval)\b/i,
  /^python3?\s+-c\b/i,
  /^(bash|sh)\s+-c\b/i,
  /^(powershell|pwsh)(\.exe)?\s+(-c|-command)\b/i,
  /^cmd(\.exe)?\s+\/c\b/i,
];

function isInlineEvalCommand(command) {
  const norm = String(command || '').trim().replace(/\s+/g, ' ');
  return INLINE_EVAL_PATTERNS.some((re) => re.test(norm));
}

/**
 * Evalúa si una herramienta debe ejecutarse automáticamente ('allow'),
 * pedir confirmación ('ask') o bloquearse ('deny').
 */
export function evaluatePermission(toolName, args, perms = DEFAULT_PERMISSIONS, context = {}) {
  const mode = PERMISSION_MODES.includes(perms?.mode) ? perms.mode : 'default';
  const allowList = Array.isArray(perms?.allow) ? perms.allow : [];
  const denyList = Array.isArray(perms?.deny) ? perms.deny : [];

  // 1. Reglas deny explícitas siempre ganan
  for (const rule of denyList) {
    if (matchesRule(rule, toolName, args, true)) {
      return { decision: 'deny', reason: `Bloqueado por regla de seguridad: "${rule}"` };
    }
  }

  // 2. Modo Plan: estrictamente solo lectura
  if (mode === 'plan' && !READ_ONLY_TOOLS.has(toolName)) {
    return {
      decision: 'deny',
      reason: 'Modo PLAN activo (solo lectura). Usa /plan off o /permissions default para editar.',
    };
  }

  // 3. Reglas allow explícitas del usuario
  if (toolName === 'run_command' && args?.command) {
    const allowedRule = isCommandAllowedByRules(allowList, args.command);
    if (allowedRule) {
      return { decision: 'allow', reason: `Permitido por regla "${allowedRule}"` };
    }
  } else {
    for (const rule of allowList) {
      if (matchesRule(rule, toolName, args)) {
        return { decision: 'allow', reason: `Permitido por regla "${rule}"` };
      }
    }
  }

  // 4. Lógica según el modo activo
  if (mode === 'bypassPermissions') {
    return { decision: 'allow', reason: 'Modo bypassPermissions activo' };
  }

  // web_fetch: pedir confirmación si el dominio no está aprobado o si incluye query string
  if (toolName === 'web_fetch') {
    let host = '';
    let hasQuery = false;
    try {
      const parsed = new URL(String(args?.url || ''));
      host = parsed.hostname.toLowerCase();
      hasQuery = parsed.search.length > 0;
    } catch {
      return { decision: 'ask', reason: 'URL de web_fetch inválida o requiere confirmación.' };
    }
    const approved = context?.approvedFetchDomains;
    const isApproved = approved instanceof Set && approved.has(host);
    if (!isApproved || hasQuery) {
      return {
        decision: 'ask',
        reason: hasQuery
          ? `web_fetch incluye parámetros de query hacia "${host}" (requiere confirmación).`
          : `web_fetch hacia dominio nuevo "${host}" (requiere confirmación).`,
      };
    }
    return { decision: 'allow', reason: `Dominio "${host}" aprobado en esta sesión.` };
  }

  if (READ_ONLY_TOOLS.has(toolName)) {
    return { decision: 'allow', reason: 'Herramienta de solo lectura' };
  }

  if (mode === 'acceptEdits' && EDIT_TOOLS.has(toolName)) {
    return { decision: 'allow', reason: 'Modo acceptEdits activo' };
  }

  return { decision: 'ask', reason: `La herramienta ${toolName} requiere confirmación.` };
}

export function addAllowRule(perms, toolName, args) {
  const next = {
    mode: perms.mode || 'default',
    allow: Array.isArray(perms.allow) ? [...perms.allow] : [],
    deny: Array.isArray(perms.deny) ? [...perms.deny] : [],
  };
  let rule = toolName;
  if (toolName === 'run_command' && args?.command) {
    const cleanCmd = String(args.command).trim().replace(/\s+/g, ' ');
    rule = `run_command:${cleanCmd}`;
  }
  if (!next.allow.includes(rule)) {
    next.allow.push(rule);
  }
  return { perms: next, rule };
}
