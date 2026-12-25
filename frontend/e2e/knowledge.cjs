const assert = require('node:assert/strict');

module.exports = async function knowledge({page, origin, width, journey, password, press, visible, setup, checkLayout}) {
  const api = origin + '/api/v1';
  const library = origin + '/knowledge';
  const site = 'https://example.com/';
  // The list leaves out the scheme and the last slash.
  const siteName = 'example.com';
  const dialog = page.getByRole('dialog');
  const search = page.getByRole('searchbox', {name: 'Search sources'});
  const link = name => page.getByRole('link', {name, exact: true}).press('Enter');
  const settings = page.getByRole('button', {name: 'Knowledge settings'});
  const shortcut = name => page.getByRole('menuitem', {name, exact: true});
  const protectedReads = [];
  const bodies = [];
  page.on('request', request => {
    if (/\/(tools|settings)(\/|$)/.test(new URL(request.url()).pathname)) protectedReads.push(request.method());
    if (request.url().endsWith('/content')) bodies.push(request.url());
  });
  await setup(page, '/knowledge');
  const [tenant] = await (await page.request.get(api + '/orgs')).json();
  const org = api + '/orgs/' + tenant.id;

  if (journey === 'E2-C') {
    const info = page.getByRole('button', {name: 'About Knowledge', exact: true});
    const tip = page.getByRole('tooltip');
    await settings.waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), /Indexed means|Draft chat retrieval|selectable text/i);
    if (width === 360) await info.tap();
    else await info.hover();
    await tip.waitFor();
    const content = await tip.innerText();
    for (const term of ['Indexed', 'Draft chat retrieval', 'Word (.docx)', '2.0 MB', '100 pages']) assert.ok(content.includes(term), term);
    const bounds = await tip.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y >= 0 && bounds.y + bounds.height <= page.viewportSize().height);
    if (width === 360) await page.getByRole('heading', {name: 'Knowledge', exact: true}).tap();
    else {
      // Move through the gap into the help, then leave its hover area.
      await tip.hover();
      await page.mouse.move(width - 20, 20, {steps: 12});
    }
    await tip.waitFor({state: 'hidden'});
    await settings.focus();
    await page.keyboard.press('Shift+Tab');
    assert.ok(await info.evaluate(node => node === document.activeElement));
    await tip.waitFor();
    await page.keyboard.press('Escape');
    await tip.waitFor({state: 'hidden'});
    await checkLayout(page);
  }

  async function signInAt(path, email) {
    assert.equal((await page.request.post(api + '/auth/logout')).status(), 204);
    await page.goto(path);
    await page.waitForURL(origin + '/login');
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[autocomplete=current-password]').fill(password);
    await press(page, 'Sign in');
    await page.waitForURL(path);
  }

  async function chooseWeb(root, name) {
    await root.getByRole('radio', {checked: true}).press('ArrowLeft');
    const selected = root.getByRole('radio', {name, checked: true});
    await selected.waitFor();
    assert.ok(await selected.evaluate(node => node.matches(':focus-visible')));
  }

  async function files() {
    const email = 'member@example.org';
    assert.equal((await page.request.post(org + '/members', {data: {email, password}})).status(), 201);
    await signInAt(library, email);
    await visible(page, 'No sources yet');
    assert.equal(await settings.count(), 0);
    assert.equal(await page.getByRole('link', {name: 'Draft retrieval in Tools'}).count(), 0);
    assert.equal(await page.getByRole('link', {name: 'Indexing settings'}).count(), 0);
    assert.deepEqual(protectedReads, []);
    const paused = Promise.withResolvers();
    const resume = Promise.withResolvers();
    await page.route(org + '/ingest', async route => {
      paused.resolve();
      await resume.promise;
      await route.fallback();
    }, {times: 1});
    await press(page, 'Add source');
    await page.locator('input[type=file]').setInputFiles([
      {name: 'alpha.md', mimeType: 'text/markdown', buffer: Buffer.from('Fixture alpha')},
      {name: 'beta.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(process.env.TEST_DOCX, 'base64')},
    ]);
    await press(dialog, 'Continue');
    await press(dialog, 'Add sources');
    await paused.promise;
    await link('View jobs');
    await page.waitForURL(origin + '/jobs');
    if (width === 360) await press(page, 'Open navigation');
    await link('Knowledge 2 uploading');
    await visible(page, 'Uploads');
    resume.resolve();
    const table = page.getByRole('table', {name: 'Sources'});
    await table.getByText('Ready', {exact: true}).nth(1).waitFor();
    await visible(table, 'beta.docx');
    await checkLayout(page);
  }

  async function addWebsite() {
    await press(page, 'Add source');
    if (journey === 'E2-C') {
      await page.locator('input[type=file]').setInputFiles({
        name: 'mixed.md', mimeType: 'text/markdown', buffer: Buffer.from('Mixed file and URL fixture'),
      });
    }
    await chooseWeb(dialog, 'Web pages');
    await dialog.getByRole('textbox', {name: 'URL 1'}).fill(site);
    await dialog.getByRole('combobox').press('Enter');
    await page.getByRole('option', {name: 'Choose pages from website'}).press('Enter');
    await dialog.getByLabel('Discovery limit').fill('3');
    await press(dialog, 'Find pages');
    await press(dialog, 'Select all');
    await visible(dialog, '3 of 3 selected');
    await press(dialog, 'Review sources');
    const added = page.waitForResponse(r => r.url() === org + '/sources/websites' && r.status() === 202);
    await press(dialog, journey === 'E2-C' ? 'Add sources' : 'Scrape selected pages');
    const {source_ids: [id]} = await (await added).json();
    const path = library + '/sources/' + id;
    if (journey === 'E2-C') {
      await visible(page, 'Some pages failed');
      assert.equal(page.url(), library);
      await visible(page, 'mixed.md');
      await press(page, siteName);
      await page.getByText(/^2 of 3$/).waitFor();
      await visible(page, 'Failed');
      await press(page, 'Retry failed pages');
    }
    await page.waitForURL(path);
    await page.getByText(/^3 of 3$/).waitFor();
    await checkLayout(page);
    assert.equal(bodies.length, 0);
    return path;
  }

  async function retrieval() {
    await visible(page, '2 sources');
    await page.getByRole('table', {name: 'Sources'}).getByText('Ready', {exact: true}).nth(1).waitFor();
    assert.deepEqual(protectedReads, []);
    await settings.press('Enter');
    await shortcut('Indexing settings').press('Enter');
    await page.waitForURL(origin + '/settings#indexing');
    await page.getByLabel('Chunk size', {exact: true}).waitFor();
    await page.goBack();
    await page.waitForURL(library);
    assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
    const get = async suffix => {
      const response = await page.request.get(org + suffix);
      assert.equal(response.status(), 200);
      return response.json();
    };
    const versions = await get('/versions');
    const original = await get('/documents');
    assert.equal(original.length, 4);
    for (const enabled of [false, true]) {
      const docs = await get('/documents');
      const jobs = await get('/jobs');
      await settings.press('Enter');
      await shortcut('Draft retrieval in Tools').press('Enter');
      const toggle = page.getByRole('switch', {name: 'Knowledge retrieval in draft chat'});
      assert.equal(await toggle.getAttribute('aria-checked'), String(!enabled));
      const saved = page.waitForResponse(r => r.url() === org + '/tools/switch' && r.status() === 204);
      await toggle.press('Enter');
      await saved;
      await page.reload();
      assert.equal(await toggle.getAttribute('aria-checked'), String(enabled));
      assert.equal((await get('/tools')).knowledge_enabled, enabled);
      assert.deepEqual(await get('/documents'), docs);
      assert.deepEqual(await get('/jobs'), jobs);
      assert.deepEqual(await get('/versions'), versions);
      await page.goBack();
      await page.waitForURL(library);
      if (!enabled) {
        await press(page, 'Add source');
        await page.locator('input[type=file]').setInputFiles({
          name: 'disabled.md', mimeType: 'text/markdown', buffer: Buffer.from('Added with retrieval off'),
        });
        await press(dialog, 'Continue');
        await press(dialog, 'Add sources');
        await page.getByRole('table', {name: 'Sources'}).getByText('Ready', {exact: true}).nth(2).waitFor();
        assert.equal((await get('/tools')).knowledge_enabled, false);
      }
    }
    await page.reload();
    await visible(page, '3 sources');
    const docs = await get('/documents');
    assert.equal(docs.length, 5);
    for (const doc of original) assert.deepEqual(docs.find(row => row.id === doc.id), doc);
    assert.equal((await get('/jobs')).length, 4);
  }

  async function jobsAndFilters(path) {
    await link('View jobs');
    await link('Website ingestion');
    await page.waitForURL(path);
    await page.goBack();
    await page.getByRole('link', {name: 'File ingestion'}).first().press('Enter');
    await page.waitForURL(library);
    await page.reload();
    await visible(page, '3 sources');
    if (width === 1440) await visible(page, '3 of 3 pages');
    await page.getByRole('radio', {name: 'Documents 2'}).waitFor();
    await search.fill('ALPHA');
    await visible(page, '1 source');
    await visible(page, 'alpha.md');
    await chooseWeb(page, 'Websites 1');
    await visible(page, 'No matching sources');
    await search.fill('example');
    await visible(page, siteName);
    await press(page, siteName);
    await page.waitForURL(path);
    assert.equal(bodies.length, 0);
    assert.deepEqual(protectedReads, []);
  }

  async function isolation() {
    const created = await page.request.post(api + '/orgs', {
      data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
    });
    assert.equal(created.status(), 201);
    const second = api + '/orgs/' + (await created.json()).id;
    const data = {email: 'outsider@example.org', password};
    assert.equal((await page.request.post(second + '/members', {data})).status(), 201);
    await page.reload();
    async function change(from, to) {
      if (width === 360) await press(page, 'Open navigation');
      await press(page, 'Organization: Workspace ' + from);
      await page.getByRole('menuitem', {name: 'Workspace ' + to}).press('Enter');
      await page.waitForURL(library);
    }
    await search.fill('example');
    await chooseWeb(page, 'Websites 1');
    await change('A', 'B');
    await visible(page, 'No sources yet');
    await change('B', 'A');
    assert.equal(await search.inputValue(), '');
    await page.getByRole('radio', {name: 'All 1', checked: true}).waitFor();
    await press(page, siteName);
    await press(page, 'Support Home');
    await visible(dialog, 'Line 39');
    // The modal traps focus. Dismiss it before using the switcher on the detail page.
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await change('A', 'B');
    await visible(page, 'No sources yet');
    assert.doesNotMatch(await page.locator('body').innerText(), /Support Home|Line 39|example.com/);
    const other = await page.context().browser().newContext();
    try {
      assert.equal((await other.request.post(api + '/auth/login', {data})).status(), 200);
      const content = bodies[0];
      const detail = content.split('/pages/')[0];
      for (const base of [org, second]) {
        for (const [method, url] of [['GET', detail], ['GET', content], ['POST', detail + '/retry'],
          ['DELETE', content.replace('/content', '')], ['DELETE', detail]]) {
          const response = await other.request.fetch(url.replace(org, base), {method});
          assert.equal(response.status(), 404);
          assert.doesNotMatch(await response.text(), /Support Home|Line 39|example.com/);
        }
      }
      assert.deepEqual(await (await other.request.get(second + '/jobs')).json(), []);
    } finally {
      await other.close();
    }
    await change('B', 'A');
    await press(page, siteName);
    await press(page, 'Support Home');
    await visible(dialog, 'Line 39');
    assert.equal(bodies.length, 2);
  }

  async function preview(path) {
    const email = 'admin@example.org';
    const member = await page.request.post(org + '/members', {data: {email, password}});
    assert.equal(member.status(), 201);
    const promotion = await page.request.patch(org + '/members/' + (await member.json()).user_id, {data: {role: 'admin'}});
    assert.equal(promotion.status(), 204);
    await signInAt(path, email);
    await page.reload();
    await visible(page, 'Support Home');
    assert.equal(bodies.length, 0);
    await page.locator('a[href="/knowledge"]').last().press('Enter');
    await settings.press('Enter');
    await shortcut('Draft retrieval in Tools').waitFor();
    await shortcut('Indexing settings').waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(protectedReads, []);
    await press(page, siteName);
    await page.waitForURL(path);
    await press(page, 'Support Home');
    await visible(dialog, 'Line 39');
    const reader = dialog.getByRole('article');
    const scroll = await reader.evaluateHandle(node => node.closest('.overflow-y-auto'));
    assert.equal(await scroll.evaluate(node => { node.scrollTop = 60; return node.scrollTop; }), 60);
    if (width === 1440) {
      for (const name of ['Full page', 'Return to drawer']) {
        await press(dialog, name);
        assert.ok(await reader.evaluate((article, container) => container.contains(article) && container.scrollTop === 60, scroll));
      }
    } else {
      assert.equal(await dialog.getByRole('button', {name: 'Full page'}).count(), 0);
    }
    assert.equal(bodies.length, 1);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    const delayed = Promise.withResolvers();
    const version = Promise.withResolvers();
    const settled = Promise.withResolvers();
    await page.route('**/pages/*/content', async route => {
      const response = await route.fetch();
      delayed.resolve();
      await version.promise;
      await route.fulfill({response});
      settled.resolve();
    }, {times: 1});
    await press(page, 'Support Home');
    await delayed.promise;
    await page.getByLabel('Loading saved content').waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await press(page, 'Billing');
    await visible(reader, 'Billing');
    version.resolve();
    await settled.promise;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    assert.doesNotMatch(await reader.innerText(), /Line 39/);
    assert.match(await reader.innerText(), /Billing/);
    assert.equal(bodies.length, 3);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await page.goBack();
    await page.waitForURL(library);
    await visible(page, siteName);
  }

  if (journey === 'E2-A') await files();
  const path = await addWebsite();
  await page.locator('a[href="/knowledge"]').filter({hasText: 'Knowledge'}).last().press('Enter');
  await page.waitForURL(library);
  switch (journey) {
    case 'E2-A': return jobsAndFilters(path);
    case 'E2-B': return preview(path);
    case 'E2-C': return retrieval();
    case 'E2-D': return isolation();
    default: throw new Error('Unknown Knowledge journey');
  }
};
