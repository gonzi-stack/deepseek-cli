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
      inputCacheHit: 0.07,
      inputCacheMiss: 0.27,
      output: 1.10,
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
      inputCacheHit: 0.14,
      inputCacheMiss: 0.55,
      output: 2.19,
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

export function estimateCostUsd(modelId, usage) {
  const model = getModelInfo(modelId) || DEEPSEEK_MODELS[0];
  const hit = usage?.prompt_cache_hit_tokens || 0;
  const totalPrompt = usage?.prompt_tokens || 0;
  const miss = Math.max(0, usage?.prompt_cache_miss_tokens ?? (totalPrompt - hit));
  const out = usage?.completion_tokens || 0;
  return (
    (hit / 1_000_000) * model.pricingPer1M.inputCacheHit +
    (miss / 1_000_000) * model.pricingPer1M.inputCacheMiss +
    (out / 1_000_000) * model.pricingPer1M.output
  );
}
