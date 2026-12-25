const assert = require('node:assert/strict');
const openTab = require('./tab.cjs');

// Slack on the Channels page and a channel's own page: connect from the Add channel drawer, test, enable, empty and
// refill the optional allow list, disable, remove, and a revoked token.
// A local stand-in answers Slack's Web API; its tokens are the only ones it accepts or revokes.
module.exports = async function slack({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'slack');
  const secrets = /xoxb-journey|journey-signing-secret/;
  const toggle = page.getByRole('switch', {name: 'Slack on'});
  const dialog = page.getByRole('dialog');
  const section = name => page.getByRole('region', {name, exact: true});
  const heading = name => page.getByRole('heading', {level: 1, name, exact: true});
  // Connecting posts to the kind's address. Everything after addresses the channel by its id.
  const response = method => page.waitForResponse(r => r.url().startsWith(org + '/channels/') && !r.url().endsWith('/test') && r.request().method() === method);
  // At a narrow width a toast covers the switch, so wait until the toasts are gone before using it.
  const flip = async () => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, {timeout: 12000});
    await toggle.click();
  };
  const fill = async (token, people) => {
    await press(page, 'Add channel');
    await press(dialog, /^Slack/);
    await dialog.getByLabel('App manifest', {exact: true}).waitFor();
    await press(dialog, 'Next');
    await dialog.getByText('Optional', {exact: true}).waitFor();
    await dialog.getByLabel('Bot token').fill(token);
    await dialog.getByLabel('Signing secret').fill('journey-signing-secret');
    await dialog.getByLabel('Allowed Slack users', {exact: true}).fill(people);
  };

  // Enabling a channel needs a version.
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  await page.goto(origin + '/channels');
  await heading('Channels').waitFor();
  assert.equal(await row(), undefined);
  assert.equal(await toggle.count(), 0);

  // Connect: both secrets are write-only and an id that is not a Slack member is refused before anything is sent.
  await fill('xoxb-journey-token', 'not-an-id');
  await visible(dialog, 'Enter Slack member ids such as U012ABCDEF, separated by commas.');
  assert.equal(await button(dialog, 'Connect Slack').isDisabled(), true);
  await dialog.getByLabel('Allowed Slack users').fill('U01ALLOWED');
  const connected = response('POST');
  await press(dialog, 'Connect Slack');
  assert.equal((await connected).status(), 201);
  // The last step shows where the event URL goes; closing it opens the new channel's page.
  await press(dialog, 'Done');
  // The new channel's page opens.
  await heading('Slack').waitFor();
  await openTab(page, 'Connection');
  await visible(page, 'No public address');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  assert.doesNotMatch(JSON.stringify(await row()), secrets);
  assert.deepEqual([(await row()).status, (await row()).enabled, (await row()).config], ['off', false, {allowed_users: ['U01ALLOWED']}]);
  assert.equal(new URL(page.url()).pathname, '/channels/' + (await row()).id);

  const credentials = section('Credentials');
  await credentials.getByLabel('New bot token').fill('xoxb-journey-token');
  await credentials.getByLabel('New signing secret').fill('rotated-journey-secret');
  const replaced = response('PUT');
  await press(credentials, 'Save changes');
  assert.equal((await replaced).status(), 200);
  await visible(credentials, 'Saved');
  assert.equal(await credentials.getByLabel('New signing secret').inputValue(), '');
  assert.doesNotMatch(JSON.stringify(await row()), /rotated-journey-secret|xoxb-journey/);

  // Test connection reports who the bot is.
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Connection verified');
  await visible(page, 'Connected as askbase in Acme Workspace.');
  assert.equal((await row()).status, 'off');
  await checkLayout(page);

  // Enable, empty the optional allow list while it is on and limit it again, then disable. Saving the people leaves
  // the name, instructions and version alone.
  const enabled = response('PATCH');
  await flip();
  assert.equal((await enabled).status(), 200);
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  assert.deepEqual([(await row()).status, (await row()).enabled], ['connected', true]);
  await openTab(page, 'Settings');
  const people = section('Allowed people');
  await people.getByLabel('Allowed Slack users').fill('');
  await visible(page, 'Unsaved changes');
  await openTab(page, 'Connection');
  assert.equal(await button(section('Credentials'), 'Save changes').isDisabled(), true);
  await openTab(page, 'Settings');
  await press(people, 'Save changes');
  await visible(people, 'Saved');
  assert.deepEqual([(await row()).config, (await row()).enabled, (await row()).name, (await row()).instructions], [{allowed_users: []}, true, 'Slack', '']);
  await people.getByLabel('Allowed Slack users').fill('U01ALLOWED');
  await press(people, 'Save changes');
  await visible(people, 'Saved');
  assert.deepEqual((await row()).config, {allowed_users: ['U01ALLOWED']});
  // Delay one committed save until the other section's newer response has been rendered.
  const instructions = section('Instructions');
  const firstCommitted = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route(org + '/channels/' + (await row()).id, async route => {
    const result = await route.fetch();
    firstCommitted.resolve();
    await release.promise;
    await route.fulfill({response: result});
  }, {times: 1});
  await instructions.getByLabel('Instructions for this channel', {exact: true}).fill('Use short replies.');
  await press(instructions, 'Save changes');
  await firstCommitted.promise;
  await people.getByLabel('Allowed Slack users').fill('U02ALLOWED');
  await press(people, 'Save changes');
  await visible(people, 'Saved');
  release.resolve();
  await visible(instructions, 'Saved');
  assert.equal(await people.getByLabel('Allowed Slack users').inputValue(), 'U02ALLOWED');
  assert.deepEqual((await row()).config, {allowed_users: ['U02ALLOWED']});
  assert.equal((await row()).instructions, 'Use short replies.');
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
  assert.equal(new URL(page.url()).pathname, '/channels');
  assert.equal(await toggle.count(), 0);
  assert.equal(await row(), undefined);

  // A revoked token marks the channel as needing attention and keeps it.
  await fill('xoxb-journey-revoked', 'U01ALLOWED, U02ALLOWED');
  const again = response('POST');
  await press(dialog, 'Connect Slack');
  assert.equal((await again).status(), 201);
  // The last step shows where the event URL goes; closing it opens the new channel's page.
  await press(dialog, 'Done');
  await heading('Slack').waitFor();
  await openTab(page, 'Connection');
  // The channel says Off until it is on, so turn it on before the test fails.
  await flip();
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-label="Slack on"]')?.getAttribute('aria-checked') === 'true');
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Slack rejected the bot token. Connect Slack again with a valid token.');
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
