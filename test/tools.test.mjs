import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveSafePath, isBlockedIp, validateSafeUrl, runWebFetch, executeTool } from '../src/tools.mjs';

test('resolveSafePath blocks traversal, absolute paths, and dangling symlinks outside cwd', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-jail-'));
  try {
    const inside = resolveSafePath(tmpDir, 'src/a.js');
    assert.ok(inside.startsWith(fs.realpathSync(tmpDir)));
    assert.throws(() => resolveSafePath(tmpDir, '../outside.txt'), /Acceso denegado/);
    assert.throws(() => resolveSafePath(tmpDir, path.resolve(tmpDir, '..', 'secret.txt')), /Acceso denegado/);

    const danglingLink = path.join(tmpDir, 'dangling-out');
    let linkCreated = false;
    try {
      fs.symlinkSync(path.resolve(tmpDir, '..', 'does-not-exist-target'), danglingLink);
      linkCreated = true;
    } catch {
      // Entorno Windows sin privilegios de symlink
    }
    if (linkCreated) {
      assert.throws(() => resolveSafePath(tmpDir, 'dangling-out'), /Acceso denegado/);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('web_fetch SSRF blocks localhost, loopback, private IPs, hex IPv6-mapped, CGNAT, and cloud metadata', async () => {
  assert.equal(isBlockedIp('::ffff:7f00:1'), true);
  assert.equal(isBlockedIp('100.100.100.200'), true);
  assert.equal(isBlockedIp('not-an-ip'), true);
  assert.equal(isBlockedIp('1.1.1.1'), false);

  for (const url of [
    'http://127.0.0.1/admin',
    'http://localhost:3000',
    'http://169.254.169.254/latest/meta-data',
    'http://100.100.100.200/latest/meta-data',
    'http://[::ffff:7f00:1]/admin',
  ]) {
    const check = await validateSafeUrl(url, { resolveDns: false });
    assert.equal(check.ok, false, `expected block for ${url}`);
    const fetched = await runWebFetch(url);
    assert.equal(fetched.ok, false, `expected fetch block for ${url}`);
  }
  const nonHttp = await validateSafeUrl('file:///etc/passwd', { resolveDns: false });
  assert.equal(nonHttp.ok, false);
});

test('edit_file preserves $&, $\', $$, handles duplicates, replace_all, and suggestions', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-edit-'));
  try {
    const file = path.join(tmpDir, 'sample.js');
    fs.writeFileSync(file, 'const a = "OLD";\nconst b = "OLD";\nconst greeting = "hello world";\n', 'utf8');

    // Duplicate without replace_all -> error
    const dupErr = await executeTool('edit_file', { path: 'sample.js', target: '"OLD"', replacement: '"NEW"' }, tmpDir);
    assert.equal(dupErr.ok, false);
    assert.match(dupErr.output, /2 ocurrencias/);

    // replace_all with special replacement tokens ($&, $', $$)
    const repAll = await executeTool(
      'edit_file',
      { path: 'sample.js', target: '"OLD"', replacement: '"$&\'-$$"', replace_all: true },
      tmpDir
    );
    assert.equal(repAll.ok, true);
    const afterAll = fs.readFileSync(file, 'utf8');
    assert.ok(afterAll.includes('const a = "$&\'-$$";'));
    assert.ok(afterAll.includes('const b = "$&\'-$$";'));

    // Missing target -> returns closest line suggestion
    const miss = await executeTool(
      'edit_file',
      { path: 'sample.js', target: 'const greeting = "wrong";', replacement: 'x' },
      tmpDir
    );
    assert.equal(miss.ok, false);
    assert.match(miss.output, /Líneas similares/);
    assert.match(miss.output, /3:/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('search_text supports regex, caseSensitive, ext filter, and maxPerFile', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-search-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'a.mjs'), 'Foo 1\nFoo 2\nFoo 3\nfoo 4\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'b.txt'), 'Foo 99\n', 'utf8');

    const res1 = await executeTool(
      'search_text',
      { query: 'Foo \\d+', regex: true, caseSensitive: true, ext: '.mjs', maxPerFile: 2 },
      tmpDir
    );
    assert.equal(res1.ok, true);
    const lines = res1.output.split('\n').filter(Boolean);
    assert.equal(lines.length, 2);
    assert.ok(lines.every((l) => l.includes('a.mjs')));

    const badRe = await executeTool('search_text', { query: '[unclosed', regex: true }, tmpDir);
    assert.equal(badRe.ok, false);
    assert.match(badRe.output, /Regex inválida/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
