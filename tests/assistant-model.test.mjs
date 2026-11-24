import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateText } from '../apps/admin/node_modules/ai/dist/index.js';
import { kimiChatModel, withThinkingDisabled } from '../apps/admin/server/assistant/model.ts';

test('the assistant model calls Moonshot chat completions with the Kimi key, model and thinking disabled', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      id: 'c1', object: 'chat.completion', created: 0, model: 'kimi-k2.6',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Bonjour' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const { text } = await generateText({ model: kimiChatModel({ apiKey: 'sk-kimi', model: 'kimi-k2.6' }, fakeFetch), prompt: 'Salut' });
  assert.equal(text, 'Bonjour');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.moonshot.ai/v1/chat/completions');
  assert.equal(calls[0].headers.get('authorization'), 'Bearer sk-kimi');
  assert.equal(calls[0].body.model, 'kimi-k2.6');
  assert.deepEqual(calls[0].body.thinking, { type: 'disabled' });
  assert.equal('temperature' in calls[0].body, false);
});

test('withThinkingDisabled leaves non-JSON bodies untouched', async () => {
  let seen;
  await withThinkingDisabled(async (_url, init) => { seen = init; return new Response('ok'); })('https://x', { method: 'POST', body: 'not json' });
  assert.equal(seen.body, 'not json');
});
