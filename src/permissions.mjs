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
  ],
};

function matchesRule(rule, toolName, args) {
  if (!rule || typeof rule !== 'string') return false;
  const trimmed = rule.trim();
  if (trimmed === toolName) return true;
  if (trimmed.startsWith(`${toolName}:`)) {
    const pattern = trimmed.slice(toolName.length + 1).trim().toLowerCase();
    const haystack = String(args?.command || args?.path || args?.url || args?.query || '').toLowerCase();
    return pattern.length > 0 && haystack.includes(pattern);
  }
  return false;
}

/**
 * Evalúa si una herramienta debe ejecutarse automáticamente ('allow'),
 * pedir confirmación ('ask') o bloquearse ('deny').
 */
export function evaluatePermission(toolName, args, perms = DEFAULT_PERMISSIONS) {
  const mode = PERMISSION_MODES.includes(perms?.mode) ? perms.mode : 'default';
  const allowList = Array.isArray(perms?.allow) ? perms.allow : [];
  const denyList = Array.isArray(perms?.deny) ? perms.deny : [];

  // 1. Reglas deny explícitas siempre ganan
  for (const rule of denyList) {
    if (matchesRule(rule, toolName, args)) {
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
  for (const rule of allowList) {
    if (matchesRule(rule, toolName, args)) {
      return { decision: 'allow', reason: `Permitido por regla "${rule}"` };
    }
  }

  // 4. Lógica según el modo activo
  if (mode === 'bypassPermissions') {
    return { decision: 'allow', reason: 'Modo bypassPermissions activo' };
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
  const rule =
    toolName === 'run_command' && args?.command
      ? `run_command:${String(args.command).trim().split(/\s+/).slice(0, 2).join(' ')}`
      : toolName;
  if (!next.allow.includes(rule)) {
    next.allow.push(rule);
  }
  return { perms: next, rule };
}
