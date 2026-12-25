const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');

/** The Spend card holds every exact amount in its detail, whatever its short number shows. */
const spend = (page, text) => page.getByRole('group', {name: 'Spend', exact: true}).getByText(text).first().waitFor();

async function openSpend(page) {
  const trigger = page.getByRole('group', {name: 'Spend', exact: true}).getByRole('button', {name: 'Spend'});
  assert.equal(await page.locator('main summary, main table').count(), 0);
  await trigger.press('Enter');
  const panel = page.getByRole('dialog', {name: 'Spend'});
  await panel.waitFor();
  await panel.evaluate(async item => Promise.all(item.getAnimations().map(animation => animation.finished)));
  const box = await panel.boundingBox();
  const {width, height} = page.viewportSize();
  assert.ok(box.x > 0 && box.y > 0 && box.x + box.width < width && box.y + box.height < height, 'The panel keeps a gap on every side');
  assert.ok(await panel.evaluate(item => item.scrollWidth <= item.clientWidth));
  return {panel, async close() {
    await page.keyboard.press('Escape');
    await panel.waitFor({state: 'hidden'});
    await trigger.and(page.locator(':focus')).waitFor();
  }};
}

async function breakdown(page, checkLayout) {
  const {panel, close} = await openSpend(page);
  for (const label of ['Model', 'Provider', 'Operation', 'Channel']) {
    await panel.getByRole('radiogroup', {name: 'Group by'}).getByRole('radio', {name: label}).press('Enter');
    const list = panel.getByRole('list', {name: label, exact: true});
    await list.getByRole('listitem').first().waitFor();
    assert.match(await list.innerText(), /\d/);
    assert.equal(await panel.getByRole('table').count(), 0);
    await checkLayout(page);
  }
  await close();
}

module.exports = async function usage(context) {
  const {page, origin, width, journey, password, press, visible, checkLayout, failures} = context;
  if (journey === 'E5-B') return workload(context);
  const api = origin + '/api/v1';
  const match = url => url.pathname.endsWith('/dashboard/usage');
  const counts = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (match(url)) counts.push(url.searchParams.get('days'));
  });
  async function signIn(target, email) {
    assert.equal((await target.request.post(api + '/auth/login', {data: {email, password}})).status(), 200);
  }
  const owner = await page.context().browser().newContext();
  try {
    await signIn(owner, 'owner@example.org');
    const orgs = await (await owner.request.get(api + '/orgs')).json();
    const base = name => api + '/orgs/' + orgs.find(org => org.name === name).id;
    const a = base('Workspace A');
    const b = base('Workspace B');
    const email = 'admin@example.org';
    if (journey === 'E5-D') {
      const account = await owner.request.post(a + '/members', {data: {email, password}});
      const path = a + '/members/' + (await account.json()).user_id;
      const role = async role => assert.equal((await owner.request.patch(path, {data: {role}})).status(), 204);
      await role('admin');
      await signIn(page, email);
      await page.goto(origin + '/dashboard');
      await spend(page, '0.003 USD');
      await spend(page, '0.0029 EUR est.');
      await spend(page, '1 missing price');
      const {panel, close} = await openSpend(page);
      await visible(panel, '0.003 USD');
      await visible(panel, '0.0029 EUR est.');
      const selector = panel.getByRole('combobox', {name: 'Currency'});
      await selector.press('Enter');
      await page.getByRole('option', {name: 'USD'}).press('Enter');
      const chart = panel.getByRole('group', {name: 'Daily spend in USD'});
      const selected = chart.getByRole('button', {pressed: true});
      assert.match(await selected.getAttribute('aria-label'), /Partial day, 4 attempts · 1 free, Reported 0.003, 1 missing price/);
      await selected.press('Home');
      await visible(chart, 'Before tracking began');
      assert.doesNotMatch(await selected.getAttribute('aria-label'), /Reported 0|0 attempts/);
      await selected.press('End');
      await visible(chart, '1 missing price');
      await close();
      await breakdown(page, checkLayout);
      assert.equal((await page.request.get(b + '/dashboard/usage')).status(), 404);
      const version = Promise.withResolvers();
      const held = Promise.withResolvers();
      await page.route(match, async route => {
        const response = await route.fetch();
        held.resolve(response.status());
        await version.promise;
        await route.fulfill({response});
      }, {times: 1});
      await page.getByRole('radio', {checked: true}).press('ArrowRight');
      assert.equal(await held.promise, 200);
      await role('member');
      await page.reload();
      await page.getByRole('group', {name: 'Conversations', exact: true}).waitFor();
      version.resolve();
      assert.equal((await page.request.get(a + '/dashboard/usage')).status(), 403);
      assert.equal(await page.getByRole('group', {name: 'Spend', exact: true}).count(), 0);
      assert.doesNotMatch(await page.locator('body').innerText(), /USD|EUR|Spend/);
      assert.deepEqual(counts, ['7', '30']);
      return;
    }

    await signIn(page, 'owner@example.org');
    await page.goto(origin + '/dashboard');
    await spend(page, '0.003 USD');
    await breakdown(page, checkLayout);
    assert.deepEqual(counts, ['7']);
    await page.route(match, route => route.fulfill({status: 503, json: {detail: 'Usage is unavailable.'}}), {times: 1});
    await page.getByRole('radio', {checked: true}).press('ArrowRight');
    await visible(page, 'Could not load usage');
    await page.getByRole('group', {name: 'Conversations', exact: true}).waitFor();
    await press(page, 'Retry usage');
    await spend(page, '0.003 USD');
    assert.deepEqual(failures.splice(0), ['console HTTP 503']);
    const held = Promise.withResolvers();
    const version = Promise.withResolvers();
    await page.route(match, async route => {
      const response = await route.fetch();
      held.resolve(response.status());
      await version.promise;
      await route.fulfill({response});
    }, {times: 1});
    await page.getByRole('radio', {checked: true}).press('ArrowLeft');
    assert.equal(await held.promise, 200);
    if (width === 360) await press(page, 'Open navigation');
    await press(page, 'Organization: Workspace A');
    await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
    await spend(page, /^3 USD/);
    version.resolve();
    await breakdown(page, checkLayout);
    assert.doesNotMatch(await page.locator('body').innerText(), /0\.003 USD/);
    assert.deepEqual(counts, ['7', '30', '30', '7', '7']);
    await page.reload();
    await spend(page, /^3 USD/);
    assert.equal(counts.length, 6);
  } finally {
    await owner.close();
  }
};

async function workload({page, origin, setup, upload, visible, checkLayout}) {
  await setup(page, '/knowledge');
  const file = await upload(page);
  await visible(page, 'Ready');
  const api = page.request;
  const [{id}] = await (await api.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + id;
  const evaluations = org + '/evaluations';
  const get = async url => (await api.get(url)).json();
  const post = async (url, data) => {
    const reply = await api.post(url, {data});
    assert.ok(reply.ok(), url + ' ' + reply.status());
    return reply.json();
  };
  async function completed(count) {
    await page.goto(origin + '/jobs');
    await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(count - 1).waitFor({timeout: 30000});
  }
  await post(org + '/sources/websites', {websites: [{url: 'https://example.com/'}]});
  await completed(2);
  assert.ok((await api.patch(org + '/settings', {data: {chunk_size: 800}})).ok());
  await completed(3);
  await post(org + '/versions', {name: 'Version 1'});
  for (const kind of ['web', 'api']) assert.ok((await api.patch(await channelUrl(api, org, kind), {data: {enabled: true}})).ok());
  const question = 'How long are returns accepted?';
  for (const target of ['draft', 'v1', 'hosted']) {
    const url = target === 'hosted' ? origin + '/api/v1/public/channels/' + (await channelUrl(api, org, 'web')).split('/').at(-1) : org;
    const reply = await api.post(url + '/chat', {data: target === 'hosted' ? {question} : {question, target}});
    assert.match(await reply.text(), /run.completed/);
  }
  const {key} = await post((await channelUrl(api, org, 'api')) + '/keys', {name: 'fixture'});
  const reply = await api.post(origin + '/api/v1/responses', {headers: {Authorization: 'Bearer ' + key}, data: {question}});
  assert.equal((await reply.json()).answer, '30 days. [1]');
  const settings = await get(evaluations + '/settings');
  assert.ok((await api.patch(evaluations + '/settings', {data: {...settings, metrics: ['context_precision'], retries: 0}})).ok());
  const {dataset_id} = await post(evaluations + '/datasets', {document_id: file.document_id, question_count: 1});
  await completed(4);
  const [candidate] = await get(evaluations + '/datasets/' + dataset_id + '/cases');
  assert.equal(candidate.review_status, 'pending');
  const {reference_answer, evidence, kind} = candidate;
  assert.ok((await api.patch(evaluations + '/cases/' + candidate.id, {
    data: {question, reference_answer, evidence, kind, review_status: 'approved'},
  })).ok());
  const {run_id} = await post(evaluations + '/runs', {dataset_id, scope: 'document'});
  await completed(5);
  const [result] = await get(evaluations + '/runs/' + run_id + '/results');
  assert.equal(result.status, 'completed');
  const requests = [];
  page.on('request', req => {
    const url = new URL(req.url());
    if (url.pathname.endsWith('/dashboard/usage')) requests.push(url.searchParams.get('days'));
  });
  await page.goto(origin + '/dashboard');
  await spend(page, '0.039 credits');
  await spend(page, '0.11 USD');
  await page.getByRole('radio', {checked: true}).press('ArrowRight');
  await spend(page, '0.039 credits');
  await breakdown(page, checkLayout);
  await page.reload();
  await spend(page, '0.11 USD');
  assert.deepEqual(requests, ['7', '30', '7']);
}
