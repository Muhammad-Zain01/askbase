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

  // A narrow table shortens the version it serves.
  const served = how => width === 360 ? 'Version 1' : how + ' · Version 1';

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
    const web = (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'web').id;
    const before = await (await page.request.get(org + '/tools')).json();
    try {
      await login('member', '/channels#answers');
      await visible(page, 'This page is for admins');
      for (const path of ['/channels', '/tools']) {
        assert.equal(await page.locator('a[href="' + path + '"]').count(), 0);
      }
      await page.goto(origin + '/tools');
      await visible(page, 'This page is for admins');
      const anonymous = await page.context().browser().newContext();
      try {
        for (const [client, status] of [[page, 403], [outsider, 404], [anonymous, 401]]) {
          for (const path of ['/tools', '/assistant', '/channels']) assert.equal((await client.request.get(org + path)).status(), status);
          const change = await client.request.patch(org + '/tools/switch', {data: {name: 'knowledge', enabled: false}});
          assert.equal(change.status(), status);
          assert.equal((await client.request.patch(org + '/assistant', {data: {top_k: 3}})).status(), status);
          assert.equal((await client.request.patch(org + '/channels/' + web, {data: {enabled: false}})).status(), status);
          // Connecting, testing and disconnecting Slack are admin-only.
          assert.equal((await client.request.post(org + '/channels/slack', {data: {name: 'Slack', bot_token: 'xoxb-denied', signing_secret: 'denied', allowed_users: []}})).status(), status);
          assert.equal((await client.request.post(org + '/channels/' + web + '/test')).status(), status);
          assert.equal((await client.request.delete(org + '/channels/' + web)).status(), status);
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
    const loads = {channels: 0, assistant: 0};
    page.on('request', request => {
      if (request.method() !== 'GET') return;
      if (request.url() === org + '/channels') loads.channels += 1;
      if (request.url() === org + '/assistant') loads.assistant += 1;
    });
    await login('admin', '/channels');
    const instructions = page.getByLabel('Instructions', {exact: true});
    const limit = page.getByLabel('Passages per search');
    const pending = 'Use the synthetic return policy.';
    const saved = async () => (await page.request.get(org + '/assistant')).json();
    await visible(page, 'Web chat');
    await page.getByRole('link', {name: 'API', exact: true}).waitFor();
    await visible(page, 'Go to Versions');
    assert.deepEqual(loads, {channels: 1, assistant: 1});
    assert.equal(reads.length, 0);
    // Filtering the table sends no request. A channel's page makes one channels request and no assistant request.
    await page.getByLabel('Search channels').fill('api');
    await page.getByRole('link', {name: 'Web chat', exact: true}).waitFor({state: 'detached'});
    assert.equal(new URL(page.url()).search, '?q=api');
    assert.deepEqual(loads, {channels: 1, assistant: 1});
    for (const name of ['Web chat', 'API']) {
      await page.getByLabel('Search channels').fill('');
      const before = {...loads};
      await page.getByRole('link', {name, exact: true}).click();
      await page.getByRole('heading', {level: 1, name}).waitFor();
      const [left, right] = await page.getByRole('region', {name: 'Overview', exact: true}).evaluate(el => {
        const panel = el.closest('.overflow-y-auto');
        const start = el.getBoundingClientRect().left - panel.getBoundingClientRect().left;
        return [start, panel.clientWidth - start - el.offsetWidth];
      });
      const gutter = page.viewportSize().width < 768 ? 14 : 20;
      assert.ok(Math.abs(left - gutter) <= 1 && Math.abs(right - gutter) <= 1, 'Channel settings should fill the panel');
      assert.deepEqual(loads, {channels: before.channels + 1, assistant: before.assistant});
      await page.goBack();
      await page.getByRole('link', {name, exact: true}).waitFor();
    }
    assert.equal(reads.length, 0);
    await press(page, 'Answer settings');
    await page.getByText(/Knowledge on/).waitFor();
    await visible(page, 'No version yet');
    await page.getByRole('dialog').getByRole('link', {name: 'Versions'}).waitFor();
    assert.equal(reads.length, 1);
    await instructions.fill(pending);
    await limit.fill('3');
    await press(page, 'Publish saved draft');
    const summary = page.getByRole('region', {name: 'Publication summary'});
    await summary.getByText(/5 passages per search/).waitFor();
    await visible(summary, 'No additional instructions');
    await visible(summary, 'No enabled channels will change');
    const published = page.waitForResponse(r => r.url() === org + '/versions' && r.status() === 201);
    await page.getByRole('dialog').last().getByLabel('Version name').fill('Version 1');
    await press(page.getByRole('dialog').last(), 'Publish version');
    assert.equal((await (await published).json()).settings.top_k, 5);
    await visible(page, served('Follows latest'));
    await instructions.fill(pending);
    await limit.fill('3');
    await visible(page, 'Unsaved changes');
    await page.getByText(/5 passages per search/).waitFor();
    await page.getByRole('checkbox').press('Space');
    // Fail at the gateway without applying the mutation.
    await page.route(org + '/assistant', route => route.fulfill({status: 200, contentType: 'text/html', body: '<html>private-marker</html>'}), {times: 1});
    await press(page, 'Save changes');
    await visible(page, 'Changes were not saved');
    assert.equal(await instructions.inputValue(), pending);
    assert.equal((await saved()).instructions, '');
    assert.doesNotMatch(await page.locator('body').innerText(), /private-marker/);
    await checkLayout(page);
    await press(page, 'Save changes');
    await visible(page, 'Saved');
    await page.getByText(/3 passages per search/).waitFor();
    assert.equal((await saved()).show_sources, false);
    // Channel settings are saved apart from answer settings: no channel changed.
    assert.ok((await (await page.request.get(org + '/channels')).json()).every(item => !item.enabled));
    assert.equal(reads.length, 1);
    await page.reload();
    await page.getByText(/Knowledge on/).waitFor();
    assert.equal(reads.length, 2);
    assert.equal(await instructions.inputValue(), pending);
    assert.equal((await saved()).show_sources, false);
    await page.goto(origin + '/chat');
    await send(page, 'How long are returns accepted?');
    const second = await page.request.post(api + '/orgs', {
      data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
    });
    assert.equal(second.status(), 201);
    await page.goto(origin + '/channels#answers');
    await visible(page, served('Follows latest'));
    await instructions.fill('Temporary edit in workspace A');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({state: 'detached'});
    // Pin Web chat to version 1 from its row menu; the API channel keeps following the latest version.
    await press(page, 'Actions for Web chat');
    await page.getByRole('menuitem', {name: 'Change version'}).press('Enter');
    const change = page.getByRole('dialog');
    const picker = change.getByRole('combobox', {name: 'Version'});
    await picker.and(page.locator(':enabled')).waitFor();
    await picker.press('Enter');
    await page.getByRole('option', {name: 'Version 1'}).click();
    await press(change, 'Change version');
    await change.waitFor({state: 'detached'});
    await visible(page, served('Pinned'));
    const pins = Object.fromEntries((await (await page.request.get(org + '/channels')).json()).map(item => [item.kind, item.version_pin]));
    assert.equal(pins.web, 1);
    assert.ok(Object.entries(pins).every(([kind, pin]) => kind === 'web' || pin === null));
    await checkLayout(page);
    if (width === 360) await press(page, 'Open navigation');
    await press(page, 'Organization: Workspace A');
    await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
    await visible(page, 'Answer settings');
    if (!(await page.getByRole('dialog').count())) await press(page, 'Answer settings');
    await visible(page, 'No version yet');
    await page.getByRole('dialog').getByRole('link', {name: 'Versions'}).waitFor();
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
  else if (journey === 'E3-H') await require('./push-delivery.cjs')({page, org, origin, visible, checkLayout, upload});
  else if (journey === 'E3-G') await require('./published-tools.cjs')({page, org, origin, api, width, press, visible, checkLayout, upload});
  else if (journey === 'E3-E') await require('./slack.cjs')({page, org, origin, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-F') await require('./gmail.cjs')({page, org, origin, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-N') await require('./whatsapp.cjs')({page, org, origin, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-I') await require('./telegram.cjs')({page, org, origin, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-J') await require('./monid.cjs')({page, org, origin, press, visible, checkLayout, failures});
  else if (journey === 'E3-K') await require('./langfuse.cjs')({page, org, origin, press, visible, checkLayout, failures});
  else if (journey === 'E3-O') await require('./keys.cjs').publisher({page, org, origin, password, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-L') await require('./keys.cjs')({page, org, origin, password, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-M') await require('./vapi.cjs')({page, org, origin, press, visible, checkLayout, upload, failures});
  else if (journey === 'E3-B' || journey === 'E3-C') {
    await require('./tools.cjs')({page, origin, org, journey, press, visible, checkLayout, failures});
    if (journey === 'E3-B') await require('./dispatch.cjs').race({page, origin, org, password, model});
  } else if (journey === 'E3-D') {
    await permissions();
    await require('./dispatch.cjs').scopes({page, org, origin, upload, visible, press, checkLayout, observe, failures, requests});
  } else throw new Error('Unknown Channels journey');
};
