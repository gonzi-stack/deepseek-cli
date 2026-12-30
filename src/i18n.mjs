/**
 * Internacionalización ligera para elementos FIJOS de la interfaz.
 * No altera la conversación entre usuario y modelo ni títulos generados.
 * Idioma por defecto: 'en' (English). Soportados: 'en' | 'es'.
 */

let currentLang = 'en';

export const SUPPORTED_LANGUAGES = ['en', 'es'];

export function setLanguage(lang) {
  currentLang = lang === 'es' ? 'es' : 'en';
  return currentLang;
}

export function getLanguage() {
  return currentLang;
}

export function getLanguageOptions(activeLang = currentLang) {
  if (activeLang === 'es') {
    return [
      { value: 'en', label: 'Inglés', description: 'Cambia los elementos fijos de la interfaz a inglés.' },
      { value: 'es', label: 'Español', description: 'Cambia los elementos fijos de la interfaz a español.' },
    ];
  }
  return [
    { value: 'en', label: 'English', description: 'Switch fixed interface elements to English.' },
    { value: 'es', label: 'Spanish', description: 'Switch fixed interface elements to Spanish.' },
  ];
}

const DICT = {
  en: {
    statusBoxTitle: 'Status',
    modelLabel: 'Model:',
    contextLabel: 'Context:',
    commandsLabel: 'Commands:',
    newTabLabel: ' + New ',
    newSessionTitle: 'New session',
    savedWord: 'saved',
    cacheWord: 'cache',
    thinkingLabel: (model) => `DeepSeek (${model}) thinking...`,
    paletteHint: '↑/↓ navigate · Tab complete · Enter run · Esc close',
    paletteHintPaged: (i, n) => `↑/↓ navigate (${i}/${n}) · Tab complete · Enter run · Esc close`,
    selectHint: '(↑/↓ move · Enter select · Esc cancel)',
    currentBadge: '[current]',
    cancelMsg: 'Selection cancelled.',
    goodbyeMsg: 'See you later!',
    newSessionOk: 'New session started.',
    loadedSessionOk: (label) => `Session loaded: ${label}`,
    noSessionsMsg: 'No saved sessions yet.',
    langPromptTitle: 'Select interface language:',
    langChanged: (langName) => `Interface language set to: ${langName}`,
    helpTitle: 'DeepSeek Code CLI — Commands & Usage',
    sessionsPickerTitle: 'Saved sessions (Enter to open):',
    newSessionItemLabel: '+ New Session',
    newSessionItemDesc: 'Start a fresh, clean conversation.',
    noMessagesHint: '(no messages)',
    unknownCmd: (cmd) => `Unknown command: ${cmd}. Use /help to view commands.`,
    reasoningHeader: 'Reasoning',
    tabsOnMsg: 'Clickable tabs ENABLED. Use Shift + scroll or the scrollbar to scroll.',
    tabsOffMsg: 'Clickable tabs DISABLED. Native mouse wheel scrolling restored.',
    statsTitle: 'Session Statistics & Savings',
    statsSession: 'Session:',
    statsModel: 'Model:',
    statsPermissions: 'Permissions:',
    statsContext: 'Current context:',
    statsAvoidedCum: 'Tokens avoided (cum. requests):',
    statsLastReqSaved: 'Last request saved:',
    statsCompactionSaved: 'Compaction saved:',
    statsCacheHit: 'Prompt Cache Hit:',
    statsCacheDetail: (hit, miss, total) => `(hit: ${hit} · miss: ${miss} · total: ${total})`,
    statsOutput: 'Output tokens:',
    statsCheckpoints: 'Checkpoints:',
    statsCost: 'Estimated cost:',
    tasksBoxTitle: (done, total) => `Tasks (${done}/${total})`,
    tasksReqsLabel: 'Key requirements:',
    cmdDesc: {
      '/new': 'Start a new clean session',
      '/sessions': 'Open saved sessions picker',
      '/tabs': 'Toggle clickable tabs (on | off)',
      '/workspace': 'Open or create a workspace folder',
      '/goal': 'Run and verify in a loop until confirmed',
      '/model': 'DeepSeek model picker (V4 only)',
      '/effort': 'Reasoning effort level (low | high | max)',
      '/skills': 'Manage your own skills (view, toggle, tokens)',
      '/skill': 'Manage your skills (add | edit | delete)',
      '/plan': 'Toggle Plan Mode (read-only)',
      '/permissions': 'Granular tool permissions',
      '/undo': 'Undo last file change (checkpoint)',
      '/init': 'Create DEEPSEEK.md project memory',
      '/compact': 'Compact conversation (OpenCode-style)',
      '/saver': 'Token Saver mode',
      '/stats': 'Context, cache, savings & estimated cost',
      '/cost': 'Alias of /stats',
      '/language': 'Change fixed UI language (en | es)',
      '/login': 'Sign in with your DeepSeek account',
      '/logout': 'Sign out of your DeepSeek account',
      '/whoami': 'Show account / auth status',
      '/key': 'Set DEEPSEEK_API_KEY manually',
      '/load': 'Load a session by ID',
      '/export': 'Export current chat to a clean .md file',
      '/clear': 'Alias of /new (clear screen)',
      '/help': 'Show full help',
      '/exit': 'Exit DeepSeek Code CLI',
    },
  },
  es: {
    statusBoxTitle: 'Estado',
    modelLabel: 'Modelo:',
    contextLabel: 'Contexto:',
    commandsLabel: 'Comandos:',
    newTabLabel: ' + Nueva ',
    newSessionTitle: 'Nueva sesión',
    savedWord: 'ahorro',
    cacheWord: 'caché',
    thinkingLabel: (model) => `DeepSeek (${model}) pensando...`,
    paletteHint: '↑/↓ navegar · Tab completar · Enter ejecutar · Esc cerrar',
    paletteHintPaged: (i, n) => `↑/↓ navegar (${i}/${n}) · Tab completar · Enter ejecutar · Esc cerrar`,
    selectHint: '(↑/↓ mover · Enter seleccionar · Esc cancelar)',
    currentBadge: '[actual]',
    cancelMsg: 'Selección cancelada.',
    goodbyeMsg: '¡Hasta luego!',
    newSessionOk: 'Nueva sesión iniciada.',
    loadedSessionOk: (label) => `Sesión cargada: ${label}`,
    noSessionsMsg: 'Aún no hay sesiones guardadas.',
    langPromptTitle: 'Selecciona el idioma de la interfaz:',
    langChanged: (langName) => `Idioma de la interfaz cambiado a: ${langName}`,
    helpTitle: 'DeepSeek Code CLI — Comandos y Uso',
    sessionsPickerTitle: 'Sesiones guardadas (Enter para abrir):',
    newSessionItemLabel: '+ Nueva Sesión',
    newSessionItemDesc: 'Inicia una conversación nueva y limpia.',
    noMessagesHint: '(sin mensajes)',
    unknownCmd: (cmd) => `Comando desconocido: ${cmd}. Usa /help para ver los comandos.`,
    reasoningHeader: 'Razonamiento',
    tabsOnMsg: 'Pestañas clicables ACTIVADAS. Usa Shift + rueda o la barra lateral para desplazarte.',
    tabsOffMsg: 'Pestañas clicables DESACTIVADAS. Scroll nativo con rueda del ratón restaurado.',
    statsTitle: 'Estadísticas de Sesión y Ahorro',
    statsSession: 'Sesión:',
    statsModel: 'Modelo:',
    statsPermissions: 'Permisos:',
    statsContext: 'Contexto actual:',
    statsAvoidedCum: 'Tokens evitados (acum. requests):',
    statsLastReqSaved: 'Ahorro último request:',
    statsCompactionSaved: 'Ahorro por compactación:',
    statsCacheHit: 'Prompt Cache Hit:',
    statsCacheDetail: (hit, miss, total) => `(hit: ${hit} · miss: ${miss} · total: ${total})`,
    statsOutput: 'Tokens salida:',
    statsCheckpoints: 'Checkpoints:',
    statsCost: 'Costo estimado:',
    tasksBoxTitle: (done, total) => `Tareas largas (${done}/${total})`,
    tasksReqsLabel: 'Requisitos clave:',
    cmdDesc: {
      '/new': 'Inicia una nueva sesión limpia',
      '/sessions': 'Abre el selector de sesiones guardadas',
      '/tabs': 'Activa/desactiva pestañas clicables (on | off)',
      '/workspace': 'Abrir o crear un workspace (carpeta)',
      '/goal': 'Ejecuta y verifica en bucle hasta comprobar',
      '/model': 'Selector de modelos DeepSeek (V4)',
      '/effort': 'Nivel de razonamiento (low | high | max)',
      '/skills': 'Gestiona tus propias skills (ver, activar, tokens)',
      '/skill': 'Gestiona tus skills (agregar | editar | eliminar)',
      '/plan': 'Activa/desactiva Modo Plan (solo lectura)',
      '/permissions': 'Permisos granulares de herramientas',
      '/undo': 'Deshace el último cambio de archivo',
      '/init': 'Crea DEEPSEEK.md con memoria del proyecto',
      '/compact': 'Compacta la conversación (estilo OpenCode)',
      '/saver': 'Modo del ahorrador de tokens',
      '/stats': 'Contexto, caché, ahorro y costo USD',
      '/cost': 'Alias de /stats',
      '/language': 'Cambia el idioma de elementos fijos (en | es)',
      '/login': 'Inicia sesión con tu cuenta de DeepSeek',
      '/logout': 'Cierra la sesión de tu cuenta',
      '/whoami': 'Estado de tu cuenta / autenticación',
      '/key': 'Configura DEEPSEEK_API_KEY manualmente',
      '/load': 'Carga una sesión por ID',
      '/export': 'Exporta toda la sesión a un archivo .md limpio',
      '/clear': 'Alias de /new (limpia la pantalla)',
      '/help': 'Muestra la ayuda completa',
      '/exit': 'Sale de DeepSeek Code CLI',
    },
  },
};

export function t(key, ...args) {
  const pack = DICT[currentLang] || DICT.en;
  const val = pack[key] ?? DICT.en[key];
  if (typeof val === 'function') return val(...args);
  return val ?? key;
}

export function cmdDesc(name) {
  const pack = DICT[currentLang] || DICT.en;
  return pack.cmdDesc?.[name] || DICT.en.cmdDesc?.[name] || '';
}
