import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCostUsd, isPeakPricingUtc } from '../src/models.mjs';
import { estimateMessageTokens, optimizeMessagesForRequest } from '../src/tokens.mjs';
import { splitForCompaction, compactMessages, serializeHistoryForSummary } from '../src/compactor.mjs';
import { createSessionId } from '../src/session.mjs';

test('estimateCostUsd calculates peak and off-peak pricing accurately', () => {
  const usage = {
    prompt_tokens: 1_000_000,
    prompt_cache_hit_tokens: 500_000,
    prompt_cache_miss_tokens: 500_000,
    completion_tokens: 1_000_000,
  };
  // Tuesday 02:00 UTC -> peak
  const peakDate = new Date('2026-12-29T02:00:00Z');
  // Tuesday 15:00 UTC -> off-peak
  const offPeakDate = new Date('2026-12-29T15:00:00Z');
  // Saturday 02:00 UTC -> off-peak
  const weekendDate = new Date('2026-12-26T02:00:00Z');

  assert.equal(isPeakPricingUtc(peakDate), true);
  assert.equal(isPeakPricingUtc(offPeakDate), false);
  assert.equal(isPeakPricingUtc(weekendDate), false);

  const flashPeak = estimateCostUsd('deepseek-flash', usage, peakDate);
  const flashOff = estimateCostUsd('deepseek-flash', usage, offPeakDate);
  assert.ok(Math.abs(flashPeak - (0.003 + 0.15 + 1.20)) < 1e-9);
  assert.ok(Math.abs(flashOff - (0.0015 + 0.075 + 0.60)) < 1e-9);

  const proPeak = estimateCostUsd('deepseek-v4-pro', usage, peakDate);
  const proOff = estimateCostUsd('deepseek-v4-pro', usage, offPeakDate);
  assert.ok(Math.abs(proPeak - (0.022 + 0.66 + 3.96)) < 1e-9);
  assert.ok(Math.abs(proOff - (0.011 + 0.33 + 1.98)) < 1e-9);
});

test('splitForCompaction never breaks assistant(tool_calls) <-> tool pairs', () => {
  const msgs = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'u1 '.repeat(100) },
    { role: 'assistant', content: 'a1 '.repeat(100) },
    { role: 'user', content: 'u2' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'tool result '.repeat(50) },
    { role: 'assistant', content: 'done' },
  ];
  const { recent } = splitForCompaction(msgs, 50);
  assert.notEqual(recent[0]?.role, 'tool');
});

test('optimizeMessagesForRequest respects minTokensToPrune and deduplicates duplicate reads', () => {
  const smallParallel = [
    { role: 'system', content: 'sys' },
    {
      role: 'assistant',
      content: '',
      tool_calls: Array.from({ length: 6 }, (_, i) => ({
        id: `c${i}`,
        type: 'function',
        function: { name: 'read_file', arguments: JSON.stringify({ path: `f${i}.js` }) },
      })),
    },
    ...Array.from({ length: 6 }, (_, i) => ({
      role: 'tool',
      tool_call_id: `c${i}`,
      content: 'x'.repeat(1000),
    })),
  ];
  const outSmall = optimizeMessagesForRequest(smallParallel, { enabled: true, mode: 'balanced' });
  assert.equal(outSmall.prunedCount, 0);
  assert.equal(outSmall.dedupCount, 0);

  const dupReads = [
    { role: 'system', content: 'sys' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'r1', type: 'function', function: { name: 'read_file', arguments: '{"path":"same.js"}' } }],
    },
    { role: 'tool', tool_call_id: 'r1', content: 'old content '.repeat(80) },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'r2', type: 'function', function: { name: 'read_file', arguments: '{"path":"same.js"}' } }],
    },
    { role: 'tool', tool_call_id: 'r2', content: 'new content '.repeat(80) },
  ];
  const outDup = optimizeMessagesForRequest(dupReads, { enabled: true, mode: 'balanced' });
  assert.equal(outDup.dedupCount, 1);
  assert.ok(outDup.messages[4].content.includes('new content'));
});

test('estimateMessageTokens counts multimodal images with flat estimate', () => {
  const tok = estimateMessageTokens({
    role: 'user',
    content: [
      { type: 'text', text: 'Analyze this' },
      { type: 'image_url', image_url: { url: `data:image/png;base64,${'A'.repeat(100000)}` } },
    ],
  });
  assert.ok(tok < 1000);
  assert.ok(tok >= 800);
});

test('createSessionId avoids collisions within the same second', () => {
  const ids = new Set(Array.from({ length: 20 }, () => createSessionId()));
  assert.equal(ids.size, 20);
});

test('serializeHistoryForSummary includes tool_calls names and truncated arguments', () => {
  const transcript = serializeHistoryForSummary([
    {
      role: 'assistant',
      content: 'Revisando archivo',
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: {
            name: 'edit_file',
            arguments: JSON.stringify({ path: 'src/app.mjs', target: 'foo', replacement: 'bar' }),
          },
        },
      ],
    },
  ]);
  assert.ok(transcript.includes('edit_file('));
  assert.ok(transcript.includes('src/app.mjs'));
  assert.ok(transcript.includes('Revisando archivo'));
});

test('compactMessages synthetic assistant ack includes reasoning_content empty string', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const sse =
      'data: {"choices":[{"delta":{"content":"Resumen breve"}}]}\n\n' +
      'data: [DONE]\n\n';
    return new Response(sse, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  try {
    const msgs = [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'a '.repeat(400) },
      { role: 'assistant', content: 'b '.repeat(400) },
      { role: 'user', content: 'c '.repeat(400) },
      { role: 'assistant', content: 'd '.repeat(400) },
      { role: 'user', content: 'final short question' },
    ];
    const res = await compactMessages({
      apiKey: 'sk-test-fake',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      messages: msgs,
      compactionCfg: { auto: true, keepTokens: 20 },
    });
    assert.equal(res.compacted, true);
    const ack = res.messages.find((m) => m.role === 'assistant' && m._isCompactionSummary);
    assert.ok(ack);
    assert.equal(ack.reasoning_content, '');
  } finally {
    globalThis.fetch = origFetch;
  }
});
