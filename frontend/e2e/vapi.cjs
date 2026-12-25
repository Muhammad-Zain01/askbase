const assert = require('node:assert/strict');

/**
 * A Vapi channel: add it with its key, hear answers, pause, rotate the key and edit what callers hear.
 * This installation has no public address, so the page's first list and the add reply get one here. Vapi itself is
 * never reached: the requests are the ones it would send.
 */
module.exports = async function ({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const address = 'https://ask.example.com/api/v1/vapi';
  const dialog = page.getByRole('dialog');
  const section = name => page.getByRole('region', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'vapi');
  let turn = 0;
  const call = async (key, stream = false) => page.request.post(origin + '/api/v1/vapi/chat/completions', {
    headers: {Authorization: `Bearer ${key}`},
    data: {model: 'askbase', stream, call: {id: `journey-${turn += 1}`}, messages: [{role: 'system', content: 'ignored'}, {role: 'user', content: 'How long are returns accepted?'}]},
  });
  const heard = async key => {
    const response = await call(key);
    assert.equal(response.status(), 200);
    return (await response.json()).choices[0].message.content;
  };
  const withAddress = async route => {
    const response = await route.fetch();
    const body = await response.json();
    const fill = item => item.kind === 'vapi' ? {...item, endpoint_url: address} : item;
    await route.fulfill({response, json: Array.isArray(body) ? body.map(fill) : fill(body)});
  };

  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'First', note: ''}})).status(), 201);

  // One screen holds the key, the address and the model.
  await page.route(org + '/channels', withAddress);
  await page.goto(origin + '/channels');
  await press(page, 'Add channel');
  await press(dialog, /^Vapi/);
  await dialog.getByLabel('Name', {exact: true}).fill('Phone line');
  await press(dialog, 'Add channel');
  const key = await dialog.getByLabel('Key', {exact: true}).inputValue();
  assert.match(key, /^ab_/);
  assert.equal(await dialog.getByLabel('Custom LLM URL', {exact: true}).inputValue(), address);
  assert.equal(await dialog.getByLabel('Model', {exact: true}).inputValue(), 'askbase');
  for (const name of ['Copy key', 'Copy custom llm url', 'Copy model']) await dialog.getByRole('button', {name, exact: true}).waitFor();
  await checkLayout(page);
  await press(dialog, 'Done');
  const channel = await row();
  await page.waitForURL(`${origin}/channels/${channel.id}*`);
  assert.ok(!(await page.content()).includes(key), 'the key is shown once');

  // Off: callers hear the paused message. On: they hear an answer with nothing that only a reader needs.
  const toggle = page.getByRole('switch', {name: 'Phone line on'});
  await visible(page, /Callers hear your paused message/);
  await toggle.click();
  await visible(page, 'Waiting for the first call');
  await toggle.click();
  await visible(page, /Callers hear your paused message/);
  assert.match(await heard(key), /unavailable right now/);
  // That call reached AskBase, so the page no longer waits for one.
  await toggle.click();
  await visible(page, 'Callers get answers');
  const answer = await heard(key);
  assert.match(answer, /30 days/);
  assert.doesNotMatch(answer, /\[\d+\]|\*/);

  // Unsaved messages survive another section's save and a change of tab.
  await page.getByRole('tab', {name: 'Settings', exact: true}).press('Enter');
  await section('Messages').getByLabel('While paused', {exact: true}).fill('We are closed today.');
  await section('Daily limit').getByRole('textbox').fill('200');
  await press(section('Daily limit'), 'Save changes');
  await visible(section('Daily limit'), 'Saved');
  await page.getByRole('tab', {name: 'Connection', exact: true}).click();
  await page.getByRole('tab', {name: 'Settings', exact: true}).click();
  assert.equal(await section('Messages').getByLabel('While paused', {exact: true}).inputValue(), 'We are closed today.');
  await press(section('Messages'), 'Save changes');
  await visible(section('Messages'), 'Saved');
  assert.equal((await row()).config.daily_limit, 200);
  await checkLayout(page);

  // A second key takes over before the first one is revoked.
  await page.getByRole('tab', {name: 'Connection', exact: true}).click();
  await press(section('API keys'), 'New key');
  await dialog.getByLabel('Name', {exact: true}).fill('Next');
  await press(dialog, 'Create key');
  const next = await dialog.getByLabel('Key', {exact: true}).inputValue();
  await press(dialog, 'Done');
  await press(section('API keys'), 'Actions for key Vapi');
  await page.getByRole('menuitem', {name: 'Revoke key'}).press('Enter');
  // The open drawer hides the page from roles, so wait for the server's answer and not for the row to go.
  const revoked = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().includes('/keys/'));
  await press(dialog, 'Revoke key');
  assert.equal((await revoked).status(), 204);
  assert.equal((await call(key)).status(), 401);
  await dialog.waitFor({state: 'detached'});
  await section('API keys').getByText('Next', {exact: true}).waitFor();
  await section('API keys').getByText('Vapi', {exact: true}).waitFor({state: 'detached'});
  assert.match(await heard(next), /30 days/);

  // Pausing needs no change in Vapi, and neither does turning the channel on again.
  await page.mouse.move(0, 0);
  await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, {timeout: 12000});
  await toggle.click();
  await visible(page, /Callers hear your paused message/);
  assert.equal(await heard(next), 'We are closed today.');
  const streamed = await (await call(next, true)).text();
  assert.match(streamed, /We are closed today\.[\s\S]*data: \[DONE\]/);
  await toggle.click();
  await visible(page, 'Callers get answers');

  // The real list has no address, so the page says what to set.
  await page.unroute(org + '/channels', withAddress);
  await page.reload();
  await visible(page, 'No public address');
  assert.equal(await page.getByLabel('Custom LLM URL', {exact: true}).count(), 0);
  await checkLayout(page);
  assert.deepEqual(failures, []);
};
