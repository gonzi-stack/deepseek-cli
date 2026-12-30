import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, saveConfig, CONFIG_FILE, PLANS_DIR, ensureDirs } from './config.mjs';
import { loadAuth, clearAuth, loginWithDeepSeekAccount } from './auth.mjs';
import { DEEPSEEK_MODELS, assertDeepSeekModel, getModelInfo, estimateCostUsd } from './models.mjs';
import { streamChatCompletion } from './client.mjs';
import { estimateMessagesTokens, optimizeMessagesForRequest } from './tokens.mjs';
import { shouldCompact, compactMessages, getCompactionThreshold } from './compactor.mjs';
import { TOOL_DEFINITIONS, executeTool } from './tools.mjs';
import { createSessionId, saveSession, loadSession, listSessions, generateSessionTitle, exportSessionToMarkdown } from './session.mjs';
import { PERMISSION_MODES, evaluatePermission, addAllowRule } from './permissions.mjs';
import { initProjectMemoryFile } from './memory.mjs';
import {
  listUserSkills,
  getUserSkillsTokenSummary,
  createUserSkill,
  importUserSkillFromFile,
  updateUserSkill,
  deleteUserSkill,
} from './skills.mjs';
import { buildAgentSystemPrompt } from './prompts.mjs';
import { setLanguage, getLanguage, getLanguageOptions, t, cmdDesc } from './i18n.mjs';
import { CheckpointManager } from './checkpoints.mjs';
import { runSubagent } from './subagent.mjs';
import {
  theme as C,
  clearScreen,
  printBanner,
  readPromptWithSlashPalette,
  printStatusLine,
  printToolCard,
  printTaskChecklist,
  printConversationHistory,
  printDiffPreview,
  printInfo,
  printSuccess,
  printWarn,
  printError,
  createSpinner,
  createMascotSpinner,
  interactiveSelect,
  formatTokens,
  box,
} from './tui.mjs';

function buildSystemPrompt(cwd, permissionMode = 'default', disabledSkills = []) {
  return buildAgentSystemPrompt({ cwd, permissionMode, disabledSkills });
}

export function isYesResponse(text) {
  return /^(s|si|sí|y|yes)$/i.test(String(text || '').trim());
}

function parseArgs(argv) {
  const opts = { model: null, prompt: null, help: false, version: false, yes: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-v' || a === '--version') opts.version = true;
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if ((a === '-m' || a === '--model') && argv[i + 1]) opts.model = argv[++i];
    else if ((a === '-p' || a === '--prompt') && argv[i + 1]) opts.prompt = argv[++i];
    else rest.push(a);
  }
  // Permitir lanzar la TUI con: "deepseek cli"
  if (rest.length > 0 && rest[0].toLowerCase() === 'cli') {
    rest.shift();
  }
  if (!opts.prompt && rest.length > 0) opts.prompt = rest.join(' ');
  return opts;
}

function printHelp() {
  const cmds = [
    ['/new', '/new'],
    ['/sessions', '/sessions'],
    ['/tabs', '/tabs [on|off]'],
    ['/workspace', '/workspace [path]'],
    ['/goal', '/goal <task>'],
    ['/model', '/model [id]'],
    ['/effort', '/effort [low|high|max]'],
    ['/skill', '/skill [agregar|editar|eliminar]'],
    ['/skills', '/skills'],
    ['/plan', '/plan [on|off]'],
    ['/permissions', '/permissions [mode]'],
    ['/undo', '/undo'],
    ['/init', '/init'],
    ['/compact', '/compact [auto on|off]'],
    ['/saver', '/saver [off|balanced|aggressive]'],
    ['/language', '/language [en|es]'],
    ['/stats', '/stats · /cost'],
    ['/login', '/login'],
    ['/logout', '/logout'],
    ['/whoami', '/whoami'],
    ['/key', '/key <api-key>'],
    ['/load', '/load <id>'],
    ['/export', '/export [file.md]'],
    ['/clear', '/clear'],
    ['/help', '/help'],
    ['/exit', '/exit'],
  ];
  box(
    t('helpTitle'),
    cmds.map(([key, usage]) => `${C.cyan}${usage.padEnd(32)}${C.reset} ${cmdDesc(key)}`)
  );
}

function askQuestion(_rl, promptText) {
  return new Promise((resolve) => {
    const tmp = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    tmp.question(promptText, (ans) => {
      tmp.close();
      resolve(ans);
    });
  });
}

export async function runApp(argv = []) {
  const args = parseArgs(argv);
  if (args.version) {
    console.log('deepseek-cli v1.0.0');
    return;
  }
  if (args.help) {
    printHelp();
    return;
  }

  const cwdInit = process.cwd();
  let cwd = cwdInit;
  const cfg = loadConfig(cwd);
  setLanguage(cfg.language || 'en');
  let auth = loadAuth();

  const registerWorkspace = (dirPath) => {
    const abs = path.resolve(dirPath);
    const existing = Array.isArray(cfg.workspaces) ? cfg.workspaces : [];
    cfg.workspaces = [abs, ...existing.filter((w) => path.resolve(w) !== abs)].slice(0, 12);
    saveConfig(cfg);
    return abs;
  };

  if (args.model) {
    // Valida ESTRICTAMENTE que solo sea modelo DeepSeek
    cfg.model = assertDeepSeekModel(args.model).id;
  }

  const checkpoints = new CheckpointManager(30);
  // Estado de sesión en memoria: NUNCA se persiste en config.json
  let sessionBypass = false;
  const approvedFetchDomains = new Set();

  const getEffectivePermissions = () =>
    sessionBypass
      ? { ...cfg.permissions, mode: 'bypassPermissions' }
      : cfg.permissions;

  const state = {
    sessionId: createSessionId(),
    sessionTitle: null,
    taskPlan: null,
    messages: [{ role: 'system', content: buildSystemPrompt(cwd, cfg.permissions.mode, cfg.disabledSkills) }],
    totalPromptTokens: 0,
    totalCacheHitTokens: 0,
    totalCacheMissTokens: 0,
    totalCompletionTokens: 0,
    totalSavedTokens: 0,
    lastRequestTokensSaved: 0,
    compactionSavedTokens: 0,
    compactionsCount: 0,
    subagentsCount: 0,
    totalCostUsd: 0,
  };

  const refreshSystemPrompt = () => {
    const sysContent = buildSystemPrompt(cwd, getEffectivePermissions().mode, cfg.disabledSkills);
    if (state.messages[0]?.role === 'system') {
      state.messages[0].content = sysContent;
    } else {
      state.messages.unshift({ role: 'system', content: sysContent });
    }
  };

  const getCacheHitRate = () => {
    if (state.totalPromptTokens <= 0) return 0;
    return Math.round((state.totalCacheHitTokens / state.totalPromptTokens) * 100);
  };

  const getTempPlanPath = (id) => path.join(PLANS_DIR, `${id}.json`);

  const hasActiveTasks = (plan) =>
    Array.isArray(plan?.tasks) &&
    plan.tasks.some((item) => item.status === 'pending' || item.status === 'in_progress');

  const syncTempPlanFile = () => {
    try {
      ensureDirs();
      const planFile = getTempPlanPath(state.sessionId);
      if (!hasActiveTasks(state.taskPlan)) {
        if (fs.existsSync(planFile)) fs.unlinkSync(planFile);
      } else {
        fs.writeFileSync(planFile, JSON.stringify(state.taskPlan, null, 2), 'utf8');
      }
    } catch {
      // No bloquear el flujo del agente por errores de plan temporal
    }
  };

  const loadTempPlanFile = (id) => {
    try {
      const planFile = getTempPlanPath(id);
      if (!fs.existsSync(planFile)) return null;
      const parsed = JSON.parse(fs.readFileSync(planFile, 'utf8'));
      if (parsed && Array.isArray(parsed.tasks)) return parsed;
      return null;
    } catch {
      return null;
    }
  };

  const deleteTempPlanFile = (id) => {
    try {
      const planFile = getTempPlanPath(id);
      if (fs.existsSync(planFile)) fs.unlinkSync(planFile);
    } catch {
      // Ignorar errores de limpieza
    }
  };

  const formatActivePlanNote = (plan) => {
    if (!hasActiveTasks(plan)) return '';
    const reqs = (plan.requirements || []).map((r) => `- ${r}`).join('\n');
    const list = plan.tasks.map((item) => `[${item.status}] ${item.title}`).join('\n');
    return `<active_plan>\n${reqs ? `Requisitos:\n${reqs}\n` : ''}Pasos:\n${list}\n</active_plan>`;
  };

  const persistSession = () => {
    saveSession({
      id: state.sessionId,
      title: state.sessionTitle || undefined,
      taskPlan: state.taskPlan || undefined,
      model: cfg.model,
      cwd,
      updatedAt: new Date().toISOString(),
      stats: {
        totalPromptTokens: state.totalPromptTokens,
        totalCacheHitTokens: state.totalCacheHitTokens,
        totalCacheMissTokens: state.totalCacheMissTokens,
        totalCompletionTokens: state.totalCompletionTokens,
        totalSavedTokens: state.totalSavedTokens,
        lastRequestTokensSaved: state.lastRequestTokensSaved,
        compactionSavedTokens: state.compactionSavedTokens,
        compactionsCount: state.compactionsCount,
        totalCostUsd: state.totalCostUsd,
      },
      messages: state.messages,
    });
  };

  const runCompaction = async (reason = 'manual') => {
    const spinner = createSpinner(`Auto-compactando contexto (${reason})...`);
    spinner.start();
    try {
      const res = await compactMessages({
        apiKey: cfg.apiKey,
        auth,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        messages: state.messages,
        compactionCfg: cfg.compaction,
      });
      spinner.stop();
      if (!res.compacted) {
        printInfo('Aún no hay suficientes mensajes antiguos para compactar.');
        return false;
      }
      state.messages = res.messages.filter((m) => !m._isActivePlanNote);
      // Si hay un plan temporal incompleto, reinyectarlo después del último resumen
      // de compactación (sin romper pares assistant/tool) y con flag propio para evitar duplicados.
      const planNote = formatActivePlanNote(state.taskPlan);
      if (planNote) {
        let insertIdx = 0;
        for (let i = 0; i < state.messages.length; i++) {
          if (state.messages[i].role === 'system' || state.messages[i]._isCompactionSummary) {
            insertIdx = i + 1;
          }
        }
        while (insertIdx < state.messages.length && state.messages[insertIdx].role === 'tool') {
          insertIdx++;
        }
        state.messages.splice(insertIdx, 0, {
          role: 'user',
          content: planNote,
          _isActivePlanNote: true,
        });
      }
      state.compactionSavedTokens += res.savedTokens || 0;
      state.compactionsCount += 1;
      printSuccess(
        `Conversación compactada (${res.summarizedCount} msgs resumidos): ` +
        `${formatTokens(res.tokensBefore)} → ${formatTokens(res.tokensAfter)} tok ` +
        `(ahorrados ${formatTokens(res.savedTokens)})`
      );
      persistSession();
      return true;
    } catch (err) {
      spinner.stop();
      printError(`Error al compactar: ${err?.message || err}`);
      return false;
    }
  };

  const runAgentTurn = async (userText, rl, maxSteps = 25, effortOverride = null, isGoalRound = false) => {
    state.messages.push({ role: 'user', content: userText });

    const modelInfo = getModelInfo(cfg.model);
    const activeEffort = effortOverride || cfg.reasoningEffort || 'low';
    let lastAssistantContent = '';
    let finishedNaturally = false;
    let stepLimit = maxSteps;

    for (let step = 0; step < stepLimit; step++) {
      // Preflight auto-compaction (estilo OpenCode)
      if (shouldCompact(state.messages, cfg.compaction, modelInfo.contextWindow)) {
        const threshold = getCompactionThreshold(cfg.compaction, modelInfo.contextWindow);
        printWarn(`Contexto cerca del umbral (${formatTokens(threshold)} tok). Ejecutando auto-compresión...`);
        await runCompaction('preflight');
      }

      // Aplicar Ahorrador Mayoritario de Tokens sobre copia para el request
      const optimized = optimizeMessagesForRequest(state.messages, cfg.tokenSaver);
      state.lastRequestTokensSaved = optimized.tokensSaved || 0;
      if (optimized.tokensSaved > 0) {
        state.totalSavedTokens += optimized.tokensSaved;
      }

      const spinner = createMascotSpinner(t('thinkingLabel', cfg.model));
      spinner.start();

      const turnAbort = new AbortController();
      const onSigint = () => turnAbort.abort(new Error('Cancelled by user'));
      process.once('SIGINT', onSigint);

      let printedHeader = false;
      let printedReasoningHeader = false;
      let response;
      try {
        response = await streamChatCompletion({
          apiKey: cfg.apiKey,
          auth,
          baseUrl: cfg.baseUrl,
          model: cfg.model,
          messages: optimized.messages,
          tools: TOOL_DEFINITIONS,
          reasoningEffort: activeEffort,
          signal: turnAbort.signal,
          onReasoning: (chunk) => {
            spinner.stop();
            if (!printedReasoningHeader) {
              process.stdout.write(`\n${C.muted}╭─ ${t('reasoningHeader')} ──────────────────────────${C.reset}\n${C.dim}${C.italic}`);
              printedReasoningHeader = true;
            }
            process.stdout.write(chunk);
          },
          onContent: (chunk) => {
            spinner.stop();
            if (printedReasoningHeader && !printedHeader) {
              process.stdout.write(`${C.reset}\n${C.muted}╰─────────────────────────────────────────${C.reset}\n`);
            }
            if (!printedHeader) {
              process.stdout.write(`\n${C.bold}${C.cyan}DeepSeek${C.reset} ${C.muted}(${cfg.model})${C.reset}\n`);
              printedHeader = true;
            }
            process.stdout.write(chunk);
          },
        });
      } catch (err) {
        spinner.stop();
        if (turnAbort.signal.aborted || err?.name === 'AbortError') {
          printWarn(getLanguage() === 'es' ? 'Respuesta cancelada (Ctrl+C).' : 'Response cancelled (Ctrl+C).');
          return lastAssistantContent;
        }
        // Recovery automático si hay overflow de contexto
        if (err.isContextOverflow && cfg.compaction.auto) {
          printWarn('Límite de contexto alcanzado. Compactando y reintentando...');
          const ok = await runCompaction('overflow-recovery');
          if (ok) continue;
        }
        printError(err?.message || String(err));
        return;
      } finally {
        process.off('SIGINT', onSigint);
      }

      spinner.stop();
      if (printedHeader || printedReasoningHeader) {
        process.stdout.write(`${C.reset}\n\n`);
      }

      if (response.usage) {
        const pTok = response.usage.prompt_tokens || 0;
        const hitTok = response.usage.prompt_cache_hit_tokens || 0;
        const missTok = Math.max(0, response.usage.prompt_cache_miss_tokens ?? (pTok - hitTok));
        state.totalPromptTokens += pTok;
        state.totalCacheHitTokens += hitTok;
        state.totalCacheMissTokens += missTok;
        state.totalCompletionTokens += response.usage.completion_tokens || 0;
        state.totalCostUsd += estimateCostUsd(cfg.model, response.usage);
      }

      const assistantMsg = { role: 'assistant', content: response.content || '' };
      if (response.reasoning) {
        assistantMsg.reasoning_content = response.reasoning;
      }
      lastAssistantContent = response.content || '';
      if (response.toolCalls.length > 0) {
        assistantMsg.tool_calls = response.toolCalls;
      }
      state.messages.push(assistantMsg);

      if (response.toolCalls.length === 0) {
        finishedNaturally = true;
        break;
      }

      // Ejecutar herramientas solicitadas por el modelo
      for (const tc of response.toolCalls) {
        const name = tc.function?.name || 'unknown';
        let parsedArgs = {};
        try {
          parsedArgs = JSON.parse(tc.function?.arguments || '{}');
        } catch {
          parsedArgs = {};
        }

        const preview = parsedArgs.path || parsedArgs.command || parsedArgs.query || parsedArgs.url || parsedArgs.role || '';

        // 0. Herramienta interna en vivo: checklist de tareas largas (sin pedir permisos)
        if (name === 'update_tasks') {
          const nextTasks = Array.isArray(parsedArgs.tasks)
            ? parsedArgs.tasks
                .filter((item) => item && typeof item.title === 'string')
                .map((item) => ({
                  title: item.title.trim(),
                  status: ['pending', 'in_progress', 'done', 'failed'].includes(item.status)
                    ? item.status
                    : 'pending',
                }))
            : [];
          const nextReqs =
            Array.isArray(parsedArgs.requirements) && parsedArgs.requirements.length > 0
              ? parsedArgs.requirements.map((r) => String(r).trim()).filter(Boolean)
              : (state.taskPlan?.requirements || []);
          state.taskPlan = { requirements: nextReqs, tasks: nextTasks };
          syncTempPlanFile();
          printTaskChecklist(nextTasks, nextReqs);
          const doneCount = nextTasks.filter((item) => item.status === 'done').length;
          state.messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: `Checklist actualizado: ${doneCount}/${nextTasks.length} completadas.`,
          });
          continue;
        }

        printToolCard(name, String(preview).slice(0, 72), 'running');

        // 1. Evaluar permisos granulares (estilo Claude Code)
        const permCheck = evaluatePermission(name, parsedArgs, getEffectivePermissions(), {
          approvedFetchDomains,
        });
        if (permCheck.decision === 'deny') {
          printToolCard(name, `bloqueado: ${permCheck.reason}`, 'err');
          state.messages.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: `Permiso denegado: ${permCheck.reason}`,
          });
          continue;
        }

        // Vista previa de diff en color antes de edit_file
        if (name === 'edit_file' && parsedArgs.target !== undefined) {
          printDiffPreview(parsedArgs.target, parsedArgs.replacement);
        }

        // 2. Pedir confirmación interactiva si aplica (o bloquear en modo one-shot sin --yes)
        if (permCheck.decision === 'ask' && !cfg.autoApproveTools && !args.yes) {
          const isEs = getLanguage() === 'es';
          if (!rl) {
            printToolCard(name, isEs ? 'bloqueado en modo one-shot (usa --yes o regla allow)' : 'blocked in one-shot mode (use --yes or allow rule)', 'err');
            state.messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: 'Permiso denegado: el modo no interactivo (-p) requiere --yes o una regla allow explícita.',
            });
            continue;
          }
          const qText = isEs
            ? `    ${C.amber}¿Permitir ${name}? [s] sí / [a] siempre esta tool / [t] SÍ A TODO / [n] no: ${C.reset}`
            : `    ${C.amber}Allow ${name}? [y] yes / [a] always allow this tool / [t] YES TO ALL / [n] no: ${C.reset}`;
          const ans = await askQuestion(rl, qText);
          const norm = ans.trim().toLowerCase();
          if (norm === 't' || norm === 'todo' || norm === 'all' || norm === 'si a todo' || norm === 'sí a todo' || norm === 'yes to all') {
            // Solo en memoria para la sesión actual (NO muta cfg.permissions.mode ni se persiste)
            sessionBypass = true;
            refreshSystemPrompt();
            printSuccess(
              isEs
                ? 'Modo SÍ A TODO activado SOLO para esta sesión (bypassPermissions). Usa /permissions default para volver a preguntar.'
                : 'YES TO ALL enabled for THIS session only (bypassPermissions). Use /permissions default to ask again.'
            );
          } else if (norm === 'a' || norm === 'siempre' || norm === 'always') {
            const added = addAllowRule(cfg.permissions, name, parsedArgs);
            cfg.permissions = added.perms;
            saveConfig(cfg);
            printInfo(isEs ? `Regla añadida: "${added.rule}"` : `Rule added: "${added.rule}"`);
          } else if (!isYesResponse(norm)) {
            state.messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: `Acción cancelada por el usuario.`,
            });
            printToolCard(name, isEs ? 'cancelado por el usuario' : 'cancelled by user', 'err');
            continue;
          } else if (name === 'web_fetch' && parsedArgs.url) {
            try {
              const u = new URL(String(parsedArgs.url));
              if (!u.search) approvedFetchDomains.add(u.hostname.toLowerCase());
            } catch {}
          }
        }

        // 3. Ejecución de subagente aislado (spawn_subagent)
        if (name === 'spawn_subagent') {
          const subSpinner = createSpinner(`Subagente (${parsedArgs.role || 'Investigador'}) trabajando...`);
          subSpinner.start();
          try {
            const subRes = await runSubagent({
              task: parsedArgs.task,
              role: parsedArgs.role || 'Investigador',
              cwd,
              model: cfg.model,
              apiKey: cfg.apiKey,
              auth,
              baseUrl: cfg.baseUrl,
              onEvent: (tName, tDetail) => {
                subSpinner.stop();
                console.log(`    ${C.muted}↳ subagente · ${tName} ${String(tDetail).slice(0, 56)}${C.reset}`);
                subSpinner.start();
              },
            });
            subSpinner.stop();
            state.subagentsCount += 1;
            if (subRes.usage) {
              const pTok = subRes.usage.prompt_tokens || 0;
              const hitTok = subRes.usage.prompt_cache_hit_tokens || 0;
              const missTok = Math.max(0, subRes.usage.prompt_cache_miss_tokens ?? (pTok - hitTok));
              state.totalPromptTokens += pTok;
              state.totalCacheHitTokens += hitTok;
              state.totalCacheMissTokens += missTok;
              state.totalCompletionTokens += subRes.usage.completion_tokens || 0;
              state.totalCostUsd += estimateCostUsd(cfg.model, subRes.usage);
            }
            printToolCard(name, `completado (${subRes.steps} pasos)`, 'ok');
            state.messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: `[Subagente: ${subRes.role}]\n${subRes.summary}`,
            });
          } catch (err) {
            subSpinner.stop();
            printToolCard(name, 'error', 'err');
            state.messages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: `Error en subagente: ${err?.message || err}`,
            });
          }
          continue;
        }

        // 4. Guardar checkpoint antes de modificar archivos (/undo)
        if ((name === 'write_file' || name === 'edit_file') && parsedArgs.path) {
          const absPath = path.isAbsolute(parsedArgs.path)
            ? parsedArgs.path
            : path.resolve(cwd, parsedArgs.path);
          checkpoints.recordBeforeChange(absPath, name);
        }

        const res = await executeTool(name, parsedArgs, cwd, cfg.tokenSaver.maxToolOutputChars, cfg.disabledSkills);
        printToolCard(name, res.ok ? 'completado' : 'error', res.ok ? 'ok' : 'err');

        state.messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: res.output,
        });
      }

      // Si se alcanzó el límite de pasos en medio de la tarea, avisar siempre
      // y permitir continuar sin gastar un mensaje manual.
      if (step + 1 >= stepLimit && !finishedNaturally) {
        const isEs = getLanguage() === 'es';
        printWarn(
          isEs
            ? `Límite de ${stepLimit} pasos alcanzado. La tarea NO ha terminado todavía.`
            : `Reached the ${stepLimit}-step limit. The task is NOT finished yet.`
        );
        if (rl && !isGoalRound) {
          const ans = await askQuestion(
            rl,
            `    ${C.cyan}${isEs ? '¿Continuar con 25 pasos más? [S/n]:' : 'Continue for 25 more steps? [Y/n]:'}${C.reset} `
          );
          const norm = ans.trim().toLowerCase();
          if (norm === '' || isYesResponse(norm)) {
            stepLimit += 25;
            printInfo(isEs ? `Continuando (nuevo límite: ${stepLimit} pasos)...` : `Continuing (new limit: ${stepLimit} steps)...`);
          } else {
            printWarn(
              isEs
                ? 'Tarea pausada. Escribe "continúa" cuando quieras retomarla.'
                : 'Task paused. Type "continue" whenever you want to resume.'
            );
          }
        }
      }
    }

    persistSession();

    // Auto-titular la sesión en segundo plano tras el primer intercambio
    const plainUserText = typeof userText === 'string'
      ? userText
      : Array.isArray(userText)
        ? userText.filter((p) => p?.type === 'text' && p.text).map((p) => p.text).join(' ')
        : '';
    if (!state.sessionTitle && lastAssistantContent && !plainUserText.startsWith('[MODO GOAL')) {
      const capturedSessionId = state.sessionId;
      generateSessionTitle({
        apiKey: cfg.apiKey,
        auth,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        userText: plainUserText || 'Screenshot analysis',
        assistantText: lastAssistantContent,
      }).then((title) => {
        if (!title) return;
        if (state.sessionId === capturedSessionId && !state.sessionTitle) {
          state.sessionTitle = title;
          persistSession();
        } else {
          const saved = loadSession(capturedSessionId);
          if (saved && !saved.title) {
            saved.title = title;
            saveSession(saved);
          }
        }
      });
    }

    const ctxUsed = estimateMessagesTokens(state.messages);
    printStatusLine({
      model: cfg.model,
      contextUsed: ctxUsed,
      contextWindow: modelInfo.contextWindow,
      savedTokens: state.totalSavedTokens,
      cacheHitRate: getCacheHitRate(),
      costUsd: state.totalCostUsd,
      autoCompact: cfg.compaction.auto,
      saverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
    });
    return lastAssistantContent;
  };

  /**
   * Modo /goal: el agente ejecuta y verifica en bucle hasta comprobar
   * con evidencia real (tests, checks, ejecución) que la tarea funciona.
   */
  const runGoalLoop = async (goalText, rl) => {
    const MAX_ROUNDS = 5;
    printInfo(`GOAL activado: "${goalText}" (máx ${MAX_ROUNDS} rondas de verificación)`);

    let prompt = [
      `[MODO GOAL ACTIVADO]`,
      `Objetivo: ${goalText}`,
      ``,
      `Instrucciones estrictas:`,
      `1. No te detengas hasta completar la tarea Y comprobar con herramientas reales (run_command, read_file, etc.) que realmente funciona.`,
      `2. Si algo falla en la verificación, corrígelo y vuelve a verificar.`,
      `3. Solo cuando hayas verificado que TODO funciona correctamente, incluye al final de tu respuesta exactamente la etiqueta: [GOAL_VERIFIED]`,
      `4. Si falta algo o hay un error pendiente, NO incluyas [GOAL_VERIFIED] y explica qué falta.`,
    ].join('\n');

    for (let round = 1; round <= MAX_ROUNDS; round++) {
      console.log(`\n${C.bold}${C.indigo}── Goal · Ronda ${round}/${MAX_ROUNDS} (effort: max) ──${C.reset}`);
      const output = await runAgentTurn(prompt, rl, 25, 'max', true);
      if (typeof output === 'string' && output.includes('[GOAL_VERIFIED]')) {
        printSuccess(`GOAL verificado y completado en la ronda ${round}.`);
        return;
      }
      if (round < MAX_ROUNDS) {
        printWarn(`Aún sin verificación confirmada. Continuando ronda ${round + 1}/${MAX_ROUNDS}...`);
        prompt = [
          `[VERIFICACIÓN DE GOAL — Ronda ${round + 1}/${MAX_ROUNDS}]`,
          `Objetivo pendiente: ${goalText}`,
          `Aún no incluiste [GOAL_VERIFIED]. Comprueba con herramientas reales (ejecuta checks/tests/comandos o inspecciona el resultado) que la tarea realmente funciona.`,
          `Si detectas algún fallo, arréglalo y vuelve a probar. Cuando esté verificado al 100%, termina tu respuesta con [GOAL_VERIFIED].`,
        ].join('\n');
      }
    }
    printWarn(`Se alcanzó el límite de ${MAX_ROUNDS} rondas sin confirmación [GOAL_VERIFIED]. Revisa el estado y usa /goal si quieres continuar.`);
  };

  // Modo one-shot (-p "...")
  if (args.prompt) {
    await runAgentTurn(args.prompt, null);
    return;
  }

  // Modo TUI interactiva
  clearScreen();
  const initialInfo = getModelInfo(cfg.model);
  printBanner({
    model: cfg.model,
    contextUsed: estimateMessagesTokens(state.messages),
    contextWindow: initialInfo.contextWindow,
    tokenSaverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
    autoCompact: cfg.compaction.auto,
    cwd,
  });

  const doAccountLogin = async () => {
    const spinner = createSpinner('Esperando inicio de sesión en el navegador...');
    try {
      const newAuth = await loginWithDeepSeekAccount({
        onUrl: (url) => {
          printInfo(`Abriendo navegador para iniciar sesión en DeepSeek:`);
          console.log(`  ${C.cyan}${url}${C.reset}\n`);
          spinner.start();
        },
        onStatus: () => {},
      });
      spinner.stop();
      auth = newAuth;
      const who = auth.user?.email || auth.user?.name || 'cuenta DeepSeek';
      printSuccess(`Sesión iniciada correctamente como: ${who}`);
      return true;
    } catch (err) {
      spinner.stop();
      printError(`No se pudo iniciar sesión: ${err?.message || err}`);
      return false;
    }
  };

  const SLASH_NAMES = [
    { name: '/new' },
    { name: '/sessions' },
    { name: '/tabs' },
    { name: '/workspace' },
    { name: '/goal', needsArg: true },
    { name: '/model' },
    { name: '/effort' },
    { name: '/skill', needsArg: false },
    { name: '/skills' },
    { name: '/plan' },
    { name: '/permissions' },
    { name: '/undo' },
    { name: '/init' },
    { name: '/compact' },
    { name: '/saver' },
    { name: '/stats' },
    { name: '/cost' },
    { name: '/language' },
    { name: '/login' },
    { name: '/logout' },
    { name: '/whoami' },
    { name: '/key', needsArg: true },
    { name: '/load', needsArg: true },
    { name: '/export', needsArg: false },
    { name: '/clear' },
    { name: '/help' },
    { name: '/exit' },
  ];

  const getSlashCatalog = () =>
    SLASH_NAMES.map((item) => ({ ...item, description: cmdDesc(item.name) }));

  const promptHistory = [];
  const rl = {};

  if (auth?.token) {
    // Ya autenticado: interfaz limpia sin imprimir el correo al iniciar
  } else if (cfg.apiKey) {
    // Autenticado con API Key
  } else {
    const choice = await interactiveSelect(
      'Inicia sesión para usar DeepSeek Code CLI:',
      [
        { value: 'account', label: 'Iniciar sesión con cuenta DeepSeek', description: 'Abre el navegador para autenticarte igual que DeepSeek Harness (recomendado).' },
        { value: 'apikey', label: 'Usar API Key (DEEPSEEK_API_KEY)', description: 'Ingresa manualmente una clave sk-... de platform.deepseek.com.' },
        { value: 'skip', label: 'Continuar sin iniciar sesión', description: 'Podrás usar /login o /key más tarde.' },
      ],
      'account'
    );
    if (choice === 'account') {
      await doAccountLogin();
    } else if (choice === 'apikey') {
      const entered = await askQuestion(rl, `\n${C.cyan}Pega tu DEEPSEEK_API_KEY:${C.reset} `);
      if (entered.trim()) {
        cfg.apiKey = entered.trim();
        saveConfig(cfg);
        printSuccess(`API Key guardada en ${CONFIG_FILE}`);
      }
    } else {
      printWarn('Sin sesión activa. Usa /login para iniciar sesión con tu cuenta o /key <tu-clave>.');
    }
  }

  const startNewSession = (clearOldPlan = false) => {
    if (clearOldPlan && state.sessionId) {
      deleteTempPlanFile(state.sessionId);
    }
    state.sessionId = createSessionId();
    state.sessionTitle = null;
    state.taskPlan = null;
    state.messages = [{ role: 'system', content: buildSystemPrompt(cwd, cfg.permissions.mode, cfg.disabledSkills) }];
    state.totalPromptTokens = 0;
    state.totalCacheHitTokens = 0;
    state.totalCacheMissTokens = 0;
    state.totalCompletionTokens = 0;
    state.totalSavedTokens = 0;
    state.lastRequestTokensSaved = 0;
    state.compactionSavedTokens = 0;
    state.compactionsCount = 0;
    state.subagentsCount = 0;
    state.totalCostUsd = 0;
    clearScreen();
    const info = getModelInfo(cfg.model);
    printBanner({
      model: cfg.model,
      contextUsed: estimateMessagesTokens(state.messages),
      contextWindow: info.contextWindow,
      tokenSaverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
      autoCompact: cfg.compaction.auto,
      cwd,
    });
    printSuccess(t('newSessionOk'));
  };

  const openLoadedSession = (loaded) => {
    state.sessionId = loaded.id;
    state.sessionTitle = loaded.title || null;
    state.taskPlan = loadTempPlanFile(loaded.id) || loaded.taskPlan || null;
    if (loaded.cwd && fs.existsSync(loaded.cwd)) {
      cwd = path.resolve(loaded.cwd);
    }
    state.messages = loaded.messages || [{ role: 'system', content: buildSystemPrompt(cwd, cfg.permissions.mode, cfg.disabledSkills) }];
    state.totalPromptTokens = loaded.stats?.totalPromptTokens || 0;
    state.totalCacheHitTokens = loaded.stats?.totalCacheHitTokens || 0;
    state.totalCacheMissTokens =
      loaded.stats?.totalCacheMissTokens ??
      Math.max(0, state.totalPromptTokens - state.totalCacheHitTokens);
    state.totalCompletionTokens = loaded.stats?.totalCompletionTokens || 0;
    state.totalSavedTokens = loaded.stats?.totalSavedTokens || 0;
    state.lastRequestTokensSaved = loaded.stats?.lastRequestTokensSaved || 0;
    state.compactionSavedTokens = loaded.stats?.compactionSavedTokens || 0;
    state.compactionsCount = loaded.stats?.compactionsCount || 0;
    state.totalCostUsd = loaded.stats?.totalCostUsd || 0;

    const info = getModelInfo(cfg.model);
    const ctxUsed = estimateMessagesTokens(state.messages);
    clearScreen();
    printBanner({
      model: cfg.model,
      contextUsed: ctxUsed,
      contextWindow: info.contextWindow,
      tokenSaverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
      autoCompact: cfg.compaction.auto,
      cwd,
    });
    const label = loaded.title ? `${loaded.title} (${loaded.id})` : loaded.id;
    printSuccess(t('loadedSessionOk', label));
    printConversationHistory(state.messages, loaded.model || cfg.model);
    printStatusLine({
      model: cfg.model,
      contextUsed: ctxUsed,
      contextWindow: info.contextWindow,
      savedTokens: state.totalSavedTokens,
      cacheHitRate: getCacheHitRate(),
      costUsd: state.totalCostUsd,
      autoCompact: cfg.compaction.auto,
      saverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
    });
  };

  const getTabSessions = () => {
    const recent = listSessions(4);
    const tabs = [];
    const hasCurrent = recent.some((s) => s.id === state.sessionId);
    if (!hasCurrent) {
      tabs.push({
        id: state.sessionId,
        title: state.sessionTitle || t('newSessionTitle'),
      });
    }
    for (const s of recent) {
      tabs.push({
        id: s.id,
        title: s.id === state.sessionId ? (state.sessionTitle || s.title || s.id) : (s.title || s.preview || s.id),
      });
    }
    return tabs.slice(0, 4);
  };

  // Por defecto desactivadas para permitir selección con mouse, clic derecho copiar y scroll nativo.
  // Se pueden activar en cualquier momento con: /tabs on
  let tabsEnabled = false;

  while (true) {
    let line;
    try {
      line = await readPromptWithSlashPalette({
        model: cfg.model,
        commands: getSlashCatalog(),
        history: promptHistory,
        tabs: getTabSessions(),
        activeSessionId: state.sessionId,
        enableTabs: tabsEnabled,
      });
    } catch {
      break;
    }

    if (line && typeof line === 'object' && line.__tabAction) {
      if (line.__tabAction === 'new') {
        startNewSession();
      } else if (line.__tabAction === 'session' && line.sessionId && line.sessionId !== state.sessionId) {
        const loaded = loadSession(line.sessionId);
        if (loaded) {
          openLoadedSession(loaded);
        } else {
          printError(`No se encontró la sesión "${line.sessionId}".`);
        }
      }
      continue;
    }

    if (line && typeof line === 'object' && line.__promptWithImages) {
      const modelInfo = getModelInfo(cfg.model);
      const isEs = getLanguage() === 'es';
      if (!modelInfo?.supportsVision) {
        printWarn(
          isEs
            ? `El modelo "${cfg.model}" no soporta visión. Cambia a deepseek-flash con /model para analizar capturas.`
            : `Model "${cfg.model}" does not support vision. Switch to deepseek-flash with /model to analyze screenshots.`
        );
        continue;
      }
      const promptText =
        line.text?.trim() ||
        (isEs ? 'Analiza esta captura de pantalla.' : 'Analyze this screenshot.');
      const multimodalContent = [
        { type: 'text', text: promptText },
        ...line.images.map((img) => ({
          type: 'image_url',
          image_url: { url: img.dataUrl },
        })),
      ];
      await runAgentTurn(multimodalContent, rl);
      continue;
    }

    const input = (line || '').trim();
    if (!input) continue;
    if (promptHistory[promptHistory.length - 1] !== input) {
      promptHistory.push(input);
      if (promptHistory.length > 100) promptHistory.shift();
    }

    if (input.startsWith('/')) {
      const [cmd, ...rest] = input.split(/\s+/);
      const arg = rest.join(' ').trim();

      if (cmd === '/exit' || cmd === '/quit' || cmd === '/q') {
        printInfo(t('goodbyeMsg'));
        break;
      }

      if (cmd === '/language' || cmd === '/lang') {
        let nextLang = null;
        if (arg === 'en' || arg === 'english' || arg === 'inglés' || arg === 'ingles') nextLang = 'en';
        else if (arg === 'es' || arg === 'spanish' || arg === 'español' || arg === 'espanol') nextLang = 'es';
        else {
          const picked = await interactiveSelect(
            t('langPromptTitle'),
            getLanguageOptions(getLanguage()),
            getLanguage()
          );
          if (!picked) {
            printInfo(t('cancelMsg'));
            continue;
          }
          nextLang = picked;
        }
        cfg.language = setLanguage(nextLang);
        saveConfig(cfg);
        const displayName = getLanguageOptions(cfg.language).find((o) => o.value === cfg.language)?.label || cfg.language;
        clearScreen();
        const info = getModelInfo(cfg.model);
        printBanner({
          model: cfg.model,
          contextUsed: estimateMessagesTokens(state.messages),
          contextWindow: info.contextWindow,
          tokenSaverMode: cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off',
          autoCompact: cfg.compaction.auto,
        });
        printSuccess(t('langChanged', displayName));
        continue;
      }

      if (cmd === '/help') {
        printHelp();
        continue;
      }

      if (cmd === '/clear' || cmd === '/new') {
        startNewSession(cmd === '/clear');
        continue;
      }

      if (cmd === '/workspace') {
        const switchToWorkspace = (targetPath) => {
          const abs = registerWorkspace(targetPath);
          cwd = abs;
          refreshSystemPrompt();
          printSuccess(`Workspace activo: ${abs}`);
        };

        if (arg) {
          const resolved = path.isAbsolute(arg) ? arg : path.resolve(cwd, arg);
          if (!fs.existsSync(resolved)) {
            const createAns = await askQuestion(
              rl,
              `    ${C.amber}La carpeta no existe. ¿Crearla en "${resolved}"? [s/N]: ${C.reset}`
            );
            if (!isYesResponse(createAns)) {
              printInfo('Operación cancelada.');
              continue;
            }
            fs.mkdirSync(resolved, { recursive: true });
            printSuccess(`Carpeta creada: ${resolved}`);
          } else if (!fs.statSync(resolved).isDirectory()) {
            printError(`La ruta no es un directorio: ${resolved}`);
            continue;
          }
          switchToWorkspace(resolved);
          continue;
        }

        const savedList = Array.from(new Set([cwd, ...(cfg.workspaces || [])]))
          .filter((p) => fs.existsSync(p));

        const items = [
          {
            value: '__create__',
            label: '+ Crear nuevo workspace (carpeta nueva)',
            description: 'Crea una carpeta nueva y la establece como workspace activo.',
          },
          {
            value: '__open__',
            label: '+ Abrir carpeta existente...',
            description: 'Ingresa la ruta de un proyecto existente.',
          },
          ...savedList.map((w) => ({
            value: w,
            label: path.basename(w) || w,
            description: w,
          })),
        ];

        const picked = await interactiveSelect('Selector de Workspace:', items, cwd);
        if (!picked) {
          printInfo('Selección cancelada.');
          continue;
        }

        if (picked === '__create__') {
          const rawPath = (await askQuestion(rl, `\n${C.cyan}Ruta del nuevo workspace:${C.reset} `)).trim();
          if (!rawPath) {
            printInfo('Operación cancelada.');
            continue;
          }
          const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(cwd, rawPath);
          try {
            fs.mkdirSync(resolved, { recursive: true });
            switchToWorkspace(resolved);
          } catch (err) {
            printError(`No se pudo crear la carpeta: ${err?.message || err}`);
          }
          continue;
        }

        if (picked === '__open__') {
          const rawPath = (await askQuestion(rl, `\n${C.cyan}Ruta de la carpeta existente:${C.reset} `)).trim();
          if (!rawPath) {
            printInfo('Operación cancelada.');
            continue;
          }
          const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(cwd, rawPath);
          if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
            printError(`Directorio no encontrado: ${resolved}`);
            continue;
          }
          switchToWorkspace(resolved);
          continue;
        }

        switchToWorkspace(picked);
        continue;
      }

      if (cmd === '/model') {
        if (arg) {
          try {
            const m = assertDeepSeekModel(arg);
            cfg.model = m.id;
            saveConfig(cfg);
            printSuccess(`Modelo cambiado a ${m.id} (${m.label}).`);
          } catch (err) {
            printError(err.message);
          }
          continue;
        }
        const picked = await interactiveSelect(
          'Selecciona un modelo DeepSeek (EXCLUSIVO):',
          DEEPSEEK_MODELS.map((m) => ({
            value: m.id,
            label: `${m.id} — ${m.label}`,
            description: m.description,
          })),
          cfg.model
        );
        if (picked) {
          cfg.model = assertDeepSeekModel(picked).id;
          saveConfig(cfg);
          printSuccess(`Modelo activo: ${cfg.model}`);
        } else {
          printInfo('Selección cancelada.');
        }
        continue;
      }

      if (cmd === '/compact') {
        if (arg === 'auto on') {
          cfg.compaction.auto = true;
          saveConfig(cfg);
          printSuccess('Auto-compresor ACTIVADO.');
        } else if (arg === 'auto off') {
          cfg.compaction.auto = false;
          saveConfig(cfg);
          printWarn('Auto-compresor DESACTIVADO.');
        } else {
          await runCompaction('manual');
        }
        continue;
      }

      if (cmd === '/saver') {
        if (['off', 'balanced', 'aggressive'].includes(arg)) {
          cfg.tokenSaver.enabled = arg !== 'off';
          cfg.tokenSaver.mode = arg;
          saveConfig(cfg);
          printSuccess(`Token Saver configurado en modo: ${arg.toUpperCase()}`);
        } else {
          const picked = await interactiveSelect(
            'Modo del Ahorrador de Tokens:',
            [
              { value: 'aggressive', label: 'aggressive', description: 'Máximo ahorro: poda rápida y salidas más cortas.' },
              { value: 'balanced', label: 'balanced', description: 'Equilibrio ideal entre ahorro y detalle de código.' },
              { value: 'off', label: 'off', description: 'Desactivado (envía todo el historial sin podar).' },
            ],
            cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off'
          );
          if (picked) {
            cfg.tokenSaver.enabled = picked !== 'off';
            cfg.tokenSaver.mode = picked;
            saveConfig(cfg);
            printSuccess(`Token Saver configurado en modo: ${picked.toUpperCase()}`);
          }
        }
        continue;
      }

      if (cmd === '/login') {
        await doAccountLogin();
        continue;
      }

      if (cmd === '/logout') {
        const removed = clearAuth();
        auth = null;
        if (removed) printSuccess('Sesión de cuenta DeepSeek cerrada.');
        else printInfo('No había ninguna sesión de cuenta activa.');
        continue;
      }

      if (cmd === '/whoami') {
        if (auth?.token) {
          const who = auth.user?.email || auth.user?.name || 'Cuenta DeepSeek';
          printSuccess(`Sesión activa: ${who} (origin: ${auth.origin})`);
        } else if (cfg.apiKey) {
          printInfo(`Autenticado con API Key (${cfg.apiKey.slice(0, 6)}••••).`);
        } else {
          printWarn('No autenticado. Usa /login o /key <tu-clave>.');
        }
        continue;
      }

      if (cmd === '/key') {
        if (!arg) {
          printInfo('Uso: /key sk-tu-clave-deepseek');
        } else {
          cfg.apiKey = arg;
          saveConfig(cfg);
          printSuccess(`API Key guardada en ${CONFIG_FILE}`);
        }
        continue;
      }

      if (cmd === '/goal') {
        if (!arg) {
          printInfo('Uso: /goal <descripción clara de la tarea y cómo verificarla>');
        } else {
          await runGoalLoop(arg, rl);
        }
        continue;
      }

      if (cmd === '/plan') {
        sessionBypass = false;
        if (arg === 'on' || (!arg && cfg.permissions.mode !== 'plan')) {
          cfg.permissions.mode = 'plan';
          saveConfig(cfg);
          refreshSystemPrompt();
          printSuccess('Modo PLAN activado (solo lectura: explora y planifica sin modificar archivos).');
        } else {
          cfg.permissions.mode = 'default';
          saveConfig(cfg);
          refreshSystemPrompt();
          printSuccess('Modo PLAN desactivado (permisos: default).');
        }
        continue;
      }

      if (cmd === '/permissions') {
        if (PERMISSION_MODES.includes(arg)) {
          sessionBypass = false;
          cfg.permissions.mode = arg;
          saveConfig(cfg);
          refreshSystemPrompt();
          printSuccess(`Modo de permisos cambiado a: ${arg}`);
          if (arg === 'bypassPermissions') {
            printWarn('Nota: bypassPermissions no es un sandbox y no frena comandos destructivos como rm -rf ~ o find / -delete.');
          }
        } else {
          const picked = await interactiveSelect(
            'Modo de permisos granulares (estilo Claude Code):',
            [
              { value: 'default', label: 'default', description: 'Lectura/web permitidas; ediciones y comandos piden confirmación.' },
              { value: 'acceptEdits', label: 'acceptEdits', description: 'Ediciones automáticas; comandos siguen pidiendo confirmación.' },
              { value: 'plan', label: 'plan', description: 'Solo lectura: bloquea modificaciones y comandos de shell.' },
              { value: 'bypassPermissions', label: 'bypassPermissions', description: 'No es un sandbox: no frena comandos destructivos fuera de deny.' },
            ],
            getEffectivePermissions().mode
          );
          if (picked) {
            sessionBypass = false;
            cfg.permissions.mode = picked;
            saveConfig(cfg);
            refreshSystemPrompt();
            printSuccess(`Modo de permisos activo: ${picked}`);
          }
        }
        continue;
      }

      if (cmd === '/effort') {
        if (['low', 'high', 'max'].includes(arg)) {
          cfg.reasoningEffort = arg;
          saveConfig(cfg);
          printSuccess(`reasoning_effort configurado en: ${arg}`);
        } else {
          const picked = await interactiveSelect(
            'Nivel de razonamiento (reasoning_effort):',
            [
              { value: 'low', label: 'low', description: 'Rápido y económico para tareas triviales o consultas.' },
              { value: 'high', label: 'high', description: 'Razonamiento equilibrado para features y bugs.' },
              { value: 'max', label: 'max', description: 'Máximo esfuerzo (se usa automáticamente en /goal).' },
            ],
            cfg.reasoningEffort || 'low'
          );
          if (picked) {
            cfg.reasoningEffort = picked;
            saveConfig(cfg);
            printSuccess(`reasoning_effort activo: ${picked}`);
          }
        }
        continue;
      }

      if (cmd === '/skill' || cmd === '/skills') {
        const isEs = getLanguage() === 'es';
        const parts = arg.split(/\s+/).filter(Boolean);
        const sub = (parts[0] || '').toLowerCase();
        const subArg = parts.slice(1).join(' ').trim();

        const readMultiline = async (label) => {
          console.log(`\n${C.cyan}${label}${C.reset}`);
          console.log(
            C.muted +
              (isEs
                ? 'Escribe las instrucciones línea por línea. Escribe FIN en una línea sola para terminar.'
                : 'Type instructions line by line. Type END on its own line to finish.') +
              C.reset
          );
          const lines = [];
          while (true) {
            const l = await askQuestion(rl, `${C.muted}...${C.reset} `);
            if (l.trim() === 'FIN' || l.trim() === 'END') break;
            lines.push(l);
          }
          return lines.join('\n').trim();
        };

        const printSkillSummary = () => {
          const userSkills = listUserSkills(cfg.disabledSkills);
          const sum = getUserSkillsTokenSummary(userSkills);
          const title = isEs ? 'Resumen de tus Skills' : 'Your Skills Summary';
          box(title, [
            isEs
              ? `${C.slate}Habilitadas:${C.reset} ${C.emerald}${sum.enabledCount}${C.reset} / ${sum.totalCount}`
              : `${C.slate}Enabled:${C.reset}     ${C.emerald}${sum.enabledCount}${C.reset} / ${sum.totalCount}`,
            isEs
              ? `${C.slate}Tokens en catálogo (activas):${C.reset} ${C.cyan}~${sum.catalogTokens} tok${C.reset}`
              : `${C.slate}Catalog tokens (enabled):${C.reset}     ${C.cyan}~${sum.catalogTokens} tok${C.reset}`,
            isEs
              ? `${C.slate}Tokens totales si se cargan:${C.reset}  ${C.white}~${sum.totalTokens} tok${C.reset} ${C.muted}(cuerpo: ~${sum.bodyTokens} tok)${C.reset}`
              : `${C.slate}Total tokens if loaded:${C.reset}       ${C.white}~${sum.totalTokens} tok${C.reset} ${C.muted}(body: ~${sum.bodyTokens} tok)${C.reset}`,
          ]);
          return userSkills;
        };

        // --- Subcomando: agregar / add / new ---
        if (sub === 'agregar' || sub === 'add' || sub === 'new') {
          const modePicked = await interactiveSelect(
            isEs ? '¿Cómo quieres agregar tu skill?' : 'How would you like to add your skill?',
            [
              {
                value: 'manual',
                label: isEs ? 'Crear manualmente' : 'Create manually',
                description: isEs
                  ? 'Ingresa nombre, descripción e instrucciones con formato SKILL.md.'
                  : 'Enter name, description, and instructions in SKILL.md format.',
              },
              {
                value: 'import',
                label: isEs ? 'Importar archivo SKILL.md' : 'Import SKILL.md file',
                description: isEs
                  ? 'Importa una skill existente desde una ruta en tu equipo.'
                  : 'Import an existing skill from a file path on your computer.',
              },
            ],
            'manual'
          );
          if (!modePicked) {
            printInfo(t('cancelMsg'));
            continue;
          }

          let res;
          if (modePicked === 'import') {
            const filePath = subArg || (await askQuestion(rl, `\n${C.cyan}${isEs ? 'Ruta del archivo SKILL.md:' : 'Path to SKILL.md file:'}${C.reset} `)).trim();
            res = importUserSkillFromFile(filePath);
          } else {
            const name = (await askQuestion(rl, `\n${C.cyan}${isEs ? 'Nombre de la skill (ej. mi-estilo):' : 'Skill name (e.g. my-style):'}${C.reset} `)).trim();
            const description = (await askQuestion(rl, `${C.cyan}${isEs ? 'Descripción (cuándo usarla):' : 'Description (when to use it):'}${C.reset} `)).trim();
            const body = await readMultiline(isEs ? 'Contenido de la skill (Markdown):' : 'Skill content (Markdown):');
            res = createUserSkill({ name, description, body });
          }

          if (!res.ok) {
            printError(res.error);
          } else {
            // Habilitada por defecto al agregarla
            cfg.disabledSkills = (cfg.disabledSkills || []).filter((n) => n !== res.name);
            saveConfig(cfg);
            refreshSystemPrompt();
            printSuccess(
              isEs
                ? `Skill "${res.name}" agregada y habilitada.`
                : `Skill "${res.name}" added and enabled.`
            );
            printSkillSummary();
          }
          continue;
        }

        // --- Subcomando: editar / edit ---
        if (sub === 'editar' || sub === 'edit') {
          const userSkills = listUserSkills(cfg.disabledSkills);
          if (userSkills.length === 0) {
            printInfo(
              isEs
                ? 'Aún no tienes skills propias. Usa /skill agregar para crear una.'
                : 'You have no custom skills yet. Use /skill add to create one.'
            );
            continue;
          }
          let targetName = subArg;
          if (!targetName) {
            targetName = await interactiveSelect(
              isEs ? 'Selecciona la skill a editar:' : 'Select the skill to edit:',
              userSkills.map((s) => ({
                value: s.name,
                label: `${s.enabled ? `${C.emerald}✔${C.reset}` : `${C.muted}○${C.reset}`} ${s.name}`,
                description: `${s.description} (~${s.totalTokens} tok)`,
              })),
              userSkills[0].name
            );
          }
          if (!targetName) {
            printInfo(t('cancelMsg'));
            continue;
          }
          const found = userSkills.find((s) => s.name === targetName || s.slug === targetName);
          if (!found) {
            printError(isEs ? `No se encontró tu skill "${targetName}".` : `Custom skill "${targetName}" not found.`);
            continue;
          }

          const editField = await interactiveSelect(
            isEs ? `¿Qué quieres editar en "${found.name}"?` : `What would you like to edit in "${found.name}"?`,
            [
              { value: 'description', label: isEs ? 'Descripción' : 'Description', description: found.description },
              { value: 'body', label: isEs ? 'Contenido (instrucciones)' : 'Body (instructions)', description: isEs ? 'Reemplaza el cuerpo Markdown.' : 'Replace the Markdown body.' },
              { value: 'import', label: isEs ? 'Reemplazar desde archivo SKILL.md' : 'Replace from SKILL.md file', description: isEs ? 'Sobrescribe usando un archivo local.' : 'Overwrite using a local file.' },
            ],
            'description'
          );
          if (!editField) {
            printInfo(t('cancelMsg'));
            continue;
          }

          let updRes;
          if (editField === 'description') {
            const newDesc = (await askQuestion(rl, `\n${C.cyan}${isEs ? 'Nueva descripción:' : 'New description:'}${C.reset} `)).trim();
            updRes = updateUserSkill({ name: found.name, description: newDesc });
          } else if (editField === 'body') {
            const newBody = await readMultiline(isEs ? 'Nuevo contenido (Markdown):' : 'New content (Markdown):');
            updRes = updateUserSkill({ name: found.name, body: newBody });
          } else {
            const filePath = (await askQuestion(rl, `\n${C.cyan}${isEs ? 'Ruta del archivo SKILL.md:' : 'Path to SKILL.md file:'}${C.reset} `)).trim().replace(/^["']|["']$/g, '');
            if (!fs.existsSync(filePath)) {
              printError(isEs ? `Archivo no encontrado: ${filePath}` : `File not found: ${filePath}`);
              continue;
            }
            const raw = fs.readFileSync(filePath, 'utf8');
            const m = /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/.exec(raw);
            const nextDesc = m ? ((/^description:\s*(.+)$/m.exec(m[1]) || [])[1] || found.description).trim().replace(/^["']|["']$/g, '') : found.description;
            const nextBody = m ? (m[2] || '').trim() : raw.trim();
            updRes = updateUserSkill({ name: found.name, description: nextDesc, body: nextBody });
          }

          if (!updRes.ok) {
            printError(updRes.error);
          } else {
            refreshSystemPrompt();
            printSuccess(isEs ? `Skill "${found.name}" actualizada.` : `Skill "${found.name}" updated.`);
            printSkillSummary();
          }
          continue;
        }

        // --- Subcomando: eliminar / delete / remove / rm ---
        if (sub === 'eliminar' || sub === 'delete' || sub === 'remove' || sub === 'rm') {
          const userSkills = listUserSkills(cfg.disabledSkills);
          if (userSkills.length === 0) {
            printInfo(
              isEs
                ? 'Aún no tienes skills propias para eliminar.'
                : 'You have no custom skills to delete.'
            );
            continue;
          }
          let targetName = subArg;
          if (!targetName) {
            targetName = await interactiveSelect(
              isEs ? 'Selecciona la skill a eliminar:' : 'Select the skill to delete:',
              userSkills.map((s) => ({
                value: s.name,
                label: `${s.enabled ? `${C.emerald}✔${C.reset}` : `${C.muted}○${C.reset}`} ${s.name}`,
                description: `${s.description} (~${s.totalTokens} tok)`,
              })),
              userSkills[0].name
            );
          }
          if (!targetName) {
            printInfo(t('cancelMsg'));
            continue;
          }
          const found = userSkills.find((s) => s.name === targetName || s.slug === targetName);
          if (!found) {
            printError(isEs ? `No se encontró tu skill "${targetName}".` : `Custom skill "${targetName}" not found.`);
            continue;
          }

          const ans = await askQuestion(
            rl,
            `\n${C.amber}${isEs ? `¿Eliminar tu skill "${found.name}"? [s/N]:` : `Delete your skill "${found.name}"? [y/N]:`}${C.reset} `
          );
          if (!isYesResponse(ans)) {
            printInfo(t('cancelMsg'));
            continue;
          }
          const delRes = deleteUserSkill(found.name);
          if (!delRes.ok) {
            printError(delRes.error);
          } else {
            cfg.disabledSkills = (cfg.disabledSkills || []).filter((n) => n !== found.name);
            saveConfig(cfg);
            refreshSystemPrompt();
            printSuccess(isEs ? `Skill "${found.name}" eliminada.` : `Skill "${found.name}" deleted.`);
          }
          continue;
        }

        // --- Vista principal (/skill o /skills): solo skills del usuario, toggle con Enter y resumen de tokens ---
        while (true) {
          const userSkills = printSkillSummary();
          if (userSkills.length === 0) {
            printInfo(
              isEs
                ? 'Aún no tienes skills propias. Usa /skill agregar para crear o importar una.'
                : 'You have no custom skills yet. Use /skill add to create or import one.'
            );
            break;
          }
          const picked = await interactiveSelect(
            isEs
              ? 'Tus skills (Enter para activar/desactivar · Esc para salir):'
              : 'Your skills (Enter to enable/disable · Esc to close):',
            userSkills.map((s) => ({
              value: s.name,
              label: `${s.enabled ? `${C.emerald}✔${C.reset}` : `${C.muted}○${C.reset}`} ${s.name} ${C.muted}(~${s.totalTokens} tok)${C.reset}`,
              description: `${s.description} · ${s.enabled ? (isEs ? 'habilitada' : 'enabled') : (isEs ? 'deshabilitada' : 'disabled')}`,
            })),
            userSkills[0].name
          );
          if (!picked) break;
          const disabledSet = new Set(Array.isArray(cfg.disabledSkills) ? cfg.disabledSkills : []);
          if (disabledSet.has(picked)) {
            disabledSet.delete(picked);
            printSuccess(isEs ? `Skill "${picked}" habilitada.` : `Skill "${picked}" enabled.`);
          } else {
            disabledSet.add(picked);
            printWarn(isEs ? `Skill "${picked}" deshabilitada.` : `Skill "${picked}" disabled.`);
          }
          cfg.disabledSkills = Array.from(disabledSet);
          saveConfig(cfg);
          refreshSystemPrompt();
        }
        continue;
      }

      if (cmd === '/undo') {
        const undoRes = checkpoints.undoLast();
        if (undoRes.ok) {
          printSuccess(`Deshecho (${undoRes.toolName}): ${undoRes.path} → ${undoRes.action}. Quedan ${checkpoints.count()} checkpoints.`);
        } else {
          printInfo(undoRes.message);
        }
        continue;
      }

      if (cmd === '/init') {
        const initRes = initProjectMemoryFile(cwd);
        if (initRes.created) {
          refreshSystemPrompt();
          printSuccess(`Memoria de proyecto creada: ${initRes.path}`);
        } else {
          printInfo(initRes.reason);
        }
        continue;
      }

      if (cmd === '/stats' || cmd === '/cost') {
        const info = getModelInfo(cfg.model);
        const ctxUsed = estimateMessagesTokens(state.messages);
        const threshold = getCompactionThreshold(cfg.compaction, info.contextWindow);
        const missTotal = state.totalCacheMissTokens || Math.max(0, state.totalPromptTokens - state.totalCacheHitTokens);
        const lines = [
          `${C.slate}${t('statsSession').padEnd(32)}${C.reset} ${state.sessionId}`,
          `${C.slate}${t('statsModel').padEnd(32)}${C.reset} ${C.cyan}${cfg.model}${C.reset}`,
          `${C.slate}${t('statsPermissions').padEnd(32)}${C.reset} ${getEffectivePermissions().mode} (${cfg.permissions.allow.length} allow)`,
          `${C.slate}${t('statsContext').padEnd(32)}${C.reset} ${formatTokens(ctxUsed)} / ${formatTokens(info.contextWindow)} (auto-compact: ${formatTokens(threshold)})`,
          `${C.slate}${t('statsAvoidedCum').padEnd(32)}${C.reset} ${C.emerald}${formatTokens(state.totalSavedTokens)}${C.reset} (saver: ${cfg.tokenSaver.enabled ? cfg.tokenSaver.mode : 'off'})`,
          `${C.slate}${t('statsLastReqSaved').padEnd(32)}${C.reset} ${C.cyan}${formatTokens(state.lastRequestTokensSaved)}${C.reset}`,
        ];
        if (state.compactionsCount > 0 || state.compactionSavedTokens > 0) {
          lines.push(
            `${C.slate}${t('statsCompactionSaved').padEnd(32)}${C.reset} ${C.emerald}${formatTokens(state.compactionSavedTokens)}${C.reset} (${state.compactionsCount})`
          );
        }
        lines.push(
          `${C.slate}${t('statsCacheHit').padEnd(32)}${C.reset} ${getCacheHitRate()}% ${t('statsCacheDetail', formatTokens(state.totalCacheHitTokens), formatTokens(missTotal), formatTokens(state.totalPromptTokens))}`,
          `${C.slate}${t('statsOutput').padEnd(32)}${C.reset} ${formatTokens(state.totalCompletionTokens)}`,
          `${C.slate}${t('statsCheckpoints').padEnd(32)}${C.reset} ${checkpoints.count()} (/undo)`,
          `${C.slate}${t('statsCost').padEnd(32)}${C.reset} $${state.totalCostUsd.toFixed(5)} USD`
        );
        box(t('statsTitle'), lines);
        continue;
      }

      if (cmd === '/tabs') {
        if (arg === 'off') {
          tabsEnabled = false;
          printInfo(t('tabsOffMsg'));
        } else if (arg === 'on') {
          tabsEnabled = true;
          printSuccess(t('tabsOnMsg'));
        } else {
          tabsEnabled = !tabsEnabled;
          printInfo(tabsEnabled ? t('tabsOnMsg') : t('tabsOffMsg'));
        }
        continue;
      }

      if (cmd === '/sessions') {
        const list = listSessions(15);
        const picked = await interactiveSelect(
          t('sessionsPickerTitle'),
          [
            {
              value: '__new__',
              label: t('newSessionItemLabel'),
              description: t('newSessionItemDesc'),
            },
            ...list.map((s) => ({
              value: s.id,
              label: s.title
                ? `${s.title} · ${s.model} (${s.messagesCount} msgs)`
                : `${s.id} · ${s.model} (${s.messagesCount} msgs)`,
              description: s.title ? `${s.id} · ${s.preview || ''}` : (s.preview || t('noMessagesHint')),
            })),
          ],
          state.sessionId
        );
        if (!picked) {
          printInfo(t('cancelMsg'));
          continue;
        }
        if (picked === '__new__') {
          startNewSession();
          continue;
        }
        const loaded = loadSession(picked);
        if (!loaded) {
          printError(`No se encontró la sesión "${picked}".`);
        } else {
          openLoadedSession(loaded);
        }
        continue;
      }

      if (cmd === '/export' || cmd === '/exportar') {
        const isEs = getLanguage() === 'es';
        const visibleCount = state.messages.filter((m) => m.role !== 'system').length;
        if (visibleCount === 0) {
          printInfo(isEs ? 'Aún no hay mensajes para exportar.' : 'No messages to export yet.');
          continue;
        }
        try {
          const outPath = exportSessionToMarkdown({
            sessionId: state.sessionId,
            title: state.sessionTitle,
            model: cfg.model,
            cwd,
            messages: state.messages,
            stats: {
              totalPromptTokens: state.totalPromptTokens,
              totalCacheHitTokens: state.totalCacheHitTokens,
              totalCompletionTokens: state.totalCompletionTokens,
              totalSavedTokens: state.totalSavedTokens,
              totalCostUsd: state.totalCostUsd,
            },
            outputPath: arg || undefined,
          });
          printSuccess(
            isEs ? `Sesión exportada a: ${outPath}` : `Session exported to: ${outPath}`
          );
        } catch (err) {
          printError(
            isEs
              ? `Error al exportar sesión: ${err?.message || err}`
              : `Failed to export session: ${err?.message || err}`
          );
        }
        continue;
      }

      if (cmd === '/load') {
        if (!arg) {
          printInfo('Uso: /load <id-de-sesion>');
          continue;
        }
        const loaded = loadSession(arg);
        if (!loaded) {
          printError(`No se encontró la sesión "${arg}".`);
        } else {
          openLoadedSession(loaded);
        }
        continue;
      }

      printWarn(t('unknownCmd', cmd));
      continue;
    }

    await runAgentTurn(input, rl);
  }

  process.exit(0);
}
