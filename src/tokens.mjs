/**
 * Estimador rápido de tokens + Ahorrador Mayoritario de Tokens (Token Saver).
 *
 * Estrategias:
 * 1. Truncado inteligente de salidas de herramientas (conserva inicio + fin + conteo omitido).
 * 2. Poda (pruning) de resultados antiguos de herramientas que ya fueron procesados.
 * 3. Deduplicación de lecturas repetidas del mismo archivo en la misma sesión.
 * 4. Mantenimiento de prefijo estable para maximizar DeepSeek Prompt Cache Hits.
 */

export function estimateTokens(text) {
  if (!text) return 0;
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  // Heurística calibrada para código + español/inglés (~3.6 chars/token)
  return Math.ceil(s.length / 3.6);
}

export function estimateMessageTokens(msg) {
  if (!msg) return 0;
  let total = 4; // overhead por mensaje
  if (typeof msg.content === 'string') {
    total += estimateTokens(msg.content);
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part?.type === 'text' && part.text) total += estimateTokens(part.text);
      else if (part?.type === 'image_url') total += 800; // estimación plana por imagen
    }
  }
  if (msg.reasoning_content) total += estimateTokens(msg.reasoning_content);
  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      total += estimateTokens(tc.function?.name || '');
      total += estimateTokens(tc.function?.arguments || '');
      total += 6;
    }
  }
  return total;
}

export function estimateMessagesTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  return messages.reduce((acc, m) => acc + estimateMessageTokens(m), 0);
}

export function getSaverLimits(mode = 'balanced', customMaxChars = 6000) {
  switch (mode) {
    case 'aggressive':
      return {
        enabled: true,
        maxToolOutputChars: Math.min(customMaxChars, 4000),
        keepRecentTurns: 5,
        minTokensToPrune: 24000,
        deduplicateReads: true,
      };
    case 'off':
      return {
        enabled: false,
        maxToolOutputChars: 30000,
        keepRecentTurns: 999,
        minTokensToPrune: Infinity,
        deduplicateReads: false,
      };
    case 'balanced':
    default:
      return {
        enabled: true,
        maxToolOutputChars: Math.max(customMaxChars, 8000),
        keepRecentTurns: 10,
        minTokensToPrune: 60000,
        deduplicateReads: true,
      };
  }
}

/**
 * Truncado inteligente de salida: preserva cabeza y cola (donde suelen estar errores/resúmenes).
 */
export function truncateToolOutput(text, maxChars = 6000) {
  if (!text || typeof text !== 'string') return { text: String(text || ''), savedChars: 0 };
  if (text.length <= maxChars) return { text, savedChars: 0 };
  const headSize = Math.floor(maxChars * 0.62);
  const tailSize = Math.floor(maxChars * 0.32);
  const omitted = text.length - headSize - tailSize;
  const trimmed =
    text.slice(0, headSize) +
    `\n\n... [Token Saver: ${omitted} caracteres omitidos para ahorrar contexto] ...\n\n` +
    text.slice(text.length - tailSize);
  return { text: trimmed, savedChars: Math.max(0, text.length - trimmed.length) };
}

/**
 * Aplica el ahorrador de tokens sobre una copia de los mensajes antes de enviarlos a DeepSeek.
 * No destruye el historial guardado en sesión; optimiza el payload enviado.
 */
export function optimizeMessagesForRequest(messages, tokenSaverCfg = {}) {
  const mode = tokenSaverCfg.enabled === false ? 'off' : (tokenSaverCfg.mode || 'balanced');
  const limits = getSaverLimits(mode, tokenSaverCfg.maxToolOutputChars || 6000);

  if (!limits.enabled) {
    return { messages, tokensSaved: 0, prunedCount: 0, dedupCount: 0 };
  }

  let savedChars = 0;
  let prunedCount = 0;
  let dedupCount = 0;

  // Contamos por TURNOS de assistant con tool_calls (no por mensaje individual),
  // para nunca podar llamadas paralelas que el modelo acaba de hacer.
  const assistantToolTurnIndices = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      assistantToolTurnIndices.push(i);
    }
  }

  const totalEstimatedTokens = estimateMessagesTokens(messages);
  const shouldPruneOld =
    totalEstimatedTokens >= limits.minTokensToPrune &&
    assistantToolTurnIndices.length > limits.keepRecentTurns;

  const protectedStartIdx = shouldPruneOld
    ? assistantToolTurnIndices[assistantToolTurnIndices.length - limits.keepRecentTurns]
    : 0;

  // Mapa para deduplicar lecturas de archivo idénticas (solo si la más reciente NO se poda)
  const seenFileReads = new Map();
  const callArgsById = new Map();
  for (const m of messages) {
    if (Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        if (tc.id && tc.function?.name === 'read_file') {
          callArgsById.set(tc.id, tc.function.arguments || '');
        }
      }
    }
  }

  // Recorremos desde el final para conservar siempre la lectura más reciente completa
  const cloned = messages.map((m) => ({ ...m }));
  for (let i = cloned.length - 1; i >= 0; i--) {
    const m = cloned[i];
    if (m.role !== 'tool' || typeof m.content !== 'string') continue;

    const isOld = shouldPruneOld && i < protectedStartIdx;

    // 1. Deduplicar read_file repetidos (nunca borra la lectura más reciente)
    if (limits.deduplicateReads && m.tool_call_id && callArgsById.has(m.tool_call_id)) {
      const key = callArgsById.get(m.tool_call_id);
      if (seenFileReads.has(key) && m.content.length > 400) {
        const replacement = `[Token Saver: lectura duplicada omitida; la versión más reciente ya está más abajo en el contexto]`;
        savedChars += m.content.length - replacement.length;
        m.content = replacement;
        dedupCount++;
        continue;
      }
      if (!isOld) {
        seenFileReads.set(key, true);
      }
    }

    // 2. Podar salidas de herramientas SOLO de turnos antiguos
    if (isOld && m.content.length > 360) {
      const firstLine = m.content.split('\n').find((l) => l.trim().length > 0) || '';
      const summary = firstLine.slice(0, 140);
      const replacement = `[Token Saver · resultado antiguo podado] ${summary} ... (${m.content.length} chars)`;
      savedChars += Math.max(0, m.content.length - replacement.length);
      m.content = replacement;
      prunedCount++;
      continue;
    }

    // 3. Truncar salidas largas recientes
    const truncated = truncateToolOutput(m.content, limits.maxToolOutputChars);
    if (truncated.savedChars > 0) {
      m.content = truncated.text;
      savedChars += truncated.savedChars;
    }
  }

  return {
    messages: cloned,
    tokensSaved: Math.ceil(savedChars / 3.6),
    prunedCount,
    dedupCount,
  };
}
