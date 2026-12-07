const test = require('node:test');
const assert = require('node:assert/strict');
const { createConfigHandlers } = require('../../services/copilot/configHandlers');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
test('reports saved settings as not yet active', async () => {
  const settings = { model: 'model-a' }; const res = response();
  await createConfigHandlers({ read: async () => settings }).get({}, res, assert.fail);
  assert.deepEqual(res.body, { success: true, settings, active: false });
});
test('saves using the authenticated user ID and does not claim activation', async () => {
  const settings = { model: 'model-a' }; const res = response();
  const store = { save: async (actor, input) => { assert.equal(actor, 7); assert.equal(input, settings); return settings; } };
  await createConfigHandlers(store).patch({ lmsUser: { id: 7 }, body: settings }, res, assert.fail);
  assert.equal(res.body.active, false); assert.equal(res.body.settings, settings);
});
test('validation errors return field details without exposing internal errors', async () => {
  const res = response();
  const error = Object.assign(new Error('internal'), { code: 'INVALID_CONFIG', fields: { model: 'Required' } });
  await createConfigHandlers({ save: async () => { throw error; } }).patch({ lmsUser: { id: 7 }, body: {} }, res, assert.fail);
  assert.equal(res.statusCode, 400); assert.deepEqual(res.body.fields, { model: 'Required' });
  assert.equal(res.body.message, undefined);
});
test('storage failures are passed to error middleware', async () => {
  const error = new Error('database unavailable'); let received;
  await createConfigHandlers({ read: async () => { throw error; } }).get({}, response(), e => { received = e; });
  assert.equal(received, error);
});
