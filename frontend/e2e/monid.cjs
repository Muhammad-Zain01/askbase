const assert = require('node:assert/strict');
const checkDrawer = require('./drawer.cjs');
const checkModal = require('./modal.cjs');
const openTab = require('./tab.cjs');

const KEY = 'monid_live_fixture-key';
const QUESTION = 'What do people say about Blue Door Cafe in Oslo?';

// Connect Monid with a key alone, ask a question it answers in three steps, switch it off, ask again and disconnect it.
// A local stand-in for Monid's API answers; the forms, the agent, its limits and the saved answer are real.
module.exports = async function monid({page, org, origin, press, visible, checkLayout, failures}) {
  const dialog = page.getByRole('dialog');
  const connector = async () => (await (await page.request.get(org + '/tools')).json()).connectors.find(item => item.kind === 'monid');
  const saved = (path, status) => page.waitForResponse(r => r.url().includes(path) && r.request().method() !== 'GET' && r.status() === status);
  const ask = async question => {
    await page.getByPlaceholder('Ask a question…').fill(question);
    const answered = page.waitForResponse(r => r.url().endsWith('/chat'));
    await press(page, 'Send question');
    assert.equal((await answered).status(), 200);
  };

  // A wrong key says why, saves nothing and can be corrected in place.
  await page.goto(origin + '/settings#integrations');
  const section = page.getByRole('region', {name: 'Data & research', exact: true});
  await section.getByText('Monid', {exact: true}).waitFor();
  await press(page, 'Connect Monid');
  await checkDrawer(page);
  assert.equal(await dialog.getByLabel('Base URL').count(), 0);
  const key = dialog.getByLabel('API key', {exact: true});
  assert.equal(await key.getAttribute('type'), 'password');
  await key.fill('monid_live_wrong');
  const refused = saved('/tools/apps/monid', 422);
  await press(dialog, 'Connect Monid');
  await refused;
  await visible(dialog, 'Monid was not connected');
  assert.deepEqual(failures.splice(0), ['console HTTP 422']);
  assert.equal(await connector(), undefined);
  await key.fill(KEY);
  const connected = saved('/tools/apps/monid', 201);
  await press(dialog, 'Connect Monid');
  await connected;
  await visible(dialog, 'Connection verified');
  assert.equal(await dialog.getByLabel('New API key').inputValue(), '');
  await checkLayout(page);

  // It is on straight away, for Draft chat only, and stays connected after a reload.
  await press(dialog, 'Close');
  await page.reload();
  await section.getByText('Connected', {exact: true}).waitFor();
  assert.ok(!(await page.content()).includes(KEY));
  await page.goto(origin + '/tools/apps/monid');
  const toggle = page.getByRole('switch', {name: 'Monid Monid tools in draft chat'});
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  assert.deepEqual(await page.getByRole('tab').allInnerTexts(), ['Tools', 'Model instructions']);
  await openTab(page, 'Model instructions');
  await openTab(page, 'Tools');
  await checkLayout(page);

  // Three steps, one source, and the same after a reload. Knowledge search is off, so every step is Monid's.
  assert.equal((await page.request.patch(org + '/tools/switch', {data: {name: 'knowledge', enabled: false}})).status(), 204);
  await page.goto(origin + '/chat');
  await ask(QUESTION);
  const steps = async () => {
    await page.getByText('Visitors like the flat white.').first().waitFor();
    for (const label of ['Find a data tool', 'Read its fields', 'Get the data']) {
      await page.getByText(label + ' · Monid · complete').first().waitFor();
    }
    await page.getByText(/Monid · mapsource/).first().waitFor();
  };
  await steps();
  await page.reload();
  await steps();
  assert.ok(!(await page.content()).includes(KEY));
  await checkLayout(page);

  // Switched off, the next question has no such tool.
  await page.goto(origin + '/tools/apps/monid');
  const off = saved('/tools/connectors/', 204);
  await toggle.press('Enter');
  await off;
  await page.waitForFunction(() => document.querySelector('[role=switch]')?.getAttribute('aria-checked') === 'false');
  await page.goto(origin + '/chat');
  await ask('Can you look up reviews?');
  await page.getByText('I cannot look that up.').first().waitFor();

  // Disconnecting asks first and removes it.
  await page.goto(origin + '/settings#integrations');
  await press(page, 'Manage Monid');
  await press(dialog, 'Disconnect');
  const removed = saved('/tools/connectors/', 204);
  const confirmation = page.getByRole('dialog', {name: 'Disconnect Monid?'});
  await checkModal(page, confirmation);
  await press(confirmation, 'Disconnect');
  await removed;
  await page.getByRole('button', {name: 'Connect Monid', exact: true}).waitFor();
  assert.equal(await connector(), undefined);
};
