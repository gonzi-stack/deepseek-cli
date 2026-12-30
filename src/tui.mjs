import readline from 'node:readline';
import { execSync } from 'node:child_process';
import { dibujarMini, animarMini } from './gatito.mjs';
import { t } from './i18n.mjs';

function readClipboardPayload() {
  try {
    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms,System.Drawing',
        'if ([System.Windows.Forms.Clipboard]::ContainsImage()) {',
        '  $img = [System.Windows.Forms.Clipboard]::GetImage()',
        '  $ms = New-Object System.IO.MemoryStream',
        '  $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)',
        '  $bytes = $ms.ToArray()',
        '  $ms.Dispose(); $img.Dispose()',
        '  if ($bytes.Length -le 5242880) {',
        '    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '    Write-Output ("IMG_PNG:" + [Convert]::ToBase64String($bytes))',
        '  } else {',
        '    Write-Output "IMG_TOO_LARGE"',
        '  }',
        '} elseif ([System.Windows.Forms.Clipboard]::ContainsText()) {',
        '  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        '  Write-Output ("TXT:" + [System.Windows.Forms.Clipboard]::GetText())',
        '}',
      ].join('; ');
      const raw = execSync(
        `powershell -NoProfile -NonInteractive -STA -Command "${psScript.replace(/"/g, '\\"')}"`,
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 6000, maxBuffer: 12 * 1024 * 1024 }
      ).replace(/\r\n/g, '\n');

      if (raw.startsWith('IMG_PNG:')) {
        const b64 = raw.slice('IMG_PNG:'.length).trim();
        if (b64) {
          const approxBytes = Math.floor((b64.length * 3) / 4);
          return {
            kind: 'image',
            dataUrl: `data:image/png;base64,${b64}`,
            sizeKb: Math.max(1, Math.round(approxBytes / 1024)),
          };
        }
      }
      if (raw.startsWith('IMG_TOO_LARGE')) {
        return { kind: 'error', message: 'Image exceeds 5 MB limit.' };
      }
      if (raw.startsWith('TXT:')) {
        return { kind: 'text', text: raw.slice(4) };
      }
      return { kind: 'empty' };
    }
    if (process.platform === 'darwin') {
      const txt = execSync('pbpaste', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 });
      return txt ? { kind: 'text', text: txt } : { kind: 'empty' };
    }
    const txt = execSync('xclip -o -selection clipboard', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
    return txt ? { kind: 'text', text: txt } : { kind: 'empty' };
  } catch {
    return { kind: 'empty' };
  }
}

function writeClipboardText(text) {
  try {
    if (process.platform === 'win32') {
      execSync(
        'powershell -NoProfile -NonInteractive -Command "$input | Set-Clipboard"',
        { input: String(text || ''), encoding: 'utf8', stdio: ['pipe', 'ignore', 'ignore'], timeout: 4000 }
      );
      return true;
    }
    if (process.platform === 'darwin') {
      execSync('pbcopy', { input: String(text || ''), encoding: 'utf8', stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 });
      return true;
    }
    execSync('xclip -selection clipboard', {
      input: String(text || ''),
      encoding: 'utf8',
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 3000,
    });
    return true;
  } catch {
    return false;
  }
}

// Paleta truecolor estilo DeepSeek / OpenCode
const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  cyan: '\x1b[38;2;56;189;248m',
  blue: '\x1b[38;2;77;107;254m',
  indigo: '\x1b[38;2;129;140;248m',
  emerald: '\x1b[38;2;52;211;153m',
  amber: '\x1b[38;2;251;191;36m',
  rose: '\x1b[38;2;251;113;133m',
  slate: '\x1b[38;2;148;163;184m',
  muted: '\x1b[38;2;100;116;139m',
  white: '\x1b[38;2;241;245;249m',
  bgPanel: '\x1b[48;2;15;23;42m',
};

export const theme = C;

export function getTermWidth() {
  return Math.max(60, Math.min(process.stdout.columns || 96, 110));
}

export function clearScreen() {
  // \x1b[2J limpia la pantalla visible, \x1b[3J limpia el scrollback y \x1b[H mueve el cursor a (1,1)
  process.stdout.write('\x1b[2J\x1b[3J\x1b[H');
}

export function formatTokens(n) {
  if (!n || n <= 0) return '0';
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function renderBar(ratio, width = 16) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  const empty = width - filled;
  const color = clamped >= 0.8 ? C.rose : clamped >= 0.6 ? C.amber : C.emerald;
  return `${color}${'█'.repeat(filled)}${C.muted}${'░'.repeat(empty)}${C.reset}`;
}

export function box(title, lines, borderColor = C.blue) {
  const w = getTermWidth() - 2;
  const topTitle = title ? ` ${title} ` : '';
  const padTop = Math.max(0, w - topTitle.replace(/\x1b\[[0-9;]*m/g, '').length - 1);
  console.log(`${borderColor}╭─${C.bold}${C.white}${topTitle}${C.reset}${borderColor}${'─'.repeat(padTop)}╮${C.reset}`);
  for (const line of lines) {
    const cleanLen = line.replace(/\x1b\[[0-9;]*m/g, '').length;
    const pad = Math.max(0, w - cleanLen - 1);
    console.log(`${borderColor}│${C.reset} ${line}${' '.repeat(pad)}${borderColor}│${C.reset}`);
  }
  console.log(`${borderColor}╰${'─'.repeat(w)}╯${C.reset}`);
}

export function printBanner({ model, contextUsed, contextWindow, tokenSaverMode, autoCompact, cwd }) {
  const ratio = contextWindow ? contextUsed / contextWindow : 0;
  const pct = Math.round(ratio * 100);
  const wsName = cwd ? cwd : '';
  const logo = [
    `${C.blue}  ██████╗ ███████╗███████╗██████╗ ███████╗███████╗███████╗██╗  ██╗${C.reset}`,
    `${C.indigo}  ██╔══██╗██╔════╝██╔════╝██╔══██╗██╔════╝██╔════╝██╔════╝██║ ██╔╝${C.reset}`,
    `${C.cyan}  ██║  ██║█████╗  █████╗  ██████╔╝███████╗█████╗  █████╗  █████╔╝ ${C.reset}`,
    `${C.cyan}  ██║  ██║██╔══╝  ██╔══╝  ██╔═══╝ ╚════██║██╔══╝  ██╔══╝  ██╔═██╗ ${C.reset}`,
    `${C.blue}  ██████╔╝███████╗███████╗██║     ███████║███████╗███████╗██║  ██╗${C.reset}`,
    `${C.muted}  ╚═════╝ ╚══════╝╚══════╝╚═╝     ╚══════╝╚══════╝╚══════╝╚═╝  ╚═╝${C.reset}`,
  ];
  console.log('\n\n\n\n');
  for (const l of logo) console.log(l);
  console.log('');

  const lines = [
    `${C.slate}${t('modelLabel').padEnd(11)}${C.reset} ${C.emerald}◆ ${model}${C.reset}  ${C.muted}│${C.reset}  ${C.cyan}Saver: ${tokenSaverMode.toUpperCase()}${C.reset}  ${C.muted}│${C.reset}  ${C.emerald}Auto-Compact: ${autoCompact ? 'ON' : 'OFF'}${C.reset}`,
    `${C.slate}${t('contextLabel').padEnd(11)}${C.reset} ${renderBar(ratio, 20)} ${C.white}${pct}%${C.reset} ${C.muted}(${formatTokens(contextUsed)} / ${formatTokens(contextWindow)})${C.reset}`,
    `${C.slate}${t('commandsLabel').padEnd(11)}${C.reset} ${C.white}/goal${C.reset}  ${C.white}/model${C.reset}  ${C.white}/language${C.reset}  ${C.white}/sessions${C.reset}  ${C.white}/undo${C.reset}  ${C.white}/compact${C.reset}  ${C.white}/help${C.reset}`,
  ];
  if (wsName) {
    lines.splice(1, 0, `${C.slate}Workspace:${C.reset}  ${C.white}${wsName}${C.reset}`);
  }
  box(t('statusBoxTitle'), lines);
  console.log('');
}

export function createMascotSpinner(label = 'Trabajando...') {
  let stopFn = null;
  return {
    start() {
      if (stopFn || !process.stdout.isTTY) return;
      stopFn = animarMini(180, label, '  ');
    },
    stop() {
      if (!stopFn) return;
      const fn = stopFn;
      stopFn = null;
      fn({ clear: true });
    },
  };
}

export function printInputHeader(model) {
  const w = getTermWidth() - 2;
  const label = ` ${model} `;
  const pad = Math.max(0, w - label.length - 2);
  console.log('');
  process.stdout.write(dibujarMini(0, '  '));
  console.log(`${C.blue}╭─${C.muted}${label}${C.blue}${'─'.repeat(pad)}╮${C.reset}`);
  // 1 línea vacía + 8 líneas del gatito mini + 1 línea del borde = 10 líneas
  return 10;
}

export function printStatusLine({ model, contextUsed, contextWindow, savedTokens, cacheHitRate, costUsd, autoCompact, saverMode }) {
  const ratio = contextWindow ? contextUsed / contextWindow : 0;
  const pct = Math.round(ratio * 100);
  const w = getTermWidth();
  console.log(`${C.muted}${'─'.repeat(w)}${C.reset}`);
  console.log(
    `${C.cyan}◆ ${model}${C.reset}` +
    ` ${C.muted}│${C.reset} ctx ${renderBar(ratio, 10)} ${pct}%` +
    ` ${C.muted}│${C.reset} ${C.emerald}${t('savedWord')} ${formatTokens(savedTokens)} tok${C.reset}` +
    ` ${C.muted}│${C.reset} ${t('cacheWord')} ${cacheHitRate}%` +
    ` ${C.muted}│${C.reset} ~$${costUsd.toFixed(4)}` +
    ` ${C.muted}│${C.reset} compact:${autoCompact ? 'auto' : 'off'} saver:${saverMode}`
  );
  console.log(`${C.muted}${'─'.repeat(w)}${C.reset}`);
}

export function printToolCard(name, detail, status = 'running') {
  const icon = status === 'ok' ? `${C.emerald}✔${C.reset}` : status === 'err' ? `${C.rose}✖${C.reset}` : `${C.amber}⚡${C.reset}`;
  console.log(`  ${icon} ${C.bold}${C.indigo}${name}${C.reset} ${C.muted}${detail}${C.reset}`);
}

export function printTaskChecklist(tasks = [], requirements = []) {
  if (!Array.isArray(tasks) || tasks.length === 0) return;
  const doneCount = tasks.filter((item) => item.status === 'done').length;
  const ratio = tasks.length > 0 ? doneCount / tasks.length : 0;
  const lines = [];

  if (Array.isArray(requirements) && requirements.length > 0) {
    lines.push(`${C.slate}${t('tasksReqsLabel')}${C.reset}`);
    for (const req of requirements.slice(0, 6)) {
      lines.push(`  ${C.cyan}•${C.reset} ${C.muted}${String(req).slice(0, 92)}${C.reset}`);
    }
    lines.push('');
  }

  lines.push(`${renderBar(ratio, 20)} ${C.white}${Math.round(ratio * 100)}%${C.reset} ${C.muted}(${doneCount}/${tasks.length})${C.reset}`);

  for (const item of tasks) {
    const title = String(item.title || '').slice(0, 84);
    if (item.status === 'done') {
      lines.push(`  ${C.emerald}✔${C.reset} ${C.muted}${title}${C.reset}`);
    } else if (item.status === 'in_progress') {
      lines.push(`  ${C.cyan}◐${C.reset} ${C.bold}${C.white}${title}${C.reset}`);
    } else if (item.status === 'failed') {
      lines.push(`  ${C.rose}✖${C.reset} ${C.rose}${title}${C.reset}`);
    } else {
      lines.push(`  ${C.muted}○ ${title}${C.reset}`);
    }
  }

  console.log('');
  box(t('tasksBoxTitle', doneCount, tasks.length), lines, C.indigo);
}

export function printConversationHistory(messages, model = 'deepseek-flash') {
  const visible = (messages || []).filter((m) => m.role !== 'system');
  if (visible.length === 0) {
    printInfo('Esta sesión aún no tiene mensajes.');
    return;
  }

  for (const m of visible) {
    if (m.role === 'user') {
      let content = '';
      if (typeof m.content === 'string') {
        content = m.content;
      } else if (Array.isArray(m.content)) {
        const texts = m.content.filter((p) => p?.type === 'text' && p.text).map((p) => p.text);
        const imgCount = m.content.filter((p) => p?.type === 'image_url').length;
        if (imgCount > 0) texts.push(`[${imgCount} image${imgCount > 1 ? 's' : ''} attached]`);
        content = texts.join(' ');
      }
      if (m._isCompactionSummary || content.startsWith('<conversation_compaction_summary>')) {
        console.log(`\n${C.amber}◆ Resumen de compactación previa${C.reset}`);
        const clean = content
          .replace(/<\/?conversation_compaction_summary>/g, '')
          .trim();
        if (clean) console.log(`${C.muted}${clean}${C.reset}`);
      } else {
        console.log(`\n${C.bold}${C.blue}>${C.reset} ${C.white}${content}${C.reset}`);
      }
      continue;
    }

    if (m.role === 'assistant') {
      if (m._isCompactionSummary) continue;
      if (typeof m.content === 'string' && m.content.trim()) {
        console.log(`\n${C.bold}${C.cyan}DeepSeek${C.reset} ${C.muted}(${model})${C.reset}`);
        console.log(m.content);
      }
      if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        for (const tc of m.tool_calls) {
          const name = tc.function?.name || 'tool';
          let preview = '';
          try {
            const parsed = JSON.parse(tc.function?.arguments || '{}');
            preview = parsed.path || parsed.command || parsed.query || parsed.url || parsed.role || parsed.name || '';
          } catch {
            preview = '';
          }
          printToolCard(name, String(preview).slice(0, 72), 'ok');
        }
      }
    }
  }
  console.log('');
}

export function printDiffPreview(target, replacement, maxLines = 12) {
  const delLines = String(target ?? '').split(/\r?\n/);
  const addLines = String(replacement ?? '').split(/\r?\n/);
  console.log(`    ${C.muted}┌─ Vista previa del diff ─────────────────────────${C.reset}`);
  delLines.slice(0, maxLines).forEach((l) => {
    console.log(`    ${C.muted}│${C.reset} ${C.rose}- ${l.slice(0, 88)}${C.reset}`);
  });
  if (delLines.length > maxLines) {
    console.log(`    ${C.muted}│ ... (${delLines.length - maxLines} líneas eliminadas más)${C.reset}`);
  }
  addLines.slice(0, maxLines).forEach((l) => {
    console.log(`    ${C.muted}│${C.reset} ${C.emerald}+ ${l.slice(0, 88)}${C.reset}`);
  });
  if (addLines.length > maxLines) {
    console.log(`    ${C.muted}│ ... (${addLines.length - maxLines} líneas añadidas más)${C.reset}`);
  }
  console.log(`    ${C.muted}└─────────────────────────────────────────────────${C.reset}`);
}

export function printInfo(msg) {
  console.log(`${C.cyan}ℹ${C.reset} ${msg}`);
}

export function printSuccess(msg) {
  console.log(`${C.emerald}✔${C.reset} ${msg}`);
}

export function printWarn(msg) {
  console.log(`${C.amber}⚠${C.reset} ${msg}`);
}

export function printError(msg) {
  console.log(`${C.rose}✖${C.reset} ${msg}`);
}

export function createSpinner(label = 'Pensando...') {
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let idx = 0;
  let timer = null;
  let active = false;
  return {
    start() {
      if (active || !process.stdout.isTTY) return;
      active = true;
      timer = setInterval(() => {
        const f = frames[idx++ % frames.length];
        process.stdout.write(`\r${C.cyan}${f}${C.reset} ${C.muted}${label}${C.reset}`);
      }, 80);
    },
    stop() {
      if (!active) return;
      active = false;
      clearInterval(timer);
      process.stdout.write('\r\x1b[2K');
    },
  };
}

/**
 * Selector interactivo con flechas ↑/↓ y Enter para elegir exclusivamente modelos DeepSeek.
 */
export async function interactiveSelect(title, items, currentValue) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return null;
  }

  let selected = Math.max(0, items.findIndex((it) => it.value === currentValue));

  return new Promise((resolve) => {
    const render = () => {
      process.stdout.write('\x1b[?25l'); // ocultar cursor
      console.log(`\n${C.bold}${C.cyan}${title}${C.reset} ${C.muted}${t('selectHint')}${C.reset}`);
      items.forEach((item, i) => {
        const active = i === selected;
        const prefix = active ? `${C.cyan}>${C.reset}` : ' ';
        const label = active ? `${C.bold}${C.white}${item.label}${C.reset}` : `${C.slate}${item.label}${C.reset}`;
        const badge = item.value === currentValue ? ` ${C.emerald}${t('currentBadge')}${C.reset}` : '';
        console.log(`  ${prefix} ${label}${badge}`);
        if (item.description) {
          console.log(`      ${C.muted}${item.description}${C.reset}`);
        }
      });
    };

    const linesCount = items.reduce((acc, it) => acc + (it.description ? 2 : 1), 2);
    const clearMenu = () => {
      process.stdout.write(`\x1b[${linesCount}A\x1b[0J`);
    };

    render();

    const onKeypress = (_str, key) => {
      if (key.name === 'up' || key.name === 'k') {
        selected = (selected - 1 + items.length) % items.length;
        clearMenu();
        render();
      } else if (key.name === 'down' || key.name === 'j') {
        selected = (selected + 1) % items.length;
        clearMenu();
        render();
      } else if (key.name === 'return') {
        cleanup();
        clearMenu();
        process.stdout.write('\x1b[?25h');
        resolve(items[selected].value);
      } else if (key.name === 'escape' || (key.ctrl && key.name === 'c')) {
        cleanup();
        clearMenu();
        process.stdout.write('\x1b[?25h');
        resolve(null);
      }
    };

    const cleanup = () => {
      process.stdin.off('keypress', onKeypress);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', onKeypress);
  });
}

export function enableMouse() {
  if (process.stdout.isTTY) {
    process.stdout.write('\x1b[?1000h\x1b[?1006h');
  }
}

export function disableMouse() {
  if (process.stdout.isTTY) {
    process.stdout.write('\x1b[?1000l\x1b[?1006l');
  }
}

/**
 * Dibuja tarjetas redondeadas de pestañas de sesiones (filas 1-3) con margen
 * para no solapar el logotipo DeepSeek y devuelve las zonas clicables exactas.
 */
export function renderSessionTabs(tabs = [], activeSessionId = null) {
  const maxWidth = getTermWidth();
  const hitboxes = [];
  const bgBar = '\x1b[48;2;11;17;32m';
  const borderActive = '\x1b[38;2;77;107;254m';
  const bgActive = '\x1b[48;2;30;45;110m';
  const fgActive = '\x1b[38;2;255;255;255m';
  const fgActiveDot = '\x1b[38;2;125;211;252m';

  const borderIdle = '\x1b[38;2;51;65;85m';
  const bgIdle = '\x1b[48;2;17;24;39m';
  const fgIdle = '\x1b[38;2;148;163;184m';

  const borderNew = '\x1b[38;2;45;212;191m';
  const bgNew = '\x1b[48;2;15;48;46m';
  const fgNew = '\x1b[38;2;94;234;212m';

  let row1 = `${bgBar} `;
  let row2 = `${bgBar} `;
  let row3 = `${bgBar} `;
  let col = 2;

  const newText = t('newTabLabel');
  const newWidth = newText.length + 2; // bordes │ │
  const maxTabsArea = Math.max(24, maxWidth - newWidth - 3);

  for (const t of tabs) {
    const rawTitle = (t.title || t.id || 'Sesión').replace(/\s+/g, ' ').trim();
    const shortTitle = rawTitle.length > 18 ? rawTitle.slice(0, 17) + '…' : rawTitle;
    const isActive = t.id === activeSessionId;
    const innerText = isActive ? ` ● ${shortTitle} ` : ` ${shortTitle} `;
    const innerLen = innerText.length;
    const cardLen = innerLen + 2;
    if (col - 1 + cardLen + 1 > maxTabsArea) break;

    hitboxes.push({ startCol: col, endCol: col + cardLen - 1, type: 'session', id: t.id });

    if (isActive) {
      row1 += `${bgBar}${borderActive}╭${'─'.repeat(innerLen)}╮ ${bgBar}`;
      row2 += `${borderActive}${bgActive}│${fgActiveDot} ● ${C.bold}${fgActive}${shortTitle} ${C.reset}${borderActive}${bgActive}│${bgBar} `;
      row3 += `${bgBar}${borderActive}╰${'─'.repeat(innerLen)}╯ ${bgBar}`;
    } else {
      row1 += `${bgBar}${borderIdle}╭${'─'.repeat(innerLen)}╮ ${bgBar}`;
      row2 += `${borderIdle}${bgIdle}│${fgIdle}${innerText}${borderIdle}${bgIdle}│${bgBar} `;
      row3 += `${bgBar}${borderIdle}╰${'─'.repeat(innerLen)}╯ ${bgBar}`;
    }
    col += cardLen + 1;
  }

  // Tarjeta redondeada "+ Nueva"
  hitboxes.push({ startCol: col, endCol: col + newWidth - 1, type: 'new', id: '__new__' });
  row1 += `${bgBar}${borderNew}╭${'─'.repeat(newText.length)}╮${C.reset}`;
  row2 += `${borderNew}${bgNew}│${C.bold}${fgNew}${newText}${C.reset}${borderNew}${bgNew}│${C.reset}`;
  row3 += `${bgBar}${borderNew}╰${'─'.repeat(newText.length)}╯${C.reset}`;

  if (process.stdout.isTTY) {
    process.stdout.write(
      `\x1b[s` +
      `\x1b[1;1H${bgBar}${' '.repeat(maxWidth)}\x1b[1;1H${row1}${C.reset}` +
      `\x1b[2;1H${bgBar}${' '.repeat(maxWidth)}\x1b[2;1H${row2}${C.reset}` +
      `\x1b[3;1H${bgBar}${' '.repeat(maxWidth)}\x1b[3;1H${row3}${C.reset}` +
      `\x1b[u`
    );
  }

  return hitboxes;
}

/**
 * Prompt interactivo con autocompletado EN VIVO al estilo Discord
 * y pestañas de sesión clicables en la fila superior.
 */
export async function readPromptWithSlashPalette({
  model,
  commands = [],
  history = [],
  tabs = [],
  activeSessionId = null,
  enableTabs = true,
}) {
  const headerLines = printInputHeader(model);

  const prefixText = `${C.blue}│${C.reset} ${C.bold}${C.cyan}>${C.reset} `;
  const prefixVisibleLen = 4; // "│ > "

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    const tmp = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ans = await new Promise((resolve) => tmp.question(prefixText, resolve));
    tmp.close();
    return ans;
  }

  let tabHitboxes = [];

  return new Promise((resolve) => {
    let buffer = '';
    let cursorPos = 0;
    let prevCursorRow = 0;
    let selectedAll = false;
    let selectedIdx = 0;
    let paletteDismissed = false;
    let drawnMenuLines = 0;
    let histIdx = history.length;
    let savedDraft = '';
    let settled = false;
    const pendingImages = [];
    let pasteNotice = '';

    const MAX_VISIBLE = 8;

    const getMatches = () => {
      if (paletteDismissed) return [];
      if (!buffer.startsWith('/')) return [];
      if (buffer.includes(' ')) return [];
      const q = buffer.toLowerCase();
      return commands.filter((c) => c.name.toLowerCase().startsWith(q));
    };

    const getWrapWidth = () => Math.max(24, (process.stdout.columns || 80) - 1);

    const collapseToSingleLine = (text) =>
      String(text || '')
        .replace(/\s*\r?\n\s*/g, ' ')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();

    const buildWrappedLines = (text, wrapW) => {
      const firstAvail = Math.max(10, wrapW - prefixVisibleLen);
      const lines = [];
      const logicalLines = String(text || '').split('\n');
      for (let li = 0; li < logicalLines.length; li++) {
        const line = logicalLines[li];
        const maxW = li === 0 ? firstAvail : wrapW;
        if (line.length === 0) {
          lines.push('');
          continue;
        }
        let pos = 0;
        while (pos < line.length) {
          lines.push(line.slice(pos, pos + maxW));
          pos += maxW;
        }
      }
      return lines.length > 0 ? lines : [''];
    };

    const getCursorRowCol = (cPos, wrapW) => {
      const firstAvail = Math.max(10, wrapW - prefixVisibleLen);
      const before = buffer.slice(0, cPos);
      const logicalBefore = before.split('\n');
      let row = 0;
      for (let li = 0; li < logicalBefore.length - 1; li++) {
        const len = logicalBefore[li].length;
        const maxW = li === 0 ? firstAvail : wrapW;
        row += len === 0 ? 1 : Math.ceil(len / maxW);
      }
      const lastLineIdx = logicalBefore.length - 1;
      const lastSeg = logicalBefore[lastLineIdx];
      const maxW = lastLineIdx === 0 ? firstAvail : wrapW;
      const colOffset = lastLineIdx === 0 ? prefixVisibleLen : 0;
      const extraRows = Math.floor(lastSeg.length / maxW);
      const colInRow = lastSeg.length % maxW;
      // Si el cursor cae justo al final exacto de una línea llena antes del fin de línea lógica
      if (lastSeg.length > 0 && colInRow === 0) {
        const nextChar = buffer[cPos];
        if (nextChar !== undefined && nextChar !== '\n') {
          return { row: row + extraRows, col: lastLineIdx === 0 ? 0 : 0 };
        }
        return { row: row + extraRows - 1, col: colOffset + maxW };
      }
      return {
        row: row + extraRows,
        col: (extraRows === 0 ? colOffset : 0) + colInRow,
      };
    };

    const clearPromptBlock = () => {
      let seq = '';
      if (prevCursorRow > 0) seq += `\x1b[${prevCursorRow}A`;
      seq += '\r\x1b[0J';
      return seq;
    };

    const renderFrame = (showMenu = true) => {
      const wrapW = getWrapWidth();
      const wrapped = buildWrappedLines(buffer, wrapW);
      const endRow = wrapped.length - 1;
      const { row: curRow, col: curCol } = getCursorRowCol(cursorPos, wrapW);

      let out = '\x1b[?2026h' + clearPromptBlock();

      // Pintar líneas del prompt con saltos explícitos (evita auto-wrap y duplicación)
      for (let i = 0; i < wrapped.length; i++) {
        const seg =
          selectedAll && wrapped[i].length > 0
            ? `\x1b[48;2;59;130;246m\x1b[38;2;255;255;255m${wrapped[i]}${C.reset}`
            : wrapped[i];
        out += i === 0 ? `${prefixText}${seg}` : `\n${seg}`;
      }

      const matches = showMenu ? getMatches() : [];
      let extraLines = 0;
      if (pendingImages.length > 0) {
        const kbTotal = pendingImages.reduce((acc, img) => acc + (img.sizeKb || 0), 0);
        out += `\n  ${C.emerald}[${pendingImages.length} image${pendingImages.length > 1 ? 's' : ''} attached · ${kbTotal} KB · Backspace on empty to remove]${C.reset}`;
        extraLines += 1;
      } else if (pasteNotice) {
        out += `\n  ${C.amber}${pasteNotice}${C.reset}`;
        extraLines += 1;
      }
      if (matches.length > 0) {
        if (selectedIdx >= matches.length) selectedIdx = 0;
        if (selectedIdx < 0) selectedIdx = matches.length - 1;

        let start = 0;
        if (matches.length > MAX_VISIBLE) {
          start = Math.max(0, Math.min(selectedIdx - Math.floor(MAX_VISIBLE / 2), matches.length - MAX_VISIBLE));
        }
        const slice = matches.slice(start, start + MAX_VISIBLE);

        const maxNameLen = Math.max(12, ...slice.map((m) => m.name.length));
        const lines = [];
        slice.forEach((item, idx) => {
          const realIdx = start + idx;
          const active = realIdx === selectedIdx;
          const arrow = active ? `${C.cyan}>${C.reset}` : ' ';
          const paddedName = item.name.padEnd(maxNameLen + 2);
          const nameStr = active
            ? `${C.bold}${C.white}${paddedName}${C.reset}`
            : `${C.cyan}${paddedName}${C.reset}`;
          const descStr = `${C.muted}${item.description}${C.reset}`;
          lines.push(`  ${arrow} ${nameStr}${descStr}`);
        });

        const footer =
          matches.length > MAX_VISIBLE
            ? `  ${C.muted}${t('paletteHintPaged', selectedIdx + 1, matches.length)}${C.reset}`
            : `  ${C.muted}${t('paletteHint')}${C.reset}`;
        lines.push(footer);

        out += '\n' + lines.join('\n');
        drawnMenuLines = lines.length;
      } else {
        drawnMenuLines = 0;
      }

      // Posicionar cursor exactamente en (curRow, curCol)
      const totalBottomRow = endRow + extraLines + drawnMenuLines;
      const moveUp = totalBottomRow - curRow;
      if (moveUp > 0) out += `\x1b[${moveUp}A`;
      out += '\r';
      if (curCol > 0) out += `\x1b[${curCol}C`;
      out += '\x1b[?2026l';

      prevCursorRow = curRow;
      process.stdout.write(out);
    };

    const cleanup = () => {
      disableMouse();
      process.stdin.off('data', onRawData);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
    };

    const finish = (value) => {
      if (settled) return;
      settled = true;
      const wrapW = getWrapWidth();
      const displayVal = typeof value === 'string' ? value : '';
      const lines = buildWrappedLines(displayVal, wrapW);
      let out = clearPromptBlock();
      for (let i = 0; i < lines.length; i++) {
        out += i === 0 ? `${prefixText}${lines[i]}` : `\n${lines[i]}`;
      }
      out += '\n';
      process.stdout.write(out);
      cleanup();
      resolve(collapseToSingleLine(displayVal));
    };

    const finishTab = (hit) => {
      if (settled) return;
      settled = true;
      // Borrar todo el bloque del prompt + header + gatito para evitar duplicados
      process.stdout.write(`${clearPromptBlock()}\x1b[${headerLines}A\r\x1b[0J`);
      cleanup();
      resolve({ __tabAction: hit.type, sessionId: hit.id });
    };

    const handleAction = (name) => {
      const matches = getMatches();

      if (name === 'ctrl-c') {
        if (selectedAll && buffer.length > 0) {
          writeClipboardText(buffer);
          selectedAll = false;
          renderFrame();
          return;
        }
        process.stdout.write(`${clearPromptBlock()}\n`);
        settled = true;
        cleanup();
        resolve('/exit');
        return;
      }

      if (name === 'ctrl-d' && buffer.length === 0) {
        process.stdout.write(`${clearPromptBlock()}\n`);
        settled = true;
        cleanup();
        resolve('/exit');
        return;
      }

      if (name === 'select-all') {
        if (buffer.length > 0) {
          selectedAll = true;
          cursorPos = buffer.length;
          renderFrame();
        }
        return;
      }

      if (name === 'return') {
        selectedAll = false;
        if (matches.length > 0) {
          const chosen = matches[selectedIdx]?.name || buffer;
          finish(chosen);
        } else if (pendingImages.length > 0) {
          settled = true;
          const wrapW = getWrapWidth();
          const label = `[${pendingImages.length} image${pendingImages.length > 1 ? 's' : ''}] ${buffer}`.trim();
          const lines = buildWrappedLines(label, wrapW);
          let out = clearPromptBlock();
          for (let i = 0; i < lines.length; i++) {
            out += i === 0 ? `${prefixText}${lines[i]}` : `\n${lines[i]}`;
          }
          out += '\n';
          process.stdout.write(out);
          cleanup();
          resolve({
            __promptWithImages: true,
            text: collapseToSingleLine(buffer),
            images: [...pendingImages],
          });
        } else if (buffer.trim().length > 0) {
          finish(buffer);
        }
        // Si está vacío, ignorar Enter para no duplicar el gatito ni el bloque del prompt
        return;
      }

      if (name === 'tab') {
        selectedAll = false;
        if (matches.length > 0) {
          const chosen = matches[selectedIdx];
          if (chosen) {
            buffer = chosen.needsArg ? `${chosen.name} ` : chosen.name;
            cursorPos = buffer.length;
            selectedIdx = 0;
            paletteDismissed = Boolean(chosen.needsArg);
            renderFrame();
          }
        }
        return;
      }

      if (name === 'escape') {
        if (selectedAll) {
          selectedAll = false;
          renderFrame();
        } else if (matches.length > 0) {
          paletteDismissed = true;
          renderFrame(false);
        }
        return;
      }

      if (name === 'up') {
        selectedAll = false;
        if (matches.length > 0) {
          selectedIdx = (selectedIdx - 1 + matches.length) % matches.length;
          renderFrame();
        } else if (history.length > 0) {
          if (histIdx === history.length) savedDraft = buffer;
          if (histIdx > 0) {
            histIdx--;
            buffer = history[histIdx];
            cursorPos = buffer.length;
            paletteDismissed = true;
            renderFrame(false);
          }
        }
        return;
      }

      if (name === 'down') {
        selectedAll = false;
        if (matches.length > 0) {
          selectedIdx = (selectedIdx + 1) % matches.length;
          renderFrame();
        } else if (histIdx < history.length) {
          histIdx++;
          buffer = histIdx === history.length ? savedDraft : history[histIdx];
          cursorPos = buffer.length;
          paletteDismissed = true;
          renderFrame(false);
        }
        return;
      }

      if (name === 'left') {
        if (selectedAll) {
          selectedAll = false;
          cursorPos = 0;
          renderFrame();
        } else if (cursorPos > 0) {
          cursorPos--;
          renderFrame();
        }
        return;
      }

      if (name === 'right') {
        if (selectedAll) {
          selectedAll = false;
          cursorPos = buffer.length;
          renderFrame();
        } else if (cursorPos < buffer.length) {
          cursorPos++;
          renderFrame();
        }
        return;
      }

      if (name === 'home') {
        selectedAll = false;
        cursorPos = 0;
        renderFrame();
        return;
      }

      if (name === 'end') {
        selectedAll = false;
        cursorPos = buffer.length;
        renderFrame();
        return;
      }

      if (name === 'backspace' || name === 'delete') {
        if (selectedAll) {
          buffer = '';
          cursorPos = 0;
          selectedAll = false;
          selectedIdx = 0;
          paletteDismissed = false;
          renderFrame();
          return;
        }
        if (name === 'backspace' && cursorPos > 0) {
          buffer = buffer.slice(0, cursorPos - 1) + buffer.slice(cursorPos);
          cursorPos--;
          selectedIdx = 0;
          paletteDismissed = false;
          renderFrame();
        } else if (name === 'backspace' && buffer.length === 0 && pendingImages.length > 0) {
          pendingImages.pop();
          renderFrame();
        } else if (name === 'delete' && cursorPos < buffer.length) {
          buffer = buffer.slice(0, cursorPos) + buffer.slice(cursorPos + 1);
          selectedIdx = 0;
          paletteDismissed = false;
          renderFrame();
        }
      }
    };

    const insertText = (text, allowNewlines = false) => {
      const clean = allowNewlines
        ? String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        : String(text || '').replace(/\r?\n/g, ' ');
      if (!clean) return;
      if (selectedAll) {
        buffer = clean;
        cursorPos = clean.length;
        selectedAll = false;
      } else {
        buffer = buffer.slice(0, cursorPos) + clean + buffer.slice(cursorPos);
        cursorPos += clean.length;
      }
      selectedIdx = 0;
      paletteDismissed = false;
      renderFrame();
    };

    // Parser atómico sobre raw bytes: elimina el 100% de secuencias de mouse/rueda
    // antes de que ningún carácter pueda llegar al buffer de texto.
    let pendingEsc = '';
    const onRawData = (chunk) => {
      if (settled) return;
      let s = pendingEsc + chunk.toString('utf8');
      pendingEsc = '';

      // 1. Detectar clics izquierdos SGR en las tarjetas de pestañas (filas 1-3)
      const clickRe = /\x1b\[<0;(\d+);(\d+)M/g;
      let m;
      while ((m = clickRe.exec(s)) !== null) {
        const col = Number(m[1]);
        const row = Number(m[2]);
        if (row >= 1 && row <= 3 && tabHitboxes.length > 0) {
          const hit = tabHitboxes.find((h) => col >= h.startCol && col <= h.endCol);
          if (hit) {
            finishTab(hit);
            return;
          }
        }
      }

      // 2. Eliminar TODAS las secuencias SGR y X10 de mouse (clicks, wheel 64/65, release, motion)
      s = s.replace(/\x1b\[<[\d;]*[Mm]/g, '');
      s = s.replace(/\x1b\[M[\s\S]{3}/g, '');

      // Si al final quedó una secuencia ESC de mouse incompleta partida entre chunks, guardarla
      if (/\x1b\[<[\d;]*$/.test(s)) {
        const idx = s.lastIndexOf('\x1b[<');
        pendingEsc = s.slice(idx);
        s = s.slice(0, idx);
      }

      if (!s) return;

      // 3. Procesar secuencias de teclado y texto normal
      let i = 0;
      while (i < s.length && !settled) {
        const ch = s[i];

        if (ch === '\x1b') {
          // Shift+Enter (Kitty CSI-u / Windows Terminal / xterm modifyOtherKeys) y Alt+Enter
          if (s.startsWith('\x1b[13;2u', i)) { insertText('\n', true); i += 7; continue; }
          if (s.startsWith('\x1b[27;2;13~', i)) { insertText('\n', true); i += 10; continue; }
          if (s.startsWith('\x1b\r', i) || s.startsWith('\x1b\n', i)) { insertText('\n', true); i += 2; continue; }
          if (s.startsWith('\x1b[A', i)) { handleAction('up'); i += 3; continue; }
          if (s.startsWith('\x1b[B', i)) { handleAction('down'); i += 3; continue; }
          if (s.startsWith('\x1b[C', i)) { handleAction('right'); i += 3; continue; }
          if (s.startsWith('\x1b[D', i)) { handleAction('left'); i += 3; continue; }
          if (s.startsWith('\x1b[H', i) || s.startsWith('\x1b[1~', i)) { handleAction('home'); i += s.startsWith('\x1b[1~', i) ? 4 : 3; continue; }
          if (s.startsWith('\x1b[F', i) || s.startsWith('\x1b[4~', i)) { handleAction('end'); i += s.startsWith('\x1b[4~', i) ? 4 : 3; continue; }
          if (s.startsWith('\x1b[3~', i)) { handleAction('delete'); i += 4; continue; }
          // Ignorar cualquier otra secuencia CSI desconocida (ej. focus in/out, bracketed paste)
          const csi = /^\x1b\[[0-9;?]*[A-Za-z~]/.exec(s.slice(i));
          if (csi) { i += csi[0].length; continue; }
          // Esc suelto
          if (i === s.length - 1) { handleAction('escape'); i += 1; continue; }
          i += 1;
          continue;
        }

        if (ch === '\x03') { handleAction('ctrl-c'); i += 1; continue; }
        if (ch === '\x04') { handleAction('ctrl-d'); i += 1; continue; }
        if (ch === '\x01' || ch === '\x05') { handleAction('select-all'); i += 1; continue; }
        if (ch === '\x16') {
          pasteNotice = '';
          const payload = readClipboardPayload();
          if (payload.kind === 'image') {
            pendingImages.push({ dataUrl: payload.dataUrl, sizeKb: payload.sizeKb });
            renderFrame();
          } else if (payload.kind === 'text' && payload.text) {
            insertText(payload.text.replace(/\s+$/, ''), true);
          } else if (payload.kind === 'error') {
            pasteNotice = payload.message;
            renderFrame();
          }
          i += 1;
          continue;
        }
        if (ch === '\n') { insertText('\n', true); i += 1; continue; }
        if (ch === '\r') { handleAction('return'); i += 1; continue; }
        if (ch === '\t') { handleAction('tab'); i += 1; continue; }
        if (ch === '\x7f' || ch === '\x08') { handleAction('backspace'); i += 1; continue; }

        // Acumular caracteres imprimibles seguidos (rápido al pegar texto)
        let start = i;
        while (i < s.length && s.charCodeAt(i) >= 0x20 && s[i] !== '\x7f' && s[i] !== '\x1b') {
          i++;
        }
        if (i > start) {
          insertText(s.slice(start, i));
        } else {
          i++;
        }
      }
    };

    process.stdin.setRawMode(true);
    process.stdin.resume();
    if (enableTabs) {
      enableMouse();
      if (tabs.length > 0 || activeSessionId) {
        tabHitboxes = renderSessionTabs(tabs, activeSessionId);
      }
    }
    renderFrame();
    process.stdin.on('data', onRawData);
  });
}
