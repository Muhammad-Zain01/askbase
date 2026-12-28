const assert = require('node:assert/strict');

/** API keys and MCP in Settings: create a key for an app and one for an agent, use and revoke them. */
module.exports = async function ({page, org, origin, press, visible, checkLayout, upload}) {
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
  await agentKey({page, org, origin, press, visible, checkLayout, dialog});
};

async function agentKey({page, org, origin, press, visible, checkLayout, dialog}) {
  const table = page.getByRole('table', {name: 'MCP keys'});
  await page.getByRole('tab', {name: 'MCP'}).click();
  await visible(page, 'No MCP keys');
  // The address and the steps are there before a key is.
  await press(page, 'How to connect');
  assert.equal(await dialog.getByLabel('Address', {exact: true}).inputValue(), origin + '/mcp');
  assert.ok((await dialog.getByLabel('Run this command', {exact: true}).inputValue()).includes('Bearer YOUR_KEY'));
  await checkLayout(page);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await checkLayout(page);
  await press(page, 'New key');
  const box = name => dialog.getByRole('checkbox', {name});
  for (const name of [/^Activity/, /^Knowledge/, /^Assistant/, /^Evaluations/]) assert.equal(await box(name).getAttribute('aria-checked'), 'true');
  for (const name of [/^Spend/, /^Conversations/]) assert.equal(await box(name).getAttribute('aria-checked'), 'false');
  await dialog.getByLabel('Name', {exact: true}).fill('Claude Code');
  const ticked = name => dialog.getByRole('group', {name}).getByRole('checkbox', {checked: true}).count();
  await dialog.getByRole('group', {name: 'Can change'}).getByRole('button', {name: 'Select all'}).click();
  assert.deepEqual([await ticked('Can read'), await ticked('Can change')], [4, 6], 'one group at a time');
  await dialog.getByRole('group', {name: 'Can read'}).getByRole('button', {name: 'Select all'}).click();
  assert.equal(await ticked('Can read'), 6);
  await checkLayout(page);
  for (const name of ['Can read', 'Can change']) await dialog.getByRole('group', {name}).getByRole('button', {name: 'Clear all'}).click();
  assert.equal(await ticked('Permissions'), 0);
  assert.equal(await dialog.getByRole('button', {name: 'Create key'}).isDisabled(), true, 'a key needs a permission');
  await dialog.getByRole('combobox', {name: 'Start from'}).click();
  await page.getByRole('option', {name: 'Read only'}).click();
  await box(/^Evaluations/).press('Space');
  await checkLayout(page);
  await press(dialog, 'Create key');
  await visible(dialog, 'Copy your key now');
  const key = await dialog.getByLabel('Key', {exact: true}).inputValue();
  assert.match(key, /^abw_/);
  assert.equal(await dialog.getByLabel('Address', {exact: true}).inputValue(), origin + '/mcp');
  const command = dialog.getByLabel('Run this command', {exact: true});
  assert.ok((await command.inputValue()).includes(`Bearer ${key}`));
  await checkLayout(page);
  for (const [agent, label] of [['Codex', 'Run this command'], ['Cursor', 'Add to ~/.cursor/mcp.json']]) {
    await dialog.getByRole('radio', {name: agent}).click();
    const text = await dialog.getByLabel(label, {exact: true}).inputValue();
    assert.ok(text.includes(origin + '/mcp') && text.includes('ASKBASE_KEY') && !text.includes(key));
  }
  await press(dialog, 'Done');
  await visible(table, '3 of 12 permissions');
  // A click anywhere on the row opens the key: first how to connect, then what it may do.
  await table.getByText('3 of 12 permissions').click({force: true});
  await visible(dialog, 'Claude Code');
  assert.ok((await dialog.getByLabel('Run this command', {exact: true}).inputValue()).includes('Bearer YOUR_KEY'));
  await checkLayout(page);
  await dialog.getByRole('radio', {name: 'Details'}).click();
  await visible(dialog, 'Activity, Knowledge, Assistant');
  await checkLayout(page);
  await dialog.getByRole('radio', {name: 'Changes'}).click();
  await visible(dialog, 'No changes');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await page.getByRole('tab', {name: 'API keys'}).click();
  await visible(page, 'No API keys');
  await page.getByRole('tab', {name: 'MCP'}).click();
  await table.waitFor();
  await checkLayout(page);
  assert.ok(!(await page.content()).includes(key), 'the key is shown once');
  const stranger = await page.context().browser().newContext();
  for (const url of [org + '/keys', org + '/dashboard?days=7', origin + '/v1/models']) {
    assert.equal((await stranger.request.get(url, {headers: {Authorization: `Bearer ${key}`}})).status(), 401);
  }
  const connect = () => stranger.request.post(origin + '/mcp', {
    headers: {Authorization: `Bearer ${key}`, Accept: 'application/json, text/event-stream'}, data: {jsonrpc: '2.0', id: 1, method: 'tools/list'},
  });
  const listed = await (await connect()).json();
  assert.deepEqual(listed.result.tools.map(tool => tool.name).sort(),
    ['get_assistant', 'get_dashboard', 'list_jobs', 'list_sources', 'search_knowledge']);
  await press(page, 'Actions for key Claude Code');
  await page.getByRole('menuitem', {name: 'Revoke key'}).press('Enter');
  await press(dialog, 'Revoke key');
  await visible(page, 'No MCP keys');
  assert.equal((await connect()).status(), 401);
  await stranger.close();
}

/** An agent that may publish: what it changes is live at once and listed under its key. */
module.exports.publisher = async function ({page, org, origin, press, visible, checkLayout, upload}) {
  const dialog = page.getByRole('dialog');
  await page.goto(origin + '/knowledge');
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'First', note: ''}})).status(), 201);
  const channels = await (await page.request.get(org + '/channels')).json();
  const web = channels.find(channel => channel.kind === 'web');
  assert.equal((await page.request.patch(`${org}/channels/${web.id}`, {data: {enabled: true}})).status(), 200);

  await page.goto(origin + '/settings#mcp');
  await press(page, 'New key');
  await dialog.getByLabel('Name', {exact: true}).fill('Release agent');
  const box = name => dialog.getByRole('checkbox', {name});
  const startFrom = async name => {
    await dialog.getByRole('combobox', {name: 'Start from'}).click();
    await page.getByRole('option', {name}).click();
  };
  await startFrom('Publisher');
  assert.equal(await box(/^Publish/).getAttribute('aria-checked'), 'true');
  assert.equal(await box(/^Remove knowledge/).getAttribute('aria-checked'), 'false');
  await box(/^Conversations/).press('Space');
  assert.equal((await dialog.getByRole('combobox', {name: 'Start from'}).innerText()).trim(), 'Custom');
  const [list, panel] = [await dialog.getByRole('group', {name: 'Permissions'}).boundingBox(), await dialog.boundingBox()];
  assert.ok(list.x + list.width <= panel.x + panel.width, 'the list fits in the drawer');
  await checkLayout(page);
  await startFrom('Publisher');
  await dialog.getByRole('combobox', {name: 'Expires'}).click();
  await page.getByRole('option', {name: 'Never'}).click();
  await visible(dialog, 'It works until you revoke it.');
  await checkLayout(page);
  await press(dialog, 'Create key');
  await visible(dialog, 'Copy your key now');
  const key = await dialog.getByLabel('Key', {exact: true}).inputValue();
  const address = await dialog.getByLabel('Address', {exact: true}).inputValue();
  await press(dialog, 'Done');

  const agent = await page.context().browser().newContext();
  const call = async (name, args) => {
    const response = await agent.request.post(address, {
      headers: {Authorization: `Bearer ${key}`, Accept: 'application/json, text/event-stream'},
      data: {jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}},
    });
    assert.equal(response.status(), 200, await response.text());
    const {result} = await response.json();
    return {failed: result.isError === true, text: result.content[0].text};
  };
  const refused = await call('publish_draft', {name: 'Shorter answers', channel_ids: []});
  assert.ok(refused.failed && refused.text.includes(web.id), refused.text);
  assert.ok(!(await call('update_instructions', {instructions: 'Answer in one sentence.'})).failed);
  const published = await call('publish_draft', {name: 'Shorter answers', channel_ids: [web.id]});
  assert.ok(!published.failed, published.text);
  assert.deepEqual(JSON.parse(published.text).serving.map(item => [item.id, item.version]), [[web.id, 2]]);
  await page.goto(origin + '/versions/2');
  await visible(page, 'Shorter answers');

  await page.goto(origin + '/settings#mcp');
  await press(page, 'Release agent');
  await dialog.getByRole('radio', {name: 'Changes'}).click();
  const changes = dialog.getByRole('list', {name: 'Changes'}).getByRole('listitem');
  await changes.first().waitFor();
  const lines = await changes.allInnerTexts();
  assert.equal(lines.length, 3);
  for (const [index, parts] of [['Published a version', 'v2: Shorter answers', 'Done'], ['Changed the instructions', 'Draft', 'Done'],
    ['Published a version', 'Shorter answers', 'Failed']].entries()) for (const part of parts) assert.ok(lines[index].includes(part), lines[index]);
  assert.ok(!lines.join().includes('one sentence'), 'the record holds no text');
  await checkLayout(page);
  await page.keyboard.press('Escape');
  await press(page, 'Actions for key Release agent');
  await page.getByRole('menuitem', {name: 'Revoke key'}).press('Enter');
  await press(dialog, 'Revoke key');
  await page.getByRole('radio', {name: 'Revoked'}).click();
  await press(page, 'Release agent');
  assert.equal(await dialog.getByRole('radio', {name: 'Connect'}).count(), 0, 'a revoked key connects nothing');
  await dialog.getByRole('radio', {name: 'Changes'}).click();
  await changes.first().waitFor();
  assert.equal(await changes.count(), 3, 'a revoked key keeps its record');
  await checkLayout(page);
  await agent.close();
};
