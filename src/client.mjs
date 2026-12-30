import { assertDeepSeekModel } from './models.mjs';
import { buildAuthHeaders } from './auth.mjs';

/**
 * Cliente streaming nativo (fetch + SSE) exclusivo para la API de DeepSeek.
 * Soporta inicio de sesión con cuenta (x-dsh-auth-token) o API Key (Bearer),
 * reasoning_content (DeepSeek Reasoner), tool_calls y métricas de Prompt Cache.
 */
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

function sanitizeMessagesForApi(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.map((msg) => {
    const clean = {};
    for (const [key, val] of Object.entries(msg || {})) {
      if (key.startsWith('_')) continue;
      clean[key] = val;
    }
    // Si es un assistant con tool_calls, asegurar que reasoning_content exista como string
    if (clean.role === 'assistant' && Array.isArray(clean.tool_calls) && clean.tool_calls.length > 0) {
      if (typeof clean.reasoning_content !== 'string') {
        clean.reasoning_content = '';
      }
    }
    return clean;
  });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new Error('AbortError'));
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(signal.reason || new Error('AbortError'));
        },
        { once: true }
      );
    }
  });
}

export async function streamChatCompletion({
  apiKey,
  auth,
  baseUrl = 'https://api.deepseek.com',
  model,
  messages,
  tools,
  temperature,
  maxTokens,
  reasoningEffort,
  signal,
  onContent,
  onReasoning,
  onUsage,
}) {
  const modelInfo = assertDeepSeekModel(model);
  const authHeaders = buildAuthHeaders({ auth, apiKey });

  if (!authHeaders) {
    throw new Error(
      'No has iniciado sesión. Usa /login para iniciar sesión con tu cuenta de DeepSeek o /key <tu-clave>.'
    );
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const payload = {
    model: modelInfo.id,
    messages: sanitizeMessagesForApi(messages),
    stream: true,
    stream_options: { include_usage: true },
  };

  if (Array.isArray(tools) && tools.length > 0 && modelInfo.supportsTools) {
    payload.tools = tools;
    payload.tool_choice = 'auto';
  }
  if (reasoningEffort && ['low', 'high', 'max'].includes(reasoningEffort) && modelInfo.supportsReasoning) {
    payload.reasoning_effort = reasoningEffort;
  }
  if (typeof temperature === 'number' && !modelInfo.supportsReasoning) {
    payload.temperature = temperature;
  }
  if (typeof maxTokens === 'number') {
    payload.max_tokens = Math.min(maxTokens, modelInfo.maxOutputTokens);
  }

  const MAX_RETRIES = 2;
  let res;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (res.ok || !RETRYABLE_STATUSES.has(res.status) || attempt === MAX_RETRIES || signal?.aborted) {
      break;
    }
    await res.body?.cancel().catch(() => {});
    const backoffMs = 600 * Math.pow(2, attempt);
    await sleep(backoffMs, signal);
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const err = new Error(`DeepSeek API ${res.status}: ${bodyText.slice(0, 400)}`);
    err.status = res.status;
    err.isContextOverflow =
      res.status === 400 &&
      /context|token|length|too long|maximum/i.test(bodyText);
    throw err;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  let content = '';
  let reasoning = '';
  const toolCallsMap = new Map();
  let finishReason = null;
  let usage = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!rawLine.startsWith('data:')) continue;
      const dataStr = rawLine.slice(5).trim();
      if (dataStr === '[DONE]') continue;

      let chunk;
      try {
        chunk = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (chunk.usage) {
        usage = chunk.usage;
        if (onUsage) onUsage(usage);
      }

      const choice = chunk.choices?.[0];
      if (!choice) continue;
      if (choice.finish_reason) finishReason = choice.finish_reason;

      const delta = choice.delta || {};
      if (delta.reasoning_content) {
        reasoning += delta.reasoning_content;
        if (onReasoning) onReasoning(delta.reasoning_content);
      }
      if (delta.content) {
        content += delta.content;
        if (onContent) onContent(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const i = tc.index ?? 0;
          if (!toolCallsMap.has(i)) {
            toolCallsMap.set(i, {
              id: tc.id || `call_${i}`,
              type: 'function',
              function: { name: '', arguments: '' },
            });
          }
          const entry = toolCallsMap.get(i);
          if (tc.id) entry.id = tc.id;
          if (tc.function?.name) entry.function.name += tc.function.name;
          if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
        }
      }
    }
  }

  const toolCalls = Array.from(toolCallsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

  return {
    content,
    reasoning,
    toolCalls,
    finishReason,
    usage,
  };
}

export async function completeOnce({
  apiKey,
  auth,
  baseUrl,
  model,
  messages,
  temperature = 0.2,
  maxTokens = 2048,
  signal,
}) {
  return streamChatCompletion({
    apiKey,
    auth,
    baseUrl,
    model,
    messages,
    temperature,
    maxTokens,
    signal,
  });
}
