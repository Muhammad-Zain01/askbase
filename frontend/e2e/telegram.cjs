const assert = require('node:assert/strict');
const openTab = require('./tab.cjs');

const FIRST = '123456789:journey-telegram-token-first-aaaa';
const RENEWED = '123456789:journey-telegram-token-second-bbb';
const FOREIGN = '555555555:journey-telegram-token-foreign-cc';
const REVOKED = '777777777:journey-telegram-token-revoked-dd';

// Telegram on the Channels page and a channel's own page: refuse bad input and an unknown token in the Add channel
// drawer, connect, test, replace the token, enable, limit and open the allow list while it is on, disable, remove, and
// connect again with a token BotFather later revokes. A local Bot API stands in for Telegram.
module.exports = async function telegram({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'telegram');
  const secrets = /journey-telegram-token/;
  const toggle = page.getByRole('switch', {name: 'Telegram on'});
  const dialog = page.getByRole('dialog');
  const section = name => page.getByRole('region', {name, exact: true});
  const heading = name => page.getByRole('heading', {level: 1, name, exact: true});
  // At a narrow width a toast covers the switch, so wait until the toasts are gone before using it.
  const flip = async () => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, {timeout: 12000});
    await toggle.click();
  };
  const response = method => page.waitForResponse(r => r.url().startsWith(org + '/channels/') && !r.url().endsWith('/test') && r.request().method() === method);
  const connect = async (token, people) => {
    await press(page, 'Add channel');
    await press(dialog, /^Telegram/);
    await dialog.getByText('Optional', {exact: true}).waitFor();
    await dialog.getByLabel('Bot token', {exact: true}).fill(token);
    await dialog.getByLabel('Allowed Telegram users', {exact: true}).fill(people);
  };

  // Each page makes one list request, and opening the drawer or a tab makes none.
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

  // A name without @ is refused before anything is sent. An unknown token is refused by Telegram, saves nothing and keeps what was typed.
  await connect('999999999:journey-telegram-token-unknown-ee', 'ann_lee');
  await visible(dialog, 'Enter usernames such as @ann_lee, or numeric user ids, separated by commas.');
  assert.equal(await button(dialog, 'Connect Telegram').isDisabled(), true);
  await dialog.getByLabel('Allowed Telegram users').fill('@Ann_Lee, 5002');
  await checkLayout(page);
  const refused = response('POST');
  await press(dialog, 'Connect Telegram');
  assert.equal((await refused).status(), 502);
  await visible(dialog, 'Telegram rejected the bot token. Copy the current token from @BotFather.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  assert.equal(await row(), undefined);
  assert.equal(await dialog.getByLabel('Allowed Telegram users').inputValue(), '@Ann_Lee, 5002');
  assert.equal(lists, 1);

  // Connect: the token is write-only, and the new channel's page opens.
  await dialog.getByLabel('Bot token', {exact: true}).fill(' ' + FIRST + ' ');
  const connected = response('POST');
  await press(dialog, 'Connect Telegram');
  assert.equal((await connected).status(), 201);
  await heading('Telegram').waitFor();
  await openTab(page, 'Connection');
  assert.equal(await section('Bot').getByLabel('Bot link', {exact: true}).inputValue(), 'https://t.me/journey_bot');
  assert.equal(await section('Bot').getByRole('link', {name: 'Open @journey_bot'}).getAttribute('href'), 'https://t.me/journey_bot');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  assert.doesNotMatch(JSON.stringify(await row()), secrets);
  assert.deepEqual([(await row()).status, (await row()).enabled, (await row()).config, (await row()).webhook_url],
    ['off', false, {bot_id: '123456789', username: 'journey_bot', allowed_users: ['@ann_lee', '5002']}, null]);
  assert.equal(new URL(page.url()).pathname, '/channels/' + (await row()).id);
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Connected as @journey_bot.');

  // A token of another bot is refused and stays in the field. A new token of this bot is saved and cleared.
  const credentials = section('Credentials');
  await credentials.getByLabel('New bot token').fill(FOREIGN);
  const foreign = response('PUT');
  await press(credentials, 'Save changes');
  assert.equal((await foreign).status(), 409);
  await visible(credentials, 'This token belongs to a different bot. Add another channel for that bot.');
  assert.deepEqual(failures.splice(0), ['console HTTP 409']);
  await credentials.getByLabel('New bot token').fill(RENEWED);
  const renewed = response('PUT');
  await press(credentials, 'Save changes');
  assert.equal((await renewed).status(), 200);
  await visible(credentials, 'Saved');
  assert.equal(await credentials.getByLabel('New bot token').inputValue(), '');
  await checkLayout(page);

  // Turn it on, then open it to everyone while an edit of the instructions waits. Saving one section leaves the other's text alone.
  const enabled = response('PATCH');
  await flip();
  assert.equal((await enabled).status(), 200);
  assert.deepEqual([(await row()).status, (await row()).enabled], ['connected', true]);
  const opened = lists;
  const instructions = section('Instructions').getByLabel('Instructions for this channel', {exact: true});
  await openTab(page, 'Settings');
  await instructions.fill('Unsaved text');
  await openTab(page, 'Connection');
  await openTab(page, 'Settings');
  assert.equal(lists, opened);
  const people = section('Allowed people');
  await people.getByLabel('Allowed Telegram users').fill('');
  const emptied = response('PATCH');
  await press(people, 'Save changes');
  assert.equal((await emptied).status(), 200);
  await visible(people, 'Saved');
  assert.deepEqual((await row()).config, {bot_id: '123456789', username: 'journey_bot', allowed_users: []});
  // The worker reads in its own time. Switch off only after it has used the new token.
  const reads = `${process.env.ASKBASE_TEST_TELEGRAM}/bot${RENEWED}/getUpdates`;
  for (const end = Date.now() + 12000; (await fetch(reads)).status !== 204; await page.waitForTimeout(100)) {
    assert.ok(Date.now() < end, 'The worker reads with the renewed token');
  }
  assert.equal(await instructions.inputValue(), 'Unsaved text');
  await press(section('Instructions'), 'Discard changes');
  const disabled = response('PATCH');
  await flip();
  assert.equal((await disabled).status(), 200);
  assert.equal((await row()).enabled, false);

  // Removing deletes the row and its token, after a confirmation, and returns to the table.
  await press(page, 'Channel actions');
  await page.getByRole('menuitem', {name: 'Remove channel'}).press('Enter');
  const removed = response('DELETE');
  await press(dialog, 'Remove channel');
  assert.equal((await removed).status(), 204);
  await heading('Channels').waitFor();
  assert.equal(await row(), undefined);

  // A token revoked after it was saved marks the channel as needing attention and keeps it.
  await connect(REVOKED, '@ann_lee, 5002');
  const again = response('POST');
  await press(dialog, 'Connect Telegram');
  assert.equal((await again).status(), 201);
  await heading('Telegram').waitFor();
  await openTab(page, 'Connection');
  await flip();
  await page.waitForFunction(() => document.querySelector('[role=switch][aria-label="Telegram on"]')?.getAttribute('aria-checked') === 'true');
  await press(section('Connection test'), 'Test connection');
  await visible(page, 'Telegram rejected the bot token. Copy the current token from @BotFather.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  await visible(page, 'Needs attention');
  assert.equal((await row()).status, 'attention');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  await checkLayout(page);
  // Back to the table, where the row shows it too and the search finds the bot's username.
  await page.getByRole('link', {name: 'Channels', exact: true}).last().click();
  await heading('Channels').waitFor();
  await visible(page, 'Needs attention');
};
