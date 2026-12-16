const assert = require('node:assert/strict');

module.exports = async function assistant({
  page, origin, width, journey, password, press, visible, setup, checkLayout, accessFixture, upload, send, failures, requests, observe, model,
}) {
  const api = origin + '/api/v1';
  await setup(page, '/knowledge');
  const [tenant] = await (await page.request.get(api + '/orgs')).json();
  const org = api + '/orgs/' + tenant.id;
  const reads = [];
  page.on('request', request => {
    if (request.url().startsWith(api + '/orgs/') && request.url().endsWith('/tools') && request.method() === 'GET') reads.push(request.url());
  });

  async function login(name, destination) {
    assert.equal((await page.request.post(api + '/auth/logout')).status(), 204);
    await page.goto(origin + destination);
    await page.waitForURL(origin + '/login');
    await page.locator('input[type=email]').fill(name + '@example.org');
    await page.locator('input[autocomplete=current-password]').fill(password);
    await press(page, 'Sign in');
    await page.waitForURL(origin + destination);
  }

  async function permissions() {
    const outsider = await accessFixture(page, org);
    const before = await (await page.request.get(org + '/tools')).json();
    try {
      await login('member', '/assistant#answers');
      await visible(page, 'This page is for admins');
      for (const path of ['/assistant', '/tools']) {
        assert.equal(await page.locator('a[href="' + path + '"]').count(), 0);
      }
      await page.goto(origin + '/tools');
      await visible(page, 'This page is for admins');
      const anonymous = await page.context().browser().newContext();
      try {
        for (const [client, status] of [[page, 403], [outsider, 404], [anonymous, 401]]) {
          for (const path of ['/tools', '/assistant']) assert.equal((await client.request.get(org + path)).status(), status);
          const change = await client.request.patch(org + '/tools/switch', {data: {name: 'knowledge', enabled: false}});
          assert.equal(change.status(), status);
          assert.equal((await client.request.patch(org + '/assistant', {data: {top_k: 3}})).status(), status);
        }
      } finally {
        await anonymous.close();
      }
      assert.deepEqual(reads, []);
      await login('owner', '/knowledge');
      await visible(page, 'No sources yet');
      assert.deepEqual(await (await page.request.get(org + '/tools')).json(), before);
      assert.equal((await (await page.request.get(org + '/assistant')).json()).top_k, 5);
    } finally {
      await outsider.close();
    }
  }

  async function editAnswers() {
    await upload(page);
    await visible(page, 'Ready');
    const email = 'admin@example.org';
    const member = await page.request.post(org + '/members', {data: {email, password}});
    assert.equal(member.status(), 201);
    const promotion = await page.request.patch(org + '/members/' + (await member.json()).user_id, {data: {role: 'admin'}});
    assert.equal(promotion.status(), 204);
    await login('admin', '/assistant');
    const selected = name => page.getByRole('tab', {name, selected: true});
    const instructions = page.getByLabel('Instructions', {exact: true});
    const limit = page.getByLabel('Passages per search');
    const pending = 'Use the synthetic return policy.';
    const saved = async () => (await page.request.get(org + '/assistant')).json();
    await selected('Sharing').waitFor();
    assert.equal(reads.length, 0);
    await selected('Sharing').press('ArrowRight');
    await selected('Answers').waitFor();
    assert.ok(await selected('Answers').evaluate(node => node.matches(':focus-visible')));
    await page.getByText(/Knowledge on/).waitFor();
    await visible(page, 'No live release');
    assert.equal(reads.length, 1);
    await instructions.fill(pending);
    await limit.fill('3');
    await visible(page, 'Unsaved changes');
    await page.getByText(/5 passages per search/).waitFor();
    await selected('Answers').press('ArrowRight');
    await page.getByRole('checkbox').press('Space');
    await press(page, 'Save changes');
    await visible(page, 'Changes saved');
    assert.equal((await saved()).show_sources, false);
    await selected('Visitors').press('ArrowLeft');
    await page.getByText(/Knowledge on/).waitFor();
    assert.equal(reads.length, 2);
    assert.equal(await instructions.inputValue(), pending);
    await checkLayout(page);
    await press(page, 'Publish saved draft');
    const published = page.waitForResponse(r => r.url() === org + '/releases' && r.status() === 201);
    await press(page.getByRole('dialog'), 'Publish release');
    assert.equal((await (await published).json()).settings.top_k, 5);
    await visible(page, 'Live release 1');
    assert.equal((await saved()).published, false);
    assert.equal(await instructions.inputValue(), pending);
    assert.equal(await limit.inputValue(), '3');
    // Fail at the gateway without applying the mutation.
    await page.route(org + '/assistant', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html>private-marker</html>'}), {times: 1});
    await press(page, 'Save changes');
    await visible(page, 'Changes were not saved');
    assert.equal(await instructions.inputValue(), pending);
    assert.equal((await saved()).instructions, '');
    assert.doesNotMatch(await page.locator('body').innerText(), /private-marker/);
    await press(page, 'Save changes');
    await visible(page, 'Saved to draft');
    await page.getByText(/3 passages per search/).waitFor();
    assert.equal(reads.length, 2);
    await page.reload();
    await page.getByText(/Knowledge on/).waitFor();
    assert.equal(reads.length, 3);
    assert.equal(await instructions.inputValue(), pending);
    assert.equal((await saved()).show_sources, false);
    await page.goto(origin + '/chat');
    await send(page, 'How long are returns accepted?');
    const second = await page.request.post(api + '/orgs', {
      data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
    });
    assert.equal(second.status(), 201);
    await page.goto(origin + '/assistant#answers');
    await visible(page, 'Live release 1');
    await instructions.fill('Temporary edit in workspace A');
    if (width === 360) await press(page, 'Open navigation');
    await press(page, 'Organization: Workspace A');
    await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
    await visible(page, 'No live release');
    await page.getByText(/Knowledge on/).waitFor();
    assert.equal(await instructions.inputValue(), '');
    assert.equal(await limit.inputValue(), '5');
    const tools = api + '/orgs/' + (await second.json()).id + '/tools';
    assert.equal(reads.at(-1), tools);
    await page.route(tools, route => route.fulfill({status: 200, json: {}}), {times: 1});
    await page.reload();
    await page.getByText(/Could not load Draft tools/).waitFor();
    await instructions.fill('Pending B');
    await press(page, 'Try again');
    await page.getByText(/Knowledge on/).waitFor();
    assert.equal(await instructions.inputValue(), 'Pending B');
  }

  if (journey === 'E3-A') await editAnswers();
  else if (journey === 'E3-B' || journey === 'E3-C') {
    await require('./tools.cjs')({page, origin, org, journey, press, visible, checkLayout, failures});
    if (journey === 'E3-B') await require('./dispatch.cjs').race({page, origin, org, password, model});
  } else if (journey === 'E3-D') {
    await permissions();
    await require('./dispatch.cjs').scopes({page, org, origin, upload, visible, press, checkLayout, observe, failures, requests});
  } else throw new Error('Unknown Assistant journey');
};
