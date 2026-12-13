import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.js';

async function fixture(t, options = {}) {
  const server = createApp(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { get: path => fetch(origin + path), post: text => fetch(origin + '/api/respond', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }) };
}
test('health, public files, example and secret paths', async t => {
  const app = await fixture(t);
  assert.deepEqual(await (await app.get('/api/health')).json(), { configured: false, model: 'gpt-6-luna' });
  for (const path of ['/', '/style.css', '/app.js', '/api/example']) assert.equal((await app.get(path)).status, 200);
  for (const path of ['/.env', '/BRIEF.md', '/catalog.json', '/server.js', '/%2e%2e/.env']) assert.equal((await app.get(path)).status, 404);
  assert.equal((await app.post('Сообщение')).status, 503);
  assert.equal((await app.post('')).status, 400);
  assert.equal((await app.post('а'.repeat(4001))).status, 400);
});
test('isolated test transport: parameters, metadata and strict 50 call limit', async t => {
  let calls = 0;
  const client = { responses: { create: async params => {
    calls++;
    assert.equal(params.model, 'gpt-6-luna');
    assert.deepEqual(params.reasoning, { effort: 'none' });
    assert.equal(params.max_output_tokens, 1200);
    assert.equal(params.store, false);
    assert.equal(params.input[0].role, 'user');
    assert.equal(params.tools, undefined);
    return { output_text: 'Тест', model: 'test-model', id: 'test-response', status: 'completed', usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 } };
  } } };
  const app = await fixture(t, { configured: true, client });
  for (let i = 1; i <= 50; i++) {
    const response = await app.post('Тестовое обращение');
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.count, i);
    assert.equal(data.id, 'test-response');
    assert.equal(data.usage.total_tokens, 5);
  }
  assert.equal((await app.post('Ещё')).status, 429);
  assert.equal(calls, 50);
});
test('errors never expose upstream secrets and attempts are counted', async t => {
  const app = await fixture(t, { configured: true, client: { responses: { create: async () => { throw Object.assign(new Error('SECRET'), { status: 401 }); } } } });
  const response = await app.post('Тест');
  assert.equal(response.status, 502);
  const data = await response.json();
  assert.equal(data.count, 1);
  assert.ok(!JSON.stringify(data).includes('SECRET'));
});
