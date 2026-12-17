const assert = require('node:assert/strict');

// Slack on the Channels page: connect, test, enable, refuse an empty allow list, disable, and a revoked token.
// A local stand-in answers Slack's Web API; its tokens are the only ones it accepts or revokes.
module.exports = async function slack({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'slack');
  const secrets = /xoxb-journey|journey-signing-secret/;
  const toggle = page.getByRole('switch', {name: 'Slack on'});
  const drawer = page.getByRole('dialog');
  const closeDrawer = async () => {
    await page.keyboard.press('Escape');
    await drawer.waitFor({state: 'detached'});
  };
  const response = method => page.waitForResponse(r => r.url() === org + '/channels/slack' && r.request().method() === method);

  // Enabling a channel needs a release.
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/releases')).status(), 201);
  await page.goto(origin + '/channels');
  await visible(page, 'Needs setup');
  assert.deepEqual([(await row()).status, (await row()).enabled, (await row()).webhook_url], ['setup', false, null]);
  assert.equal(await toggle.isDisabled(), true);

  // Connect: both secrets are write-only and an id that is not a Slack member is refused before anything is sent.
  await press(page, 'Configure Slack');
  await drawer.getByLabel('Bot token').fill('xoxb-journey-token');
  await drawer.getByLabel('Signing secret').fill('journey-signing-secret');
  await drawer.getByLabel('Allowed Slack users').fill('not-an-id');
  await visible(drawer, 'Enter Slack member ids such as U012ABCDEF, separated by commas.');
  assert.equal(await button(drawer, 'Connect Slack').isDisabled(), true);
  await drawer.getByLabel('Allowed Slack users').fill('U01ALLOWED');
  const connected = response('POST');
  await press(drawer, 'Connect Slack');
  assert.equal((await connected).status(), 201);
  await visible(drawer, 'No public address');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  assert.doesNotMatch(JSON.stringify(await row()), secrets);
  assert.deepEqual([(await row()).status, (await row()).enabled, (await row()).config], ['off', false, {allowed_users: ['U01ALLOWED']}]);

  // Test connection reports who the bot is.
  await press(drawer, 'Test connection');
  await visible(drawer, 'Connection verified');
  await visible(drawer, 'Connected as askbase in Acme Workspace.');
  assert.equal((await row()).status, 'off');
  await checkLayout(page);
  await closeDrawer();

  // Enable, refuse to empty the allow list while it is on, and disable.
  const enabled = response('PATCH');
  await toggle.click();
  assert.equal((await enabled).status(), 200);
  assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  assert.deepEqual([(await row()).status, (await row()).enabled], ['connected', true]);
  await press(page, 'Configure Slack');
  await drawer.getByLabel('Allowed Slack users').fill('');
  await press(drawer, 'Save changes');
  await visible(drawer, 'Slack needs at least one allowed Slack user to be on.');
  assert.deepEqual((await row()).config, {allowed_users: ['U01ALLOWED']});
  assert.deepEqual(failures.splice(0), ['console HTTP 422']);
  await press(drawer, 'Discard changes');
  await closeDrawer();
  const disabled = response('PATCH');
  await toggle.click();
  assert.equal((await disabled).status(), 200);
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  assert.equal((await row()).enabled, false);

  // Disconnect removes the row and its credentials.
  await press(page, 'Configure Slack');
  await press(drawer, 'Disconnect');
  const removed = response('DELETE');
  await press(drawer, 'Confirm disconnect and remove credentials');
  assert.equal((await removed).status(), 204);
  await button(drawer, 'Connect Slack').waitFor();
  assert.deepEqual([(await row()).status, (await row()).webhook_url], ['setup', null]);

  // A revoked token marks the row as needing attention and keeps it.
  await drawer.getByLabel('Bot token').fill('xoxb-journey-revoked');
  await drawer.getByLabel('Signing secret').fill('journey-signing-secret');
  await drawer.getByLabel('Allowed Slack users').fill('U01ALLOWED, U02ALLOWED');
  const again = response('POST');
  await press(drawer, 'Connect Slack');
  assert.equal((await again).status(), 201);
  await closeDrawer();
  // The row says Off until it is on, so turn it on before the test fails.
  await toggle.click();
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-label="Slack on"]')?.getAttribute('aria-checked') === 'true');
  await press(page, 'Configure Slack');
  await press(drawer, 'Test connection');
  await visible(drawer, 'Slack rejected the bot token. Connect Slack again with a valid token.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  await visible(drawer, 'Slack needs attention');
  assert.equal((await row()).status, 'attention');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  await checkLayout(page);
  await closeDrawer();
  await visible(page, 'Needs attention');
};
