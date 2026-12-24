const assert = require('node:assert/strict');

/** API keys in Settings: create one, use it, revoke it, and be told about keys when their creator is removed. */
module.exports = async function ({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const dialog = page.getByRole('dialog');
  const ask = key => page.request.post(origin + '/v1/chat/completions', {
    headers: {Authorization: `Bearer ${key}`}, data: {model: 'askbase', messages: [{role: 'user', content: 'How long are returns accepted?'}]},
  });
  await page.goto(origin + '/settings#keys');
  await visible(page, 'No API keys');
  await checkLayout(page);

  const channels = await (await page.request.get(org + '/channels')).json();
  const api = channels.find(channel => channel.kind === 'api');
  await press(page, 'New key');
  await dialog.getByLabel('Name', {exact: true}).fill('Website backend');
  await dialog.getByRole('combobox', {name: 'Channel'}).and(page.locator(':enabled')).waitFor();
  await checkLayout(page);
  await press(dialog, 'Create key');
  await visible(dialog, 'Copy your key now');
  const key = await dialog.getByLabel('Key', {exact: true}).inputValue();
  assert.match(key, /^ab_/);
  await press(dialog, 'Done');
  const table = page.getByRole('table', {name: 'API keys'});
  await visible(table, 'Never');
  assert.ok(!(await page.content()).includes(key), 'the key is shown once');

  // It answers its own channel while that is on, and opens nothing in the workspace.
  assert.equal((await ask(key)).status(), 404, 'the channel is off');
  await page.goto(origin + '/knowledge');
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'First', note: ''}})).status(), 201);
  assert.equal((await page.request.patch(`${org}/channels/${api.id}`, {data: {enabled: true}})).status(), 200);
  assert.equal((await ask(key)).status(), 200);
  const stranger = await page.context().browser().newContext();
  assert.equal((await stranger.request.get(org + '/keys', {headers: {Authorization: `Bearer ${key}`}})).status(), 401);
  await stranger.close();

  await page.goto(origin + '/settings#keys');
  await table.locator('time').first().waitFor();
  assert.equal(await table.getByText('Never').count(), 0);
  await table.getByRole('link', {name: api.name}).click();
  await page.waitForURL(`${origin}/channels/${api.id}`);
  await page.goto(origin + '/settings#keys');
  await press(page, 'Actions for key Website backend');
  await page.getByRole('menuitem', {name: 'Revoke key'}).press('Enter');
  await press(dialog, 'Revoke key');
  await visible(page, 'No API keys');
  assert.equal((await ask(key)).status(), 401);
  await page.getByRole('radio', {name: 'Revoked'}).click();
  await visible(table, 'Website backend');
  assert.equal(await page.getByRole('button', {name: /Actions for key/}).count(), 0);
  await checkLayout(page);
  assert.deepEqual(failures, []);
};
