const assert = require('node:assert/strict');
const checkDrawer = require('./drawer.cjs');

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
    await page.getByRole('combobox', {name: label, exact: true}).press('Enter');
    await page.getByRole('option', {name: option}).press('Enter');
  };

  async function centered(title) {
    const heading = page.getByRole('heading', {name: title, exact: true}).first();
    await heading.waitFor();
    assert.ok(await heading.evaluate(el => {
      const main = el.closest('main').getBoundingClientRect();
      const frame = el.closest('.max-w-3xl').getBoundingClientRect();
      return Math.abs((frame.left - main.left) - (main.right - frame.right)) < 3;
    }));
  }

  async function toggleRecovery() {
    const date = control('Day count');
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
    assert.equal((await catalog()).python_tools.find(tool => tool.name === 'test.days').enabled, false);
    await date.click({trial: true});
    await date.press('Enter');
    await page.getByRole('switch', {name: 'Day count in draft chat', checked: true}).waitFor();
    await page.reload();
    assert.equal(await date.getAttribute('aria-checked'), 'true');
  }

  const row = async name => {
    await page.getByRole('button', {name: 'Actions for ' + name}).press('Enter');
  };

  async function web() {
    await press(page, 'Add tool');
    await checkDrawer(page);
    await dialog.getByRole('button', {name: /Web search/}).press('Enter');
    await page.waitForURL(origin + '/tools/web-search');
    await choice('Integration', /Firecrawl/);
    await page.getByPlaceholder('Enter API key').fill('fixture-web');
    await page.getByRole('switch', {name: 'Allowed websites'}).press('Enter');
    await page.getByLabel('Website 1', {exact: true}).fill('https://example.org');
    await press(page, 'Save connection');
    await visible(page, 'Needs test');
    await press(page, 'Test connection');
    await press(page, 'Continue to capabilities');
    const added = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'PATCH');
    await press(page, 'Add web search');
    assert.equal((await added).status(), 204);
    assert.equal((await catalog()).scraper, 'firecrawl');
    await press(page, 'Edit connection');
    await choice('Test capability', 'General search');
    await page.getByLabel('Test query').fill('synthetic query');
    const failure = page.waitForResponse(r => r.url().endsWith('/firecrawl/test'));
    await press(page, 'Test connection');
    assert.equal((await failure).status(), 422);
    await visible(page, 'No usable results. Try a different input or check allowed websites.');
    assert.deepEqual(failures.splice(0), ['console HTTP 422']);
    assert.equal((await catalog()).scraper, 'firecrawl');
    await page.goto(origin + '/tools');
    await control('Web search').waitFor();
    await row('Web search');
    await page.getByRole('menuitem', {name: 'Remove'}).press('Enter');
    const removed = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'PATCH');
    await checkDrawer(page);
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
    await checkDrawer(page);
    await dialog.getByRole('button', {name: /MCP server/}).press('Enter');
    await checkDrawer(page);
    await dialog.getByLabel('Bearer token').fill('discard-on-back');
    await press(dialog, 'Back');
    const mcp = dialog.getByRole('button', {name: /^MCP server/});
    await mcp.and(page.locator(':focus')).waitFor();
    await mcp.press('Enter');
    assert.equal(await dialog.getByLabel('Bearer token').inputValue(), '');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Add tool', exact: true}).and(page.locator(':focus')).waitFor();
    await press(page, 'Add tool');
    await press(dialog, /^MCP server/);
    await dialog.getByLabel('Connection name').fill('Orders');
    await dialog.getByLabel('Endpoint URL').fill('https://orders.example.org/mcp');
    await dialog.getByLabel('Bearer token').fill('fixture-mcp');
    await dialog.getByRole('checkbox').press('Space');
    await press(dialog, 'Discover and save');
    await page.waitForURL(/\/tools\/mcp\/[a-f0-9]+$/);
    await visible(page, 'Original lookup');
    await page.goto(origin + '/tools');
    const operation = control('Orders lookup');
    assert.equal(await operation.getAttribute('aria-checked'), 'false');
    await operation.press('Enter');
    await page.getByRole('switch', {name: 'Orders lookup in draft chat', checked: true}).waitFor();
    const [before] = (await catalog()).connectors;
    await row('Orders lookup');
    await page.getByRole('menuitem', {name: 'Configure'}).press('Enter');
    await page.waitForURL(origin + '/tools/mcp/' + before.id);
    await press(page, 'Refresh tools');
    await visible(page, 'Definition changed');
    await page.goto(origin + '/tools');
    await visible(page, 'Definition changed');
    assert.equal(await operation.isDisabled(), true);
    assert.equal(await operation.getAttribute('aria-checked'), 'false');
    const url = endpoint + '/connectors/' + before.id;
    const stale = await page.request.patch(url, {data: {name: 'lookup', enabled: true, reviewed: true, revision: before.revision}});
    assert.equal(stale.status(), 409);
    assert.equal((await catalog()).connectors[0].tools[0].enabled, false);
    await row('Orders lookup');
    await page.getByRole('menuitem', {name: 'Configure'}).press('Enter');
    await visible(page, 'Changed lookup');
    assert.doesNotMatch(await page.locator('main').innerText(), /fixture-mcp|fixture-web|jsonrpc|serverInfo/);
    await press(page, 'Approve and enable lookup');
    await page.getByText('On', {exact: true}).waitFor();
    await page.goto(origin + '/tools');
    assert.equal(await operation.getAttribute('aria-checked'), 'true');
    assert.equal(await page.getByText('Definition changed').count(), 0);
    await page.goto(origin + '/tools/mcp/not-a-connection');
    await visible(page, 'Tool not found');
    await page.goto(origin + '/tools');
  }

  await page.goto(origin + '/tools');
  await control('Knowledge retrieval').waitFor();
  if (journey === 'E3-B') await toggleRecovery();
  else {
    await press(page, 'Activity settings');
    await checkDrawer(page);
    await press(dialog, 'Save changes');
    await dialog.waitFor({state: 'hidden'});
    await page.goto(origin + '/evaluations/settings');
    await centered('Evaluation defaults');
    await page.goto(origin + '/settings#integrations');
    await centered('Settings');
    for (const label of ['Connect MCP server', 'Connect custom API']) {
      await press(page, label);
      await checkDrawer(page);
      await dialog.getByLabel('Connection name').fill('Unsaved');
      if (label === 'Connect custom API') {
        const section = dialog.locator('summary', {hasText: 'Parameters'});
        await section.press('Enter');
        await press(dialog, 'Add parameter');
        const type = dialog.getByRole('combobox', {name: 'Type'});
        const remove = dialog.getByRole('button', {name: 'Remove parameter 1'});
        const name = dialog.getByLabel('Name', {exact: true});
        const test = dialog.getByLabel('Test value');
        const boxes = await Promise.all([name, type, test, remove].map(control => control.boundingBox()));
        const [a, b, c, d] = boxes.map(box => box.y + box.height / 2);
        assert.ok(Math.abs(a - d) <= 1 && Math.abs(b - c) <= 1, JSON.stringify(boxes));
        if (page.viewportSize().width > 500) assert.ok(Math.abs(a - b) <= 1, JSON.stringify(boxes));
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
        await dialog.getByLabel('Endpoint URL').fill('https://orders.example.org/');
        await section.press('Space');
        await press(dialog, 'Test and save');
        await name.waitFor();
        await remove.press('Enter');
        assert.equal(await test.count(), 0);
      }
      await press(dialog, 'Cancel');
      await dialog.waitFor({state: 'hidden'});
    }
    await page.getByRole('link', {name: 'Connect Firecrawl'}).click();
    await page.getByPlaceholder('Enter API key').waitFor();
    await centered('Web search');
    assert.equal(await page.getByRole('link', {name: 'Firecrawl dashboard'}).getAttribute('href'), 'https://www.firecrawl.dev/app/api-keys');
    await page.goto(origin + '/tools');
    await web();
    await mcp();
  }
  await checkLayout(page);
};
