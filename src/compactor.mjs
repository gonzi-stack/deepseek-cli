import { completeOnce } from './client.mjs';
import { estimateMessageTokens, estimateMessagesTokens } from './tokens.mjs';

/**
 * Auto-compresor de conversaciones estilo OpenCode (https://github.com/anomalyco/opencode).
 *
 * Comportamiento:
 * - auto: true -> compacta automáticamente en preflight al superar (contextWindow - buffer)
 * - buffer: "20%" o número de tokens -> margen libre reservado antes del límite
 * - keepTokens: 15000 -> volumen aproximado de historial reciente que se conserva literal
 * - background: true -> utilidad opcional (shouldPrepareBackground) para preparar resumen al 72% del umbral (~57.6% con buffer de 20%)
 * - overflow recovery -> si la API devuelve error de contexto largo, fuerza compactación y reintenta
 */

export function parseBufferTokens(buffer, contextWindow) {
  if (typeof buffer === 'number' && buffer > 0) return buffer;
  if (typeof buffer === 'string' && buffer.trim().endsWith('%')) {
    const pct = parseFloat(buffer.trim().slice(0, -1));
    if (!Number.isNaN(pct) && pct > 0 && pct < 90) {
      return Math.floor(contextWindow * (pct / 100));
    }
  }
  const num = Number(buffer);
  if (!Number.isNaN(num) && num > 0) return num;
  return Math.floor(contextWindow * 0.2);
}

export function getCompactionThreshold(compactionCfg, contextWindow) {
  const bufferTokens = parseBufferTokens(compactionCfg?.buffer ?? '20%', contextWindow);
  return Math.max(12000, contextWindow - bufferTokens);
}

export function shouldCompact(messages, compactionCfg, contextWindow) {
  if (!compactionCfg?.auto) return false;
  const used = estimateMessagesTokens(messages);
  const threshold = getCompactionThreshold(compactionCfg, contextWindow);
  return used >= threshold;
}

export function shouldPrepareBackground(messages, compactionCfg, contextWindow) {
  if (!compactionCfg?.auto || !compactionCfg?.background) return false;
  const used = estimateMessagesTokens(messages);
  const threshold = getCompactionThreshold(compactionCfg, contextWindow);
  return used >= Math.floor(threshold * 0.72) && used < threshold;
}

/**
 * Divide el historial en:
 * - older: mensajes antiguos que serán resumidos
 * - recent: últimos ~keepTokens mensajes conservados literales
 * Garantiza no romper un par assistant(tool_calls) <-> tool.
 */
export function splitForCompaction(messages, keepTokens = 15000) {
  const nonSystem = messages.filter((m) => m.role !== 'system');
  if (nonSystem.length <= 4) {
    return { older: [], recent: nonSystem };
  }

  let kept = 0;
  let splitIdx = nonSystem.length;
  for (let i = nonSystem.length - 1; i >= 0; i--) {
    const t = estimateMessageTokens(nonSystem[i]);
    if (kept + t > keepTokens && splitIdx < nonSystem.length) break;
    kept += t;
    splitIdx = i;
  }

  // Asegurar que no empezamos `recent` con un mensaje role === 'tool' huérfano
  while (splitIdx > 0 && nonSystem[splitIdx]?.role === 'tool') {
    splitIdx--;
  }

  if (splitIdx <= 1) {
    return { older: [], recent: nonSystem };
  }

  return {
    older: nonSystem.slice(0, splitIdx),
    recent: nonSystem.slice(splitIdx),
  };
}

export function serializeHistoryForSummary(messages) {
  const lines = [];
  for (const m of messages) {
    const role = m.role.toUpperCase();
    let content = '';
    if (typeof m.content === 'string') {
      content = m.content;
    } else if (Array.isArray(m.content)) {
      content = m.content
        .map((p) => (p?.type === 'text' ? p.text : p?.type === 'image_url' ? '[imagen adjunta]' : ''))
        .filter(Boolean)
        .join(' ');
    }
    if (content.length > 1600) {
      content = content.slice(0, 1200) + `\n... [${content.length - 1500} chars omitidos] ...\n` + content.slice(-300);
    }
    if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
      const formattedCalls = m.tool_calls.map((t) => {
        const fnName = t.function?.name || 'tool';
        const rawArgs = String(t.function?.arguments || '')
          .replace(/\s*\r?\n\s*/g, ' ')
          .replace(/[ \t]{2,}/g, ' ')
          .trim();
        const shortArgs = rawArgs.length > 200 ? rawArgs.slice(0, 200) + '…' : rawArgs;
        return shortArgs ? `${fnName}(${shortArgs})` : fnName;
      }).join(', ');
      lines.push(`[${role} -> TOOLS: ${formattedCalls}] ${content}`);
    } else {
      lines.push(`[${role}] ${content}`);
    }
  }
  return lines.join('\n\n');
}

export async function compactMessages({
  apiKey,
  auth,
  baseUrl,
  model,
  messages,
  compactionCfg,
  signal,
  onStatus,
}) {
  const keepTokens = compactionCfg?.keepTokens ?? 15000;
  const { older, recent } = splitForCompaction(messages, keepTokens);
  if (older.length === 0) {
    return {
      compacted: false,
      messages,
      tokensBefore: estimateMessagesTokens(messages),
      tokensAfter: estimateMessagesTokens(messages),
      summarizedCount: 0,
      summary: '',
    };
  }

  const tokensBefore = estimateMessagesTokens(messages);
  if (onStatus) onStatus(`Compactando ${older.length} mensajes antiguos...`);

  const transcript = serializeHistoryForSummary(older);
  const summaryPrompt = [
    {
      role: 'system',
      content:
        'Eres un compactador de contexto estilo OpenCode. Resume la conversación técnica de forma ultra densa y precisa para que el agente pueda continuar trabajando sin perder nada crítico. Incluye en viñetas breves: 1) Objetivo del usuario, 2) Archivos leídos/modificados y cambios exactos, 3) Decisiones técnicas y comandos ejecutados, 4) Errores/bloqueos pendientes, 5) Próximo paso inmediato. Responde en español, sin relleno.',
    },
    {
      role: 'user',
      content: `Resume este historial para compactación de sesión:\n\n${transcript}`,
    },
  ];

  const res = await completeOnce({
    apiKey,
    auth,
    baseUrl,
    model,
    messages: summaryPrompt,
    temperature: 0.1,
    maxTokens: 1600,
    signal,
  });

  const summaryText = (res.content || '').trim();
  const systemMsgs = messages.filter((m) => m.role === 'system');
  const summaryMsg = {
    role: 'user',
    content: `<conversation_compaction_summary>\n${summaryText}\n</conversation_compaction_summary>`,
    _isCompactionSummary: true,
  };
  const ackMsg = {
    role: 'assistant',
    content: 'Contexto compactado. Continuaré desde el resumen y el historial reciente.',
    reasoning_content: '',
    _isCompactionSummary: true,
  };

  const nextMessages = [...systemMsgs, summaryMsg, ackMsg, ...recent];
  const tokensAfter = estimateMessagesTokens(nextMessages);

  return {
    compacted: true,
    messages: nextMessages,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, tokensBefore - tokensAfter),
    summarizedCount: older.length,
    summary: summaryText,
  };
}
