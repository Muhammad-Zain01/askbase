const assert = require('node:assert/strict');
const checkDrawer = require('./drawer.cjs');
const checkModal = require('./modal.cjs');

module.exports = async function tools({page, origin, org, journey, press, visible, checkLayout, failures}) {
  const dialog = page.getByRole('dialog');
  const endpoint = org + '/tools';
  const catalog = async () => {
    const response = await page.request.get(endpoint);
    assert.equal(response.status(), 200);
    assert.doesNotMatch(await response.text(), /fixture-web/);
    return response.json();
  };
  const control = name => page.getByRole('switch', {name: name + ' in draft chat'});
  const choice = async (label, option) => {
    await page.getByRole('combobox', {name: label, exact: true}).press('Enter');
    await page.getByRole('option', {name: option}).press('Enter');
  };

  async function fillsPanel(title) {
    const heading = page.getByRole('heading', {name: title, exact: true}).first();
    await heading.waitFor();
    // Settings keeps its other tabs mounted, so measure a card people can see.
    const card = page.locator('main section.rounded-xl').filter({visible: true}).first();
    await card.waitFor();
    assert.ok(await card.evaluate(el => {
      const panel = el.closest('.overflow-y-auto');
      const left = el.getBoundingClientRect().left - panel.getBoundingClientRect().left;
      const gutter = innerWidth < 768 ? 14 : 20;
      return Math.abs(left - gutter) < 2 && Math.abs(panel.clientWidth - left - el.offsetWidth - gutter) < 2;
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
    await dialog.getByRole('button', {name: /^Firecrawl/}).press('Enter');
    await dialog.getByPlaceholder('Enter API key').fill('fixture-web');
    await dialog.getByRole('switch', {name: 'Allowed websites'}).press('Enter');
    await dialog.getByLabel('Website 1', {exact: true}).fill('https://example.org');
    await press(dialog, 'Save connection');
    await press(dialog, 'Test connection');
    await dialog.getByRole('link', {name: /Choose its tools/}).press('Enter');
    await page.waitForURL(origin + '/tools/apps/firecrawl');
    const reader = control('Firecrawl Page reading');
    assert.equal(await reader.getAttribute('aria-checked'), 'false');
    const added = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'PATCH');
    await reader.press('Enter');
    assert.equal((await added).status(), 204);
    const active = await catalog();
    assert.equal(active.scraper, 'firecrawl');
    assert.equal(active.search_web, null);
    await press(page, 'Manage connection');
    await choice('Test capability', 'General search');
    await dialog.getByLabel('Test query').fill('synthetic query');
    const failure = page.waitForResponse(r => r.url().endsWith('/firecrawl/test'));
    await press(dialog, 'Test connection');
    assert.equal((await failure).status(), 422);
    await visible(page, 'No usable results. Try a different input or check allowed websites.');
    assert.deepEqual(failures.splice(0), ['console HTTP 422']);
    assert.equal((await catalog()).scraper, 'firecrawl');
    await page.goto(origin + '/tools');
    await page.getByRole('listitem').filter({hasText: 'Firecrawl'}).getByText('1 on', {exact: true}).waitFor();
    await page.getByRole('link', {name: 'Firecrawl', exact: true}).press('Enter');
    // The card that was just left has a menu with the same name.
    await page.getByRole('heading', {name: 'Firecrawl', level: 1}).waitFor();
    await row('Firecrawl');
    await page.getByRole('menuitem', {name: 'Turn off all its tools'}).press('Enter');
    const removed = page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'PATCH');
    await checkModal(page);
    await press(dialog, 'Turn off');
    assert.equal((await removed).status(), 204);
    await dialog.waitFor({state: 'hidden'});
    await page.goto(origin + '/tools');
    await page.getByRole('listitem').filter({hasText: 'Firecrawl'}).getByText('Off', {exact: true}).waitFor();
    const after = await catalog();
    const saved = after.integrations.find(item => item.id === 'firecrawl');
    assert.equal(after.scraper, null);
    assert.equal(after.search_web, null);
    assert.ok(saved.verified && saved.connected && saved.restrict_websites);
    assert.deepEqual(saved.origins, ['https://example.org']);
  }

  async function customApi() {
    await press(page, 'Add tool');
    await checkDrawer(page);
    await press(dialog, /^Custom API/);
    await dialog.getByLabel('Connection name').fill('discard-on-back');
    await press(dialog, 'Back');
    const choice = dialog.getByRole('button', {name: /^Custom API/});
    await choice.and(page.locator(':focus')).waitFor();
    await choice.press('Enter');
    assert.equal(await dialog.getByLabel('Connection name').inputValue(), '');
    await page.keyboard.press('Escape');
    await page.getByRole('button', {name: 'Add tool', exact: true}).and(page.locator(':focus')).waitFor();
    await press(page, 'Add tool');
    await press(dialog, /^Custom API/);
    await dialog.getByLabel('Connection name').fill('Orders');
    await press(dialog, 'Continue');
    await dialog.getByLabel('Endpoint URL').fill('https://orders.example.org/');
    await press(dialog, 'Continue');
    await press(dialog, 'Continue');
    await dialog.getByLabel('Allowed response fields').fill('state');
    await dialog.getByLabel('Allowed response fields').press('Enter');
    await dialog.getByRole('checkbox').press('Space');
    await press(dialog, 'Test and save');
    await page.waitForURL(/\/tools\/custom-api\/[a-f0-9]+$/);
    await page.goto(origin + '/tools');
    const operation = control('Orders lookup');
    assert.equal(await operation.getAttribute('aria-checked'), 'false');
    await operation.press('Enter');
    await page.getByRole('switch', {name: 'Orders lookup in draft chat', checked: true}).waitFor();
    const [saved] = (await catalog()).connectors;
    await page.getByRole('link', {name: 'Orders', exact: true}).press('Enter');
    await page.waitForURL(origin + '/tools/custom-api/' + saved.id);
    await page.goto(origin + '/tools/custom-api/not-a-connection');
    await visible(page, 'Tool not found');
    await page.goto(origin + '/tools');
  }

  await page.goto(origin + '/tools');
  // A pointer must reach the switch, not the link that covers its card. A key press would not notice.
  await control('Knowledge retrieval').click({trial: true});
  if (journey === 'E3-B') await toggleRecovery();
  else {
    await press(page, 'Activity settings');
    await checkDrawer(page);
    await press(dialog, 'Save changes');
    await dialog.waitFor({state: 'hidden'});
    await page.goto(origin + '/evaluations/settings');
    await fillsPanel('Configuration');
    await page.goto(origin + '/settings#integrations');
    await fillsPanel('Settings');
    await page.getByRole('button', {name: 'Connect Firecrawl'}).waitFor();
    assert.equal(await page.getByRole('button', {name: /custom API/i}).count(), 0);
    await press(page, 'Connect Firecrawl');
    await checkDrawer(page);
    await dialog.getByPlaceholder('Enter API key').waitFor();
    assert.equal(await dialog.getByRole('link', {name: 'Firecrawl dashboard'}).getAttribute('href'), 'https://www.firecrawl.dev/app/api-keys');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await page.goto(origin + '/tools');
    {
      await press(page, 'Add tool');
      await press(dialog, /^Custom API/);
      await checkDrawer(page);
      await dialog.getByLabel('Connection name').fill('Unsaved');
      {
        await press(dialog, 'Continue');
        await dialog.getByLabel('Endpoint URL').fill('https://orders.example.org/');
        await press(dialog, 'Continue');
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
        // An unnamed parameter keeps the wizard on its step.
        await press(dialog, 'Continue');
        await name.waitFor();
        await remove.press('Enter');
        assert.equal(await test.count(), 0);
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({state: 'hidden'});
    }
    await page.goto(origin + '/tools');
    await web();
    await customApi();
  }
  await checkLayout(page);
};
