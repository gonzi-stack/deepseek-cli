#!/usr/bin/env node
// Mascota del CLI: DeepSeek Gatito (32x32 en 16 filas con half-blocks truecolor).
// Uso directo: node src/gatito.mjs        -> quieto
//              node src/gatito.mjs anim   -> animado (Ctrl+C para salir)

const P = {
  a: [20, 24, 60],
  b: [77, 107, 254],
  c: [255, 150, 180],
  d: [52, 74, 190],
  e: [255, 255, 255],
  f: [80, 230, 255],
  g: [214, 224, 255],
  h: [255, 210, 60],
};

const F = [
  ["................................","................................","......a...................a.....","......aaa...............aaa.....","......abba.............abba.....","......acbbaaaaaaaaaaaaabbca.....","......acccaabdbbdbbdbaaccca.....","......acaabbbdbbdbbdbbbaaca.....",".....ababbbbbdbbdbbdbbbbbaba....",".....aabbbbbbbbbbbbbbbbbbbaa....",".....abbbbbbbbbbbbbbbbbbbbba....","....abbbbaaaabbbbbbaaaabbbbba...","....abbbbaeeabbbbbbaeeabbbbba...","....abbbbaeaabbbbbbaeaabbbbba...","....abbbbaafabbbbbbaafabbbbba...","....abbbbaaaabgggggaaaabbbbba...",".....abbbbbbbggccgggbbbbbbba....","......accbbbggaggagggbbccba.....",".......abbbbbggaagggbbbbba..a...","........aabbbbgggggbbbbaaabba...","..........aabbbbbbbbbaa..abbaa..",".........aaaaaaaaaaaaaaa..abba..","........abbbbgghhgggbbbba.abba..","........abbbbgghhgggbbbba.abba..","........abbbgggggggggbbba.aba...","........abbbgggggggggbbbaabba...","........abbbgggggggggbbbaabba...",".........aaaaaagggaaaaaabbbb....","..........agggagggagggabaaaa....","..........agggagggagggaa........","..........aaaaaaaaaaaaa.........","................................"],
  ["................................","................................","......a...................a.....","......aaa...............aaa.....","......abba.............abba.....","......acbbaaaaaaaaaaaaabbca.....","......acccaabdbbdbbdbaaccca.....","......acaabbbdbbdbbdbbbaaca.....",".....ababbbbbdbbdbbdbbbbbaba....",".....aabbbbbbbbbbbbbbbbbbbaa....",".....abbbbbbbbbbbbbbbbbbbbba....","....abbbbaaaabbbbbbaaaabbbbba...","....abbbbaeeabbbbbbaeeabbbbba...","....abbbbaeaabbbbbbaeaabbbbba...","....abbbbaafabbbbbbaafabbbbba...","....abbbbaaaabgggggaaaabbbbba...",".....abbbbbbbggccgggbbbbbbba....","......accbbbggaggagggbbccba.....",".......abbbbbggaagggbbbbba......","........aabbbbgggggbbbbaa.......","..........aabbbbbbbbbaa....abba.",".........aaaaaaaaaaaaaaa...abba.","........abbbbgghhgggbbbba..abba.","........abbbbgghhgggbbbba..abba.","........abbbgggggggggbbba..abaa.","........abbbgggggggggbbba.abba..","........abbbgggggggggbbbaaabaa..",".........aaaaaagggaaaaaabbbba...","..........agggagggagggabbbbba...","..........agggagggagggaaaaaa....","..........aaaaaaaaaaaaa.........","................................"],
  ["................................","................................","......a...................a.....","......aaa...............aaa.....","......abba.............abba.....","......acbbaaaaaaaaaaaaabbca.....","......acccaabdbbdbbdbaaccca.....","......acaabbbdbbdbbdbbbaaca.....",".....ababbbbbdbbdbbdbbbbbaba....",".....aabbbbbbbbbbbbbbbbbbbaa....",".....abbbbbbbbbbbbbbbbbbbbba....","....abbbbaaaabbbbbbaaaabbbbba...","....abbbbaeeabbbbbbaeeabbbbba...","....abbbbaeaabbbbbbaeaabbbbba...","....abbbbaafabbbbbbaafabbbbba...","....abbbbaaaabgggggaaaabbbbba...",".....abbbbbbbggccgggbbbbbbba....","......accbbbggaggagggbbccba.....",".......abbbbbggaagggbbbbbaba....","........aabbbbgggggbbbbaabba....","..........aabbbbbbbbbaa.abbba...",".........aaaaaaaaaaaaaaaaabba...","........abbbbgghhgggbbbbaabba...","........abbbbgghhgggbbbbaaba....","........abbbgggggggggbbbabba....","........abbbgggggggggbbbabba....","........abbbgggggggggbbbabb.....",".........aaaaaagggaaaaaabaaa....","..........agggagggagggabaa......","..........agggagggaggga.a.......","..........aaaaaaaaaaaaa.........","................................"],
  ["................................","................................","......a...................a.....","......aaa...............aaa.....","......abba.............abba.....","......acbbaaaaaaaaaaaaabbca.....","......acccaabdbbdbbdbaaccca.....","......acaabbbdbbdbbdbbbaaca.....",".....ababbbbbdbbdbbdbbbbbaba....",".....aabbbbbbbbbbbbbbbbbbbaa....",".....abbbbbbbbbbbbbbbbbbbbba....","....abbbbbbbbbbbbbbbbbbbbbbba...","....abbbbbbbbbbbbbbbbbbbbbbba...","....abbbbbbbbbbbbbbbbbbbbbbba...","....abbbbaaaabbbbbbaaaabbbbba...","....abbbbbbbbbgggggbbbbbbbbba...",".....abbbbbbbggccgggbbbbbbba....","......accbbbggaggagggbbccba.....",".......abbbbbggaagggbbbbba..a...","........aabbbbgggggbbbbaaabba...","..........aabbbbbbbbbaa..abbaa..",".........aaaaaaaaaaaaaaa..abba..","........abbbbgghhgggbbbba.abba..","........abbbbgghhgggbbbba.abba..","........abbbgggggggggbbba.aba...","........abbbgggggggggbbbaabba...","........abbbgggggggggbbbaabba...",".........aaaaaagggaaaaaabbbb....","..........agggagggagggabaaaa....","..........agggagggagggaa........","..........aaaaaaaaaaaaa.........","................................"],
];

const ORDEN = [0, 1, 1, 0, 2, 2, 0, 1, 1, 3, 2, 2];

const rgb = (capa, k) => `\x1b[${capa};2;${P[k].join(';')}m`;

// Cada caracter son 2 píxeles (arriba y abajo): ocupa 32 x 16
export function dibujar(n = 0) {
  const g = F[n] || F[0];
  let out = '';
  for (let y = 0; y < 32; y += 2) {
    for (let x = 0; x < 32; x++) {
      const a = g[y][x];
      const b = g[y + 1][x];
      if (a === '.' && b === '.') out += ' ';
      else if (a === '.') out += rgb(38, b) + '▄';
      else if (b === '.') out += rgb(38, a) + '▀';
      else out += rgb(38, a) + rgb(48, b) + '▀';
      out += '\x1b[0m';
    }
    out += '\n';
  }
  return out;
}

// Versión compacta (16x16 píxeles -> 16 cols x 8 filas) para sentarse sobre el chat.
// Prioriza contorno ('a'), ojos/detalles ('e','f','c','h') al reducir 2x2 para no perder nitidez.
const PRIORITY = { '.': 0, g: 2, b: 3, d: 3, a: 4, h: 5, c: 5, e: 6, f: 6 };

function pickPixel(p1, p2, p3, p4) {
  const arr = [p1, p2, p3, p4];
  let best = '.';
  let bestScore = 0;
  for (const p of arr) {
    const s = PRIORITY[p] || 0;
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }
  return best;
}

function downsample16(g) {
  const out = [];
  for (let y = 0; y < 32; y += 2) {
    let row = '';
    for (let x = 0; x < 32; x += 2) {
      row += pickPixel(g[y][x], g[y][x + 1], g[y + 1][x], g[y + 1][x + 1]);
    }
    out.push(row);
  }
  return out;
}

const MINI_F = F.map(downsample16);

export function dibujarMini(n = 0, indent = '  ') {
  const g = MINI_F[n] || MINI_F[0];
  let out = '';
  for (let y = 0; y < 16; y += 2) {
    out += indent;
    for (let x = 0; x < 16; x++) {
      const a = g[y][x];
      const b = g[y + 1][x];
      if (a === '.' && b === '.') out += ' ';
      else if (a === '.') out += rgb(38, b) + '▄';
      else if (b === '.') out += rgb(38, a) + '▀';
      else out += rgb(38, a) + rgb(48, b) + '▀';
      out += '\x1b[0m';
    }
    out += '\n';
  }
  return out;
}

export function animarMini(ms = 180, label = '', indent = '  ') {
  if (!process.stdout.isTTY) {
    return () => {};
  }
  let i = 0;
  let active = true;
  const statusLine = label ? `${indent}\x1b[38;2;56;189;248m${label}\x1b[0m\n` : '';
  const totalLines = label ? 9 : 8;

  process.stdout.write('\x1b[?25l' + dibujarMini(ORDEN[0], indent) + statusLine);
  const t = setInterval(() => {
    if (!active) return;
    i = (i + 1) % ORDEN.length;
    process.stdout.write(`\x1b[${totalLines}A` + dibujarMini(ORDEN[i], indent) + statusLine);
  }, ms);

  return ({ clear = false } = {}) => {
    if (!active) return;
    active = false;
    clearInterval(t);
    if (clear) {
      process.stdout.write(`\x1b[${totalLines}A\x1b[0J`);
    }
    process.stdout.write('\x1b[?25h');
  };
}

// Devuelve una función para frenar la animación (tamaño completo 32x16)
export function animar(ms = 180, label = '') {
  if (!process.stdout.isTTY) {
    return () => {};
  }
  let i = 0;
  let active = true;
  const statusLine = label ? `  \x1b[38;2;56;189;248m${label}\x1b[0m\n` : '';
  const totalLines = label ? 17 : 16;

  process.stdout.write('\x1b[?25l' + dibujar(ORDEN[0]) + statusLine);
  const t = setInterval(() => {
    if (!active) return;
    i = (i + 1) % ORDEN.length;
    process.stdout.write(`\x1b[${totalLines}A` + dibujar(ORDEN[i]) + statusLine);
  }, ms);

  return ({ clear = false } = {}) => {
    if (!active) return;
    active = false;
    clearInterval(t);
    if (clear) {
      process.stdout.write(`\x1b[${totalLines}A\x1b[0J`);
    }
    process.stdout.write('\x1b[?25h');
  };
}

if (process.argv[1]?.endsWith('gatito.mjs')) {
  if (process.argv[2] === 'anim') {
    const parar = animar();
    process.on('SIGINT', () => {
      parar();
      process.exit();
    });
  } else {
    process.stdout.write(dibujar());
  }
}
