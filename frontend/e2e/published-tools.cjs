const assert = require('node:assert/strict');
const checkDrawer = require('./drawer.cjs');
const checkModal = require('./modal.cjs');
const openTab = require('./tab.cjs');

// Exercise the real forms and key routing. Only the model and outbound HTTPS service are simulated.
module.exports = async function publishedTools({page, org, origin, api, width, press, visible, checkLayout, upload}) {
  const dialog = page.getByRole('dialog');
  const channels = org + '/channels';
  const list = async () => (await page.request.get(channels)).json();
  const choice = async (label, name) => {
    await page.getByRole('combobox', {name: label, exact: true}).press('Enter');
    await page.getByRole('option', {name}).click();
  };
  await upload(page);
  await visible(page, 'Ready');
  await page.goto(origin + '/tools');
  await press(page, 'Add tool');
  await press(dialog, /^Custom API/);
  await checkDrawer(page);
  const back = dialog.getByRole('button', {name: 'Back', exact: true});
  await dialog.getByLabel('Connection name').fill('Notes');
  const purpose = dialog.getByLabel('When to use this tool');
  assert.equal(await purpose.getAttribute('required'), null);
  await press(dialog, 'Continue');
  await choice('Method', 'POST');
  await dialog.getByLabel('Endpoint URL').fill('https://notes.example.org/notes');
  await press(dialog, 'Add header');
  await dialog.getByLabel('Header name').fill('X-Api-Key');
  await dialog.getByLabel('Secret value').fill('fixture-original');
  assert.equal(await dialog.getByLabel('Secret value').getAttribute('type'), 'password');
  await press(dialog, 'Continue');
  await press(dialog, 'Add parameter');
  await dialog.getByLabel('Name', {exact: true}).fill('title');
  await press(dialog, 'Continue');
  await dialog.getByRole('button', {name: 'Save', exact: true}).waitFor();
  const initial = await back.boundingBox();
  const fields = dialog.getByLabel('Allowed response fields');
  const fieldsHelp = dialog.getByRole('button', {name: 'About Allowed response fields'});
  const tip = page.getByRole('tooltip');
  assert.doesNotMatch(await dialog.innerText(), /Press Enter to add a field/);
  await fieldsHelp.focus();
  await tip.waitFor();
  assert.match(await tip.innerText(), /Press Enter to add a field/);
  await page.keyboard.press('Escape');
  await tip.waitFor({state: 'hidden'});
  assert.ok(await dialog.isVisible());
  await fields.fill('status, eta');
  await fields.press('Enter');
  await fields.fill('status');
  await fields.press('Enter');
  await dialog.getByText(/Choose up to 20 unique/).waitFor();
  await fields.fill('');
  await dialog.getByText(/Choose up to 20 unique/).waitFor({state: 'hidden'});
  await fieldsHelp.waitFor();
  await press(dialog, 'Remove field eta');
  assert.ok(await fields.evaluate(node => document.activeElement === node));
  await dialog.getByRole('button', {name: 'Remove field status'}).waitFor();
  assert.equal(await dialog.getByRole('checkbox').isChecked(), false);
  await dialog.getByRole('checkbox').press('Space');
  // The long form scrolls independently of the drawer controls.
  await dialog.getByRole('checkbox').scrollIntoViewIfNeeded();
  assert.deepEqual(await back.boundingBox(), initial);
  assert.ok((await dialog.getByRole('heading', {name: 'Connect Custom API'}).boundingBox()).y >= 0);
  await checkLayout(page);
  const created = page.waitForResponse(r => r.url().endsWith('/tools/connectors') && r.request().method() === 'POST');
  await press(dialog, 'Save');
  const response = await created;
  assert.equal(response.status(), 201);
  const {connector} = await response.json();
  assert.deepEqual(connector.fields, ['status']);
  assert.match(connector.tools[0].description, /Notes/);
  assert.doesNotMatch(await response.text(), /fixture-original/);
  await page.waitForURL(/[/]tools[/]custom-api[/][a-f0-9]+$/);
  const connection = page.url();
  await press(page, 'Turn on Notes request');
  await page.getByRole('button', {name: 'Turn off Notes request'}).waitFor();

  await page.goto(origin + '/versions');
  const chosen = name => dialog.getByRole('button', {name: 'Remove ' + name, exact: true});
  const [write, knowledge] = [chosen('Notes'), chosen('Knowledge')];
  const add = async (name, value) => {
    await press(dialog, 'Add tool');
    const drawer = page.getByRole('dialog', {name: 'Add tools', exact: true});
    await checkDrawer(page, drawer);
    await drawer.getByRole('checkbox', {name}).press('Space');
    await press(drawer, 'Add tool');
    await drawer.waitFor({state: 'detached'});
    await value.waitFor();
  };
  // An incomplete preview cannot be confirmed. Recover without losing the entered name.
  await page.route(channels, route => route.fulfill({status: 200, contentType: 'text/html', body: '<html>private-marker</html>'}), {times: 1});
  await press(page, 'Publish version');
  await dialog.getByLabel('Version name').fill('Order notes');
  await visible(dialog, 'Could not load the publication summary');
  assert.ok(await dialog.getByRole('button', {name: 'Publish version'}).isDisabled());
  assert.doesNotMatch(await dialog.innerText(), /private-marker/);
  await press(dialog, 'Try again');
  await dialog.getByRole('region', {name: 'Publication summary'}).waitFor();
  assert.equal(await dialog.getByLabel('Version name').inputValue(), 'Order notes');
  await knowledge.waitFor();
  assert.equal(await write.count(), 0);
  await knowledge.press('Enter');
  // The rest is behind Add tool.
  await add(/^Notes POST/, write);
  const summary = dialog.getByRole('region', {name: 'Publication summary'});
  await summary.getByText(/Selected tools · Notes · POST/).waitFor();
  await summary.getByText(/Saved draft · 1 ready source/).waitFor();
  await checkDrawer(page);
  await press(dialog, 'Publish version');
  await press(page, 'Actions for Order notes (#1)');
  await page.getByRole('menuitem', {name: 'Save as new version'}).press('Enter');
  await dialog.getByLabel('Version name').fill('Read only');
  await visible(dialog, 'Confirm tools that can change data');
  assert.equal(await write.count(), 0);
  await add('Knowledge', knowledge);
  await checkDrawer(page);
  await press(dialog, 'Save as new version');
  await visible(page, 'Read only');
  for (const item of ['Rename', 'Delete version']) {
    await press(page, 'Actions for Order notes (#1)');
    await page.getByRole('menuitem', {name: item, exact: true}).press('Enter');
    await (item === 'Rename' ? checkDrawer : checkModal)(page);
    await press(dialog, 'Cancel');
    await dialog.waitFor({state: 'hidden'});
  }
  await checkLayout(page);

  // Rotate after publication. No preview write and no extra publication.
  await page.goto(connection);
  await openTab(page, 'Request');
  assert.equal(await page.getByLabel('Header name').inputValue(), 'X-Api-Key');
  const secret = page.getByLabel('Secret value');
  assert.equal(await secret.inputValue(), '');
  await secret.fill('fixture-rotated');
  await press(page, 'Save changes');
  await visible(page, 'Saved');
  // The form is empty again once the page holds the saved revision. A switch sent before that is refused as outdated.
  await secret.and(page.locator(':placeholder-shown')).waitFor();
  await press(page, 'Turn off Notes request');
  await page.getByRole('button', {name: 'Turn on Notes request'}).waitFor();

  for (const row of await list()) assert.equal((await page.request.delete(channels + '/' + row.id)).status(), 204);
  await page.goto(origin + '/channels');
  await visible(page, 'No channels yet');
  // Both entry points use the same right-side drawer, including the forms for each kind.
  const openDrawer = async () => {
    await press(page, 'Add channel');
    await visible(dialog, 'Add a channel');
    await checkDrawer(page);
  };
  await openDrawer();
  await press(dialog, /^Gmail/);
  await dialog.getByLabel('App password').fill('discard-this');
  await press(dialog, 'Back');
  await dialog.getByRole('button', {name: /^Gmail/}).and(page.locator(':focus')).waitFor();
  await press(dialog, /^Gmail/);
  assert.equal(await dialog.getByLabel('App password').inputValue(), '');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Add channel', exact: true}).and(page.locator(':focus')).waitFor();
  await openDrawer();
  await press(dialog, 'Cancel');
  await dialog.waitFor({state: 'hidden'});
  assert.deepEqual(await list(), []);

  await openDrawer();
  await press(dialog, /^Web chat/);
  const nameField = dialog.getByLabel('Name', {exact: true});
  assert.equal(await nameField.inputValue(), 'Web chat');
  const pending = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(channels, async route => {
    pending.resolve();
    await release.promise;
    await route.continue();
  }, {times: 1});
  await press(dialog, 'Add channel');
  await pending.promise;
  try {
    await page.keyboard.press('Escape');
    assert.ok(await dialog.isVisible());
    assert.ok(await dialog.getByRole('button', {name: 'Close', exact: true}).isDisabled());
    assert.ok(await nameField.isDisabled());
  } finally {
    release.resolve();
  }
  await page.getByRole('heading', {level: 1, name: 'Web chat', exact: true}).waitFor();
  const web = await list();
  assert.equal(web.length, 1);
  assert.equal((await page.request.delete(channels + '/' + web[0].id)).status(), 204);
  await page.goto(origin + '/channels');
  for (const name of ['Operations', 'Public']) {
    await openDrawer();
    await press(dialog, /^API/);
    await dialog.getByLabel('Name', {exact: true}).fill(name);
    await press(dialog, 'Add channel');
    await page.getByRole('heading', {level: 1, name, exact: true}).waitFor();
    await page.goto(origin + '/channels');
  }
  let reads = 0;
  page.on('request', request => { if (request.url() === channels && request.method() === 'GET') reads++; });
  await page.reload();
  await page.getByLabel('Search channels').fill('Oper');
  await choice('Kind', /^API/);
  await page.waitForURL(url => url.searchParams.get('kind') === 'api');
  await choice('Status', /^Off/);
  await page.waitForURL(url => url.searchParams.get('status') === 'off');
  assert.equal(reads, 1);
  const filtered = page.url();
  assert.equal(new URL(filtered).search, '?q=Oper&kind=api&status=off');
  const table = page.getByRole('table', {name: 'Channels'});
  await table.getByRole('link', {name: 'Operations', exact: true}).waitFor();
  assert.equal(await table.locator('tbody tr').count(), 1);
  if (width === 1440) {
    assert.equal(Math.round((await table.locator('thead tr').boundingBox()).height), 36);
    assert.equal(Math.round((await table.locator('tbody tr').boundingBox()).height), 56);
  } else {
    assert.ok((await table.locator('tbody tr').boundingBox()).height > 56);
  }
  const actions = page.getByRole('button', {name: 'Actions for Operations'});
  await actions.press('Enter');
  const focused = async name => page.getByRole('menuitem', {name}).and(page.locator(':focus')).waitFor();
  await focused('Configure');
  await page.keyboard.press('ArrowDown');
  await focused('Change version');
  await page.keyboard.press('ArrowDown');
  await focused('Remove channel');
  await page.keyboard.press('Home');
  await focused('Configure');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', {level: 1, name: 'Operations'}).waitFor();
  await openTab(page, 'API access');
  await press(page, 'New key');
  await checkDrawer(page);
  await dialog.getByLabel('Name', {exact: true}).fill('Temporary');
  await press(dialog, 'Create key');
  await visible(dialog, 'Copy your key now');
  await checkDrawer(page);
  await press(dialog, 'Done');
  await press(page, 'Actions for key Temporary');
  await page.getByRole('menuitem', {name: 'Revoke key'}).press('Enter');
  await checkModal(page);
  await press(dialog, 'Revoke key');
  await visible(page, 'No keys yet.');
  // Each opened tab is a step in the browser history. The link returns straight to the filtered table.
  await page.getByRole('link', {name: 'Channels', exact: true}).last().click();
  await page.waitForURL(filtered);
  await press(page, 'Actions for Operations');
  await page.getByRole('menuitem', {name: 'Change version'}).press('Enter');
  await dialog.getByRole('combobox').and(page.locator(':enabled')).waitFor();
  await choice('Version', /Order notes/);
  await checkDrawer(page);
  await press(dialog, 'Change version');
  await visible(page, width === 360 ? 'Version 1' : 'Pinned · Version 1');
  const [pinned, follower] = await list();
  assert.deepEqual([pinned.version, follower.version], [1, 2]);
  const path = channels + '/' + pinned.id;
  assert.equal((await page.request.patch(path, {data: {enabled: true}})).status(), 200);
  const {key} = await (await page.request.post(path + '/keys', {data: {name: 'fixture'}})).json();
  const answer = await page.request.post(origin + '/api/v1/responses', {
    headers: {Authorization: 'Bearer ' + key}, data: {question: 'Add the note Delivery'},
  });
  assert.equal(answer.status(), 200);
  const result = await answer.json();
  assert.equal(result.version, 1);
  assert.equal(result.answer, 'Added. [1]');
  assert.doesNotMatch(JSON.stringify(result), /fixture-rotated|excluded-field/);
  await page.goto(origin + '/channels');
  await page.getByRole('link', {name: 'Operations', exact: true}).waitFor();
  assert.ok((await list())[0].last_activity_at);
  await checkLayout(page);

  // This workspace has real recorded attempts, but the fixture supplies no rates.
  const usage = page.waitForResponse(r => r.url().endsWith('/dashboard/usage?days=7'));
  await page.goto(origin + '/dashboard');
  const ledger = await (await usage).json();
  assert.ok(ledger.total.attempts > 0);
  assert.deepEqual(ledger.total.amounts, []);
  await visible(page, 'Spend unavailable');
  const operations = page.getByRole('list', {name: 'Busiest operations'});
  await operations.waitFor();
  const bars = operations.getByRole('listitem');
  assert.equal(await bars.count(), Math.min(5, ledger.operations.length));
  assert.ok(await bars.first().locator('[aria-hidden] > div').evaluate(el => el.getBoundingClientRect().width > 0));
  await page.getByRole('group', {name: 'Spend', exact: true}).getByRole('button', {name: 'Spend'}).press('Enter');
  const panel = page.getByRole('dialog', {name: 'Spend'});
  await panel.waitFor();
  assert.equal(await panel.getByRole('group', {name: /Daily spend in/}).count(), 0);
  const chart = panel.getByRole('group', {name: 'Attempts by day'});
  const selected = chart.getByRole('button', {pressed: true});
  const today = ledger.daily.at(-1);
  assert.ok((await selected.getAttribute('aria-label')).includes(today.attempts + ' attempt'));
  await selected.press('Home');
  await visible(chart, 'Before tracking began');
  await checkLayout(page);
  await page.goto(origin + '/channels');

  const second = await page.request.post(api + '/orgs', {
    data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
  });
  assert.equal(second.status(), 201);
  await page.reload();
  await page.getByRole('link', {name: 'Operations', exact: true}).click();
  await page.getByRole('heading', {level: 1, name: 'Operations'}).waitFor();
  if (width === 360) await press(page, 'Open navigation');
  await press(page, 'Organization: Workspace A');
  await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
  await visible(page, 'Channel not found');
  await page.goto(connection);
  await visible(page, 'Tool not found');
  assert.equal(await page.getByLabel('Secret value').count(), 0);
};
