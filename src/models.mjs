/**
 * Registro ESTRICTO de modelos DeepSeek (alineado con https://api-docs.deepseek.com/).
 * Este CLI solo acepta modelos oficiales de DeepSeek (deepseek-*).
 * Cualquier intento de usar un modelo externo será rechazado explícitamente.
 */

export const DEEPSEEK_MODELS = [
  {
    id: 'deepseek-flash',
    label: 'DeepSeek Flash (V4.1-Flash)',
    description: 'Modelo rápido por defecto (V4.1-Flash-1214). 1M contexto, 384K salida, modos chat y thinking, visión y tools.',
    contextWindow: 1_000_000,
    maxOutputTokens: 384_000,
    supportsReasoning: true,
    supportsTools: true,
    supportsVision: true,
    pricingPer1M: {
      offPeak: { inputCacheHit: 0.003, inputCacheMiss: 0.15, output: 0.60 },
      peak: { inputCacheHit: 0.006, inputCacheMiss: 0.30, output: 1.20 },
    },
  },
  {
    id: 'deepseek-v4-pro',
    label: 'DeepSeek Pro (V4-Pro)',
    description: 'Modelo insignia (V4-Pro-0813) para tareas agénticas complejas y razonamiento profundo. 1M contexto, 384K salida.',
    contextWindow: 1_000_000,
    maxOutputTokens: 384_000,
    supportsReasoning: true,
    supportsTools: true,
    supportsVision: false,
    pricingPer1M: {
      offPeak: { inputCacheHit: 0.022, inputCacheMiss: 0.66, output: 1.98 },
      peak: { inputCacheHit: 0.044, inputCacheMiss: 1.32, output: 3.96 },
    },
  },
];

export const DEFAULT_MODEL = 'deepseek-flash';

const MODEL_MAP = new Map(DEEPSEEK_MODELS.map((m) => [m.id, m]));

export function isAllowedDeepSeekModel(modelId) {
  if (!modelId || typeof modelId !== 'string') return false;
  return MODEL_MAP.has(modelId.trim().toLowerCase());
}

export function getModelInfo(modelId) {
  const key = String(modelId || '').trim().toLowerCase();
  return MODEL_MAP.get(key) || null;
}

export function assertDeepSeekModel(modelId) {
  const info = getModelInfo(modelId);
  if (!info) {
    const allowed = DEEPSEEK_MODELS.map((m) => m.id).join(', ');
    throw new Error(
      `Modelo no permitido: "${modelId}". Este CLI es EXCLUSIVO para modelos DeepSeek (${allowed}).`
    );
  }
  return info;
}

/**
 * Horario peak DeepSeek UTC: lunes a viernes, 01:00–04:00 UTC y 06:00–10:00 UTC.
 */
export function isPeakPricingUtc(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const day = d.getUTCDay(); // 0=dom, 6=sáb
  if (day === 0 || day === 6) return false;
  const hour = d.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

export function estimateCostUsd(modelId, usage, date = new Date()) {
  const model = getModelInfo(modelId) || DEEPSEEK_MODELS[0];
  const tier = isPeakPricingUtc(date) ? model.pricingPer1M.peak : model.pricingPer1M.offPeak;
  const hit = usage?.prompt_cache_hit_tokens || 0;
  const totalPrompt = usage?.prompt_tokens || 0;
  const miss = Math.max(0, usage?.prompt_cache_miss_tokens ?? (totalPrompt - hit));
  const out = usage?.completion_tokens || 0;
  return (
    (hit / 1_000_000) * tier.inputCacheHit +
    (miss / 1_000_000) * tier.inputCacheMiss +
    (out / 1_000_000) * tier.output
  );
}
