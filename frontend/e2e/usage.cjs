const assert = require('node:assert/strict');

async function breakdown(page, checkLayout) {
  for (const title of ['Daily spend (UTC)', 'By operation', 'By provider', 'By model', 'By channel']) {
    const summary = page.locator('summary', {hasText: title});
    await summary.press('Enter');
    assert.ok(await summary.evaluate(el => el.matches(':focus-visible')));
    await page.getByRole('table', {name: title, exact: true}).waitFor();
    await checkLayout(page);
    await summary.press('Enter');
  }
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
      await visible(page, '0.003 USD');
      await visible(page, '0.0029 EUR');
      await visible(page, 'Partial coverage');
      await breakdown(page, checkLayout);
      assert.equal((await page.request.get(b + '/dashboard/usage')).status(), 404);
      const release = Promise.withResolvers();
      const held = Promise.withResolvers();
      await page.route(match, async route => {
        const response = await route.fetch();
        held.resolve(response.status());
        await release.promise;
        await route.fulfill({response});
      }, {times: 1});
      await page.getByRole('radio', {checked: true}).press('ArrowRight');
      assert.equal(await held.promise, 200);
      await role('member');
      await page.reload();
      await visible(page, 'Active conversations');
      release.resolve();
      assert.equal((await page.request.get(a + '/dashboard/usage')).status(), 403);
      assert.equal(await page.getByRole('region', {name: 'Usage and spend'}).count(), 0);
      assert.doesNotMatch(await page.locator('body').innerText(), /USD|EUR|Usage and spend/);
      assert.deepEqual(counts, ['7', '30']);
      return;
    }

    await signIn(page, 'owner@example.org');
    await page.goto(origin + '/dashboard');
    await visible(page, '0.003 USD');
    await breakdown(page, checkLayout);
    assert.deepEqual(counts, ['7']);
    await page.route(match, route => route.fulfill({status: 503, json: {detail: 'Usage is unavailable.'}}), {times: 1});
    await page.getByRole('radio', {checked: true}).press('ArrowRight');
    await visible(page, 'Could not load usage');
    await visible(page, 'Active conversations');
    await press(page, 'Retry usage');
    await visible(page, '0.003 USD');
    assert.deepEqual(failures.splice(0), ['console HTTP 503']);
    const held = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.route(match, async route => {
      const response = await route.fetch();
      held.resolve(response.status());
      await release.promise;
      await route.fulfill({response});
    }, {times: 1});
    await page.getByRole('radio', {checked: true}).press('ArrowLeft');
    assert.equal(await held.promise, 200);
    if (width === 360) await press(page, 'Open navigation');
    await press(page, 'Organization: Workspace A');
    await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
    await visible(page, '3 USD');
    release.resolve();
    await breakdown(page, checkLayout);
    assert.doesNotMatch(await page.locator('body').innerText(), /0\.003 USD/);
    assert.deepEqual(counts, ['7', '30', '30', '7', '7']);
    await page.reload();
    await visible(page, '3 USD');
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
    await page.getByText('Completed', {exact: true}).nth(count - 1).waitFor({timeout: 30000});
  }
  await post(org + '/sources/websites', {websites: [{url: 'https://example.com/'}]});
  await completed(2);
  assert.ok((await api.patch(org + '/settings', {data: {chunk_size: 800}})).ok());
  await completed(3);
  await post(org + '/releases');
  for (const kind of ['web', 'api']) assert.ok((await api.patch(org + '/channels/' + kind, {data: {enabled: true}})).ok());
  const question = 'How long are returns accepted?';
  for (const target of ['draft', 'r1', 'hosted']) {
    const url = target === 'hosted' ? origin + '/api/v1/public/assistants/' + id : org;
    const reply = await api.post(url + '/chat', {data: target === 'hosted' ? {question} : {question, target}});
    assert.match(await reply.text(), /run.completed/);
  }
  const {key} = await post(org + '/channels/api/keys', {name: 'fixture'});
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
  await visible(page, '0.039 credits');
  await visible(page, '0.11 USD');
  await page.getByRole('radio', {checked: true}).press('ArrowRight');
  await visible(page, '0.039 credits');
  await breakdown(page, checkLayout);
  await page.reload();
  await visible(page, '0.11 USD');
  assert.deepEqual(requests, ['7', '30', '7']);
}
