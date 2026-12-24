const assert = require('node:assert/strict');
const checkModal = require('./modal.cjs');
const openTab = require('./tab.cjs');

const PUBLIC = 'pk-lf-fixture', SECRET = 'sk-lf-fixture-secret';

// Connect a self-hosted Langfuse, trace answers without and with their text, keep answering while it is down, switch it
// off and disconnect. A local stand-in for Langfuse receives the traces; the form, the exporter and the answers are real.
module.exports = async function langfuse({page, org, origin, press, visible, checkLayout, failures}) {
  const server = process.env.TEST_LANGFUSE_URL;
  const settings = origin + '/settings#observability';
  const form = page.locator('form').filter({hasText: 'Langfuse'});
  const status = name => form.getByText(name, {exact: true}).waitFor();
  const answered = (method, code) => page.waitForResponse(r => r.url().includes('/observability') && r.request().method() === method && r.status() === code);
  const connection = async (root = org) => (await page.request.get(root + '/observability')).json();
  const until = async (check, what) => {
    for (const end = Date.now() + 10000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) if (check(await connection())) return;
    assert.fail(what);
  };
  const toggle = name => form.getByRole('switch', {name, exact: true});
  const save = async (name = 'Save') => {
    const done = answered('PUT', 200);
    await press(form, name);
    await done;
  };
  // On a phone the switcher is in the navigation drawer, which closes after a choice.
  const change = async (from, to) => {
    const phone = page.viewportSize().width < 768;
    if (phone) await press(page, 'Open navigation');
    await page.getByRole('button', {name: 'Organization: Workspace ' + from}).press('Enter');
    await page.getByRole('menuitem', {name: 'Workspace ' + to}).press('Enter');
    if (phone) await page.getByRole('dialog').waitFor({state: 'hidden'});
    else await page.getByRole('button', {name: 'Organization: Workspace ' + to}).waitFor();
  };
  const ask = async question => {
    await page.goto(origin + '/chat');
    await page.getByPlaceholder('Ask a question…').fill(question);
    const reply = page.waitForResponse(r => r.url().endsWith('/chat') && r.request().method() === 'POST');
    await press(page, 'Send question');
    assert.equal((await reply).status(), 200);
    // The answer appears only once it is complete. Chromium may never report the stream itself as finished.
    await page.getByText('Hello! How can I help with your documents?').first().waitFor();
  };

  // Missing keys are named and focused. A refused key says why, saves nothing and keeps what was typed.
  await page.goto(settings);
  await visible(page, 'Not connected.');
  await visible(page, 'Private text goes to Langfuse when this is on');
  await press(form, 'Test connection');
  await visible(form, 'Enter the public key.');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-invalid') === 'true');
  const cloud = form.getByRole('radio', {name: 'Langfuse Cloud'});
  await cloud.press('ArrowRight');
  await form.getByLabel('Base URL', {exact: true}).fill(server);
  await form.getByLabel('Public key', {exact: true}).fill(PUBLIC);
  const secret = form.getByLabel('Secret key', {exact: true});
  assert.equal(await secret.getAttribute('type'), 'password');
  await secret.fill('sk-lf-wrong');
  const refused = answered('PUT', 422);
  await press(form, 'Connect');
  await refused;
  await visible(form, 'Observability was not saved');
  assert.deepEqual(failures.splice(0), ['console HTTP 422']);
  assert.equal(await secret.inputValue(), 'sk-lf-wrong');
  assert.equal(await connection(), null);

  // Edits survive another tab. Testing saves nothing.
  await secret.fill(SECRET);
  await openTab(page, 'Organization');
  await openTab(page, 'Observability');
  assert.equal(await secret.inputValue(), SECRET);
  await press(form, 'Test connection');
  await visible(form, 'Connection works');
  assert.equal(await connection(), null);
  await save('Connect');
  await status('Connected');
  await checkLayout(page);
  await page.reload();
  await status('Connected');
  await visible(form, 'Project Support answers. No trace sent yet.');
  assert.equal(await secret.inputValue(), '');
  assert.ok(!(await page.content()).includes(SECRET));
  assert.equal(await toggle('Include message content').getAttribute('aria-checked'), 'false');

  // One answer without its text, one with it.
  await ask('Hello');
  await until(row => row.last_sent_at, 'The first trace was not sent');
  await page.goto(settings);
  await form.getByText(/^Project Support answers\. Last trace sent /).waitFor();
  await toggle('Include message content').press('Space');
  await save();
  await page.reload();
  await status('Connected');
  assert.equal(await toggle('Include message content').getAttribute('aria-checked'), 'true');
  await ask('Thanks');
  await until(row => row.last_sent_at, 'The second trace was not sent');

  // While Langfuse is down answers go on, the page says so, and sending can still be switched off.
  assert.equal((await fetch(server, {method: 'PUT', body: JSON.stringify({status: 503})})).status, 204);
  await ask('Hello');
  await until(row => row.last_error, 'The failure was not noted');
  await page.goto(settings);
  await status('Needs attention');
  await visible(form, 'The latest trace was not accepted');
  await checkLayout(page);
  await toggle('Send traces').press('Space');
  await save();
  await page.reload();
  await status('Off');
  await ask('Hi');

  // Another organization sees none of it.
  const created = await page.request.post(origin + '/api/v1/orgs', {
    data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
  });
  assert.equal(created.status(), 201);
  assert.equal(await connection(origin + '/api/v1/orgs/' + (await created.json()).id), null);
  await page.goto(settings);
  await status('Off');
  await form.getByLabel('Public key', {exact: true}).fill('pk-lf-unsaved');
  await change('A', 'B');
  await page.goto(settings);
  await visible(page, 'Not connected.');
  assert.equal(await form.getByLabel('Public key', {exact: true}).inputValue(), '');
  await change('B', 'A');

  // Disconnecting asks first, and works while Langfuse is down.
  await page.goto(settings);
  await press(form, 'Disconnect');
  const dialog = page.getByRole('dialog', {name: 'Disconnect Langfuse?'});
  await checkModal(page, dialog);
  await press(dialog, 'Cancel');
  await dialog.waitFor({state: 'hidden'});
  await press(form, 'Disconnect');
  const removed = answered('DELETE', 204);
  await press(dialog, 'Disconnect');
  await removed;
  await visible(page, 'Not connected.');
  assert.equal(await connection(), null);
};
