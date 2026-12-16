const assert = require('node:assert/strict');

module.exports = async function tools({page, origin, org, journey, press, visible, checkLayout, failures}) {
  const dialog = page.getByRole('dialog');
  const endpoint = org + '/tools';
  const catalog = async () => {
    const response = await page.request.get(endpoint);
    assert.equal(response.status(), 200);
    assert.doesNotMatch(await response.text(), /fixture-web|fixture-mcp|jsonrpc/);
    return response.json();
  };
  const control = name => page.getByRole('switch', {name: name + ' in draft chat'});
  const choice = async (label, option) => {
    await dialog.getByRole('combobox', {name: label}).press('Enter');
    await page.getByRole('option', {name: option}).press('Enter');
  };

  async function toggleRecovery() {
    const date = control('Date difference');
    assert.equal(await date.getAttribute('aria-checked'), 'false');
    let attempts = 0;
    const paused = Promise.withResolvers();
    const resume = Promise.withResolvers();
    await page.route(endpoint + '/switch', route => {
      attempts++;
      return route.fulfill({status: 200, contentType: 'text/html', body: '<html>private-marker</html>'});
    }, {times: 1});
    await page.route(endpoint, async route => {
      paused.resolve();
      await resume.promise;
      await route.fallback();
    }, {times: 1});
    await date.press('Enter');
    await paused.promise;
    assert.equal(await date.isDisabled(), true);
    await page.keyboard.press('Enter');
    resume.resolve();
    await page.getByRole('alert').first().waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /private-marker/);
    assert.equal(attempts, 1);
    assert.equal((await catalog()).python_tools.find(tool => tool.name === 'dates.difference').enabled, false);
    await date.click({trial: true});
    await date.press('Enter');
    await page.getByRole('switch', {name: 'Date difference in draft chat', checked: true}).waitFor();
    await page.reload();
    assert.equal(await date.getAttribute('aria-checked'), 'true');
  }

  async function web() {
    await press(page, 'Add tool');
    await dialog.getByRole('button', {name: /Web search/}).press('Enter');
    await choice('Integration', /Firecrawl/);
    await dialog.getByPlaceholder('Enter API key').fill('fixture-web');
    await dialog.getByRole('switch', {name: 'Allowed websites'}).press('Enter');
    await dialog.getByLabel('Website 1', {exact: true}).fill('https://example.org');
    await press(dialog, 'Save connection');
    await visible(dialog, 'Needs test');
    await press(dialog, 'Test connection');
    await press(dialog, 'Continue to capabilities');
    await press(dialog, 'Add web search');
    await control('Web search').waitFor();
    assert.equal((await catalog()).scraper, 'firecrawl');
    await press(page, 'Configure web search');
    await press(dialog, 'Edit connection');
    await choice('Test capability', 'General search');
    await dialog.getByLabel('Test query').fill('synthetic query');
    const failure = page.waitForResponse(r => r.url().endsWith('/firecrawl/test'));
    await press(dialog, 'Test connection');
    assert.equal((await failure).status(), 422);
    await visible(dialog, 'No usable results. Try a different input or check allowed websites.');
    assert.deepEqual(failures.splice(0), ['console HTTP 422']);
    assert.equal((await catalog()).scraper, 'firecrawl');
    await press(dialog, 'Cancel');
    await press(page, 'Remove web search');
    const removed = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'PATCH');
    await press(dialog, 'Remove tool');
    assert.equal((await removed).status(), 204);
    await dialog.waitFor({state: 'hidden'});
    await control('Web search').waitFor({state: 'hidden'});
    const after = await catalog();
    const saved = after.integrations.find(item => item.id === 'firecrawl');
    assert.equal(after.scraper, null);
    assert.equal(after.search_web, null);
    assert.ok(saved.verified && saved.connected && saved.restrict_websites);
    assert.deepEqual(saved.origins, ['https://example.org']);
  }

  async function mcp() {
    await press(page, 'Add tool');
    await dialog.getByRole('button', {name: /MCP server/}).press('Enter');
    await dialog.getByLabel('Connection name').fill('Orders');
    await dialog.getByLabel('Endpoint URL').fill('https://orders.example.org/mcp');
    await dialog.getByLabel('Bearer token').fill('fixture-mcp');
    await dialog.getByRole('checkbox').press('Space');
    await press(dialog, 'Discover and save');
    await visible(dialog, 'Original lookup');
    await press(dialog, 'Done');
    const operation = control('Orders lookup');
    assert.equal(await operation.getAttribute('aria-checked'), 'false');
    await operation.press('Enter');
    await page.getByRole('switch', {name: 'Orders lookup in draft chat', checked: true}).waitFor();
    const [before] = (await catalog()).connectors;
    await press(page, 'Manage Orders lookup');
    await press(dialog, 'Refresh tools');
    await visible(dialog, 'Definition changed');
    await press(dialog, 'Done');
    await page.reload();
    await visible(page, 'Definition changed');
    assert.equal(await operation.isDisabled(), true);
    assert.equal(await operation.getAttribute('aria-checked'), 'false');
    const url = endpoint + '/connectors/' + before.id;
    const stale = await page.request.patch(url, {data: {name: 'lookup', enabled: true, reviewed: true, revision: before.revision}});
    assert.equal(stale.status(), 409);
    assert.equal((await catalog()).connectors[0].tools[0].enabled, false);
    await press(page, 'Review Orders lookup');
    await visible(dialog, 'Changed lookup');
    assert.doesNotMatch(await dialog.innerText(), /fixture-mcp|fixture-web|jsonrpc|serverInfo/);
    await press(dialog, 'Approve and enable lookup');
    await dialog.getByText('On', {exact: true}).waitFor();
    await press(dialog, 'Done');
    await page.reload();
    assert.equal(await operation.getAttribute('aria-checked'), 'true');
    assert.equal(await page.getByText('Definition changed').count(), 0);
  }

  await page.goto(origin + '/tools');
  await control('Knowledge retrieval').waitFor();
  if (journey === 'E3-B') await toggleRecovery();
  else {
    await web();
    await mcp();
  }
  await checkLayout(page);
};
