const assert = require('node:assert/strict');
const openTab = require('./tab.cjs');

// Gmail on the Channels page and a channel's own page: refuse bad input and a wrong app password in the Add channel
// drawer, connect, test, enable, empty the allow list while it is on, disable, remove, and connect again with an app
// password Google later revokes.
// A local IMAP and SMTP server stands in for Gmail; its accounts are the only ones it accepts.
module.exports = async function gmail({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'gmail');
  const secrets = /journey ?password|revoked ?password/;
  const toggle = page.getByRole('switch', {name: 'Gmail on'});
  const dialog = page.getByRole('dialog');
  const section = name => page.getByRole('region', {name, exact: true});
  const heading = name => page.getByRole('heading', {level: 1, name, exact: true});
  // At a narrow width a toast covers the switch, so wait until the toasts are gone before using it.
  const flip = async () => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, {timeout: 12000});
    await toggle.click();
  };
  // Connecting posts to the kind's address. Everything after addresses the channel by its id.
  const response = method => page.waitForResponse(r => r.url().startsWith(org + '/channels/') && !r.url().endsWith('/test') && r.request().method() === method);
  const connect = async (address, password, senders) => {
    await press(page, 'Add channel');
    await press(dialog, /^Gmail/);
    await dialog.getByText('Optional', {exact: true}).waitFor();
    await dialog.getByLabel('Gmail address').fill(address);
    await dialog.getByLabel('App password').fill(password);
    await dialog.getByLabel('Allowed senders', {exact: true}).fill(senders);
  };

  // Each page makes one list request, and typing in a section makes none.
  let lists = 0;
  page.on('request', r => { if (r.method() === 'GET' && r.url() === org + '/channels') lists += 1; });

  // Enabling a channel needs a version.
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  await page.goto(origin + '/channels');
  await heading('Channels').waitFor();
  assert.equal(lists, 1);
  assert.equal(await row(), undefined);
  assert.equal(await toggle.count(), 0);

  // Not an address or a domain is refused before anything is sent. A wrong app password is refused by Gmail and saves nothing.
  await connect('journey.bot@gmail.com', 'wrong password here', 'not an address');
  await visible(dialog, 'Enter email addresses such as person@example.com, or a whole domain such as @example.com, separated by commas.');
  assert.equal(await button(dialog, 'Connect Gmail').isDisabled(), true);
  await dialog.getByLabel('Allowed senders').fill('Ann@Example.com, @example.org');
  const refused = response('POST');
  await press(dialog, 'Connect Gmail');
  assert.equal((await refused).status(), 502);
  await visible(dialog, 'Gmail rejected the address or app password. Check them and connect Gmail again.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  assert.equal(await row(), undefined);
  assert.doesNotMatch(await page.locator('body').innerText(), /wrong password here/);

  // Connect: the password is accepted with the spaces Google shows, and is write-only.
  await dialog.getByLabel('App password').fill('journey password' + 'xx');
  const connected = response('POST');
  await press(dialog, 'Connect Gmail');
  assert.equal((await connected).status(), 201);
  // The new channel's page opens.
  await heading('Gmail').waitFor();
  await openTab(page, 'Connection');
  await visible(page, 'journey.bot@gmail.com');
  await button(section('Connection test'), 'Test connection').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  assert.doesNotMatch(JSON.stringify(await row()), secrets);
  assert.deepEqual([(await row()).status, (await row()).enabled, (await row()).config, (await row()).webhook_url],
    ['off', false, {address: 'journey.bot@gmail.com', allowed_users: ['ann@example.com', '@example.org']}, null]);
  assert.equal(new URL(page.url()).pathname, '/channels/' + (await row()).id);

  const credentials = section('Credentials');
  await credentials.getByLabel('New app password').fill('journey passwordxx');
  const replaced = response('PUT');
  await press(credentials, 'Save changes');
  assert.equal((await replaced).status(), 200);
  await visible(credentials, 'Saved');
  assert.equal(await credentials.getByLabel('New app password').inputValue(), '');

  // Test connection reports the address it signed in as.
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Connection verified');
  await visible(page, 'Signed in as journey.bot@gmail.com.');
  assert.equal((await row()).status, 'off');
  await checkLayout(page);

  // Enable and empty the optional allow list while it is on. Saving the senders leaves the name and instructions alone.
  const enabled = response('PATCH');
  await flip();
  assert.equal((await enabled).status(), 200);
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  assert.deepEqual([(await row()).status, (await row()).enabled], ['connected', true]);
  const before = lists;
  await openTab(page, 'Settings');
  const senders = section('Allowed senders');
  await senders.getByLabel('Allowed senders').fill('');
  // Only the section with an edit offers to save it.
  assert.equal(await button(section('Instructions'), 'Save changes').count(), 0);
  assert.equal(lists, before);
  const emptied = response('PATCH');
  await press(senders, 'Save changes');
  assert.equal((await emptied).status(), 200);
  await visible(senders, 'Saved');
  assert.deepEqual([(await row()).config.allowed_users, (await row()).name, (await row()).instructions], [[], 'Gmail', '']);
  assert.deepEqual(failures.splice(0), []);
  const disabled = response('PATCH');
  await flip();
  assert.equal((await disabled).status(), 200);
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  assert.equal((await row()).enabled, false);

  // Removing deletes the row and its credentials, after a confirmation, and returns to the table.
  await press(page, 'Channel actions');
  await page.getByRole('menuitem', {name: 'Remove channel'}).press('Enter');
  const removed = response('DELETE');
  await press(dialog, 'Remove channel');
  assert.equal((await removed).status(), 204);
  await heading('Channels').waitFor();
  assert.equal(await toggle.count(), 0);
  assert.equal(await row(), undefined);

  // An app password Google revokes after it was saved marks the channel as needing attention and keeps it.
  await connect('revoked.bot@gmail.com', 'revoked passwordxx', 'ann@example.com, @example.org');
  const again = response('POST');
  await press(dialog, 'Connect Gmail');
  assert.equal((await again).status(), 201);
  await heading('Gmail').waitFor();
  await openTab(page, 'Connection');
  // The channel says Off until it is on, so turn it on before the test fails.
  await flip();
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-label="Gmail on"]')?.getAttribute('aria-checked') === 'true');
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Gmail rejected the address or app password. Check them and connect Gmail again.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  await visible(page, 'Needs attention');
  assert.equal((await row()).status, 'attention');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  await checkLayout(page);
  // Back to the table, where the row shows it too.
  await page.getByRole('link', {name: 'Channels', exact: true}).last().click();
  await heading('Channels').waitFor();
  await visible(page, 'Needs attention');
};
