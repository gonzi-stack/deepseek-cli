import { streamChatCompletion } from './client.mjs';
import { TOOL_DEFINITIONS, executeTool } from './tools.mjs';
import { optimizeMessagesForRequest } from './tokens.mjs';
import { buildSubagentSystemPrompt } from './prompts.mjs';

/**
 * Ejecutor de subagentes aislados estilo Claude Code / DeepSeek Harness.
 *
 * Cada subagente tiene su propia conversación y ejecuta tareas de lectura,
 * exploración o búsqueda web sin contaminar el contexto del agente principal,
 * ahorrando miles de tokens.
 */
const SUBAGENT_ALLOWED_TOOLS = new Set([
  'read_file',
  'list_dir',
  'search_text',
  'web_search',
  'web_fetch',
]);

export async function runSubagent({
  task,
  role = 'Investigador de Código',
  cwd,
  model,
  apiKey,
  auth,
  baseUrl,
  maxSteps = 6,
  maxToolOutputChars = 4000,
  tokenSaver = { enabled: true, mode: 'aggressive', maxToolOutputChars: 4000 },
  onEvent,
}) {
  const subTools = TOOL_DEFINITIONS.filter((t) =>
    SUBAGENT_ALLOWED_TOOLS.has(t.function?.name)
  );

  const messages = [
    {
      role: 'system',
      content: buildSubagentSystemPrompt({ role, cwd }),
    },
    {
      role: 'user',
      content: String(task || ''),
    },
  ];

  let totalUsage = { prompt_tokens: 0, prompt_cache_hit_tokens: 0, completion_tokens: 0 };

  for (let step = 0; step < maxSteps; step++) {
    const optimized = optimizeMessagesForRequest(messages, tokenSaver);
    const res = await streamChatCompletion({
      apiKey,
      auth,
      baseUrl,
      model,
      messages: optimized.messages,
      tools: subTools,
    });

    if (res.usage) {
      totalUsage.prompt_tokens += res.usage.prompt_tokens || 0;
      totalUsage.prompt_cache_hit_tokens += res.usage.prompt_cache_hit_tokens || 0;
      totalUsage.completion_tokens += res.usage.completion_tokens || 0;
    }

    const assistantMsg = { role: 'assistant', content: res.content || '' };
    if (res.reasoning) assistantMsg.reasoning_content = res.reasoning;
    if (res.toolCalls.length > 0) assistantMsg.tool_calls = res.toolCalls;
    messages.push(assistantMsg);

    if (res.toolCalls.length === 0) {
      return {
        ok: true,
        role,
        summary: (res.content || '(subagente terminó sin resumen)').trim(),
        usage: totalUsage,
        steps: step + 1,
      };
    }

    for (const tc of res.toolCalls) {
      const name = tc.function?.name || '';
      let parsedArgs = {};
      try {
        parsedArgs = JSON.parse(tc.function?.arguments || '{}');
      } catch {
        parsedArgs = {};
      }
      if (!SUBAGENT_ALLOWED_TOOLS.has(name)) {
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: `Herramienta "${name}" no permitida dentro de un subagente de solo lectura.`,
        });
        continue;
      }
      if (onEvent) onEvent(name, parsedArgs.path || parsedArgs.query || parsedArgs.url || '');
      const result = await executeTool(name, parsedArgs, cwd, maxToolOutputChars);
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: result.output,
      });
    }
  }

  return {
    ok: true,
    role,
    summary: messages[messages.length - 1]?.content || '(límite de pasos alcanzado en subagente)',
    usage: totalUsage,
    steps: maxSteps,
  };
}
