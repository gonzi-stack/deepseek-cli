import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_MODEL, assertDeepSeekModel } from './models.mjs';
import { DEFAULT_PERMISSIONS } from './permissions.mjs';

export const CONFIG_DIR = path.join(os.homedir(), '.deepseek-cli');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
export const SESSIONS_DIR = path.join(CONFIG_DIR, 'sessions');
export const USER_SKILLS_DIR = path.join(CONFIG_DIR, 'skills');
export const PLANS_DIR = path.join(CONFIG_DIR, 'plans');

export const DEFAULT_CONFIG = {
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: DEFAULT_MODEL,
  language: 'en',         // 'en' (default) | 'es' (solo elementos fijos de UI)
  reasoningEffort: 'low', // 'low' | 'high' | 'max' (auto 'max' en /goal)
  autoApproveTools: false,
  workspaces: [],         // rutas de workspaces recientes/guardados
  disabledSkills: [],     // nombres de skills del usuario deshabilitadas
  permissions: {
    ...DEFAULT_PERMISSIONS,
    allow: [...DEFAULT_PERMISSIONS.allow],
    deny: [...DEFAULT_PERMISSIONS.deny],
  },
  compaction: {
    auto: true,
    background: true,
    buffer: '20%',       // Compacta cuando el contexto supera el 80% (estilo OpenCode)
    keepTokens: 15000,   // Tokens recientes que se conservan literales (estilo OpenCode)
  },
  tokenSaver: {
    enabled: true,
    mode: 'balanced',    // 'off' | 'balanced' | 'aggressive'
    maxToolOutputChars: 6000,
    pruneOldToolResultsAfterTurns: 4,
    deduplicateFileReads: true,
  },
};

function loadDotEnv(cwd) {
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

export function ensureDirs() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  fs.mkdirSync(USER_SKILLS_DIR, { recursive: true });
  fs.mkdirSync(PLANS_DIR, { recursive: true });
}

export function loadConfig(cwd = process.cwd()) {
  ensureDirs();
  let fileCfg = {};
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch {
      fileCfg = {};
    }
  }
  const dotEnv = loadDotEnv(cwd);

  const merged = {
    ...DEFAULT_CONFIG,
    ...fileCfg,
    permissions: {
      ...DEFAULT_CONFIG.permissions,
      ...(fileCfg.permissions || {}),
      allow: Array.isArray(fileCfg.permissions?.allow) ? fileCfg.permissions.allow : [...DEFAULT_CONFIG.permissions.allow],
      deny: Array.isArray(fileCfg.permissions?.deny) ? fileCfg.permissions.deny : [...DEFAULT_CONFIG.permissions.deny],
    },
    workspaces: Array.isArray(fileCfg.workspaces) ? fileCfg.workspaces : [],
    disabledSkills: Array.isArray(fileCfg.disabledSkills) ? fileCfg.disabledSkills : [],
    compaction: {
      ...DEFAULT_CONFIG.compaction,
      ...(fileCfg.compaction || {}),
    },
    tokenSaver: {
      ...DEFAULT_CONFIG.tokenSaver,
      ...(fileCfg.tokenSaver || {}),
    },
  };

  merged.apiKey =
    process.env.DEEPSEEK_API_KEY ||
    dotEnv.DEEPSEEK_API_KEY ||
    merged.apiKey ||
    '';

  merged.baseUrl = (
    process.env.DEEPSEEK_BASE_URL ||
    dotEnv.DEEPSEEK_BASE_URL ||
    merged.baseUrl ||
    'https://api.deepseek.com'
  ).replace(/\/+$/, '');

  const requestedModel =
    process.env.DEEPSEEK_MODEL ||
    dotEnv.DEEPSEEK_MODEL ||
    merged.model ||
    DEFAULT_MODEL;

  merged.model = assertDeepSeekModel(requestedModel).id;
  return merged;
}

export function saveConfig(cfg) {
  ensureDirs();
  assertDeepSeekModel(cfg.model);
  const toWrite = {
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    language: cfg.language === 'es' ? 'es' : 'en',
    reasoningEffort: cfg.reasoningEffort || 'low',
    autoApproveTools: Boolean(cfg.autoApproveTools),
    workspaces: Array.isArray(cfg.workspaces) ? cfg.workspaces : [],
    disabledSkills: Array.isArray(cfg.disabledSkills) ? cfg.disabledSkills : [],
    permissions: cfg.permissions,
    compaction: cfg.compaction,
    tokenSaver: cfg.tokenSaver,
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(toWrite, null, 2), { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(CONFIG_FILE, 0o600); } catch {}
  }
}
