const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');

exports.signal = async function signal(model, action, turn) {
  const url = new URL('/' + action + '/' + turn, model);
  assert.equal(url.hostname, '127.0.0.1');
  const response = await fetch(url, {method: action === 'resume' ? 'POST' : 'GET', signal: AbortSignal.timeout(18000)});
  assert.equal(response.status, 204, action + ' ' + turn);
};

async function chat(client, org, question, target = 'draft') {
  const response = await client.request.post(org + '/chat', {data: {question, target}});
  assert.equal(response.status(), 200);
  const events = (await response.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  assert.doesNotMatch(JSON.stringify(events), /fixture-web/);
  return events.at(-1);
}

exports.race = async function race({page, origin, org, password, model}) {
  const account = {email: 'participant@example.org', password};
  const added = await page.request.post(org + '/members', {data: account});
  assert.equal(added.status(), 201);
  const member = (await added.json()).user_id;
  const other = await page.context().browser().newContext();
  const toggle = page.getByRole('switch', {name: 'Day count in draft chat'});
  const signal = (action, turn) => exports.signal(model, action, turn);
  async function change(enabled) {
    await toggle.click({trial: true});
    await toggle.press('Enter');
    await page.getByRole('switch', {name: 'Day count in draft chat', checked: enabled}).waitFor();
  }
  try {
    assert.equal((await other.request.post(origin + '/api/v1/auth/login', {data: account})).status(), 200);
    for (const turn of ['disable', 'remove']) {
      const pending = chat(other, org, turn);
      await signal('wait', turn);
      try {
        if (turn === 'disable') await change(false);
        else assert.equal((await page.request.delete(org + '/members/' + member)).status(), 204);
      } finally {
        await signal('resume', turn);
      }
      assert.equal((await pending).type, 'run.failed');
      if (turn === 'disable') {
        assert.deepEqual(await (await other.request.get(org + '/sessions')).json(), []);
        await change(true);
        const allowed = await chat(other, org, 'allowed');
        assert.equal(allowed.type, 'run.completed');
        assert.match(allowed.content[0].text, /Two days/);
      }
    }
    assert.equal((await other.request.get(org + '/sessions')).status(), 404);
    await page.reload();
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
  } finally {
    await other.close();
  }
};

async function enableDraftTools(page, org) {
  const tools = org + '/tools';
  const web = org + '/settings/integrations/firecrawl';
  const configured = await page.request.post(web, {data: {
    api_key: 'fixture-web', origins: ['https://example.org'], restrict_websites: true,
  }});
  assert.equal(configured.status(), 204);
  assert.equal((await page.request.post(web + '/test', {data: {url: 'https://example.org'}})).status(), 204);
  assert.equal((await page.request.patch(tools, {data: {search_web: 'firecrawl'}})).status(), 204);
  assert.equal((await page.request.patch(tools + '/switch', {data: {name: 'test.days', enabled: true}})).status(), 204);
  for (const details of [
    {name: 'Orders', description: 'Order status'},
    {name: 'Delivery', description: 'Delivery status'},
  ]) {
    const result = await page.request.post(tools + '/connectors', {data: {
      ...details, kind: 'api', fields: ['state'], sample: {}, parameters: {}, shared: true,
      url: 'https://example.org/' + details.name.toLowerCase(),
    }});
    assert.equal(result.status(), 201);
    const {connector} = await result.json();
    const enabled = await page.request.patch(tools + '/connectors/' + connector.id, {data: {
      revision: connector.revision, name: 'lookup', enabled: true,
    }});
    assert.equal(enabled.status(), 204);
  }
}

exports.scopes = async function scopes({page, org, origin, upload, visible, press, checkLayout, observe, failures, requests}) {
  const {document_id} = await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  for (const kind of ['web', 'api']) assert.equal((await page.request.patch(await channelUrl(page.request, org, kind), {data: {enabled: true}})).status(), 200);
  await enableDraftTools(page, org);
  assert.equal((await chat(page, org, 'Hello')).type, 'run.completed');
  const question = 'Unknown?';
  const answer = 'No evidence.';
  for (const target of ['latest', 'v1']) {
    const reply = await chat(page, org, question, target);
    assert.equal(reply.type, 'run.completed');
    assert.equal(reply.content[0].text, answer);
  }
  const visitor = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    await observe(visitor, failures, requests);
    const added = await page.request.post(org + '/channels', {data: {kind: 'widget', name: 'Shop'}});
    assert.equal(added.status(), 201);
    const widget = (await added.json()).id;
    assert.equal((await page.request.patch(org + '/channels/' + widget, {data: {enabled: true}})).status(), 200);
    await visitor.goto(origin + '/a/' + widget + '?embed=1');
    await visible(visitor, 'This assistant is not available');
    await visitor.goto(origin + '/a/' + (await channelUrl(page.request, org, 'web')).split('/').at(-1));
    for (const embedded of [false, true]) {
      if (embedded) await visitor.setContent('<iframe src="/a/' + widget + '?embed=1"></iframe>');
      const root = embedded ? visitor.frameLocator('iframe') : visitor;
      await root.getByPlaceholder('Ask a question…').fill(question);
      await press(root, 'Send question');
      await visible(root, answer);
      await checkLayout(visitor);
    }
  } finally {
    await visitor.close();
  }
  const created = await page.request.post((await channelUrl(page.request, org, 'api')) + '/keys', {data: {name: 'Scope test'}});
  const response = await page.request.post(origin + '/api/v1/responses', {
    headers: {Authorization: 'Bearer ' + (await created.json()).key}, data: {question},
  });
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).answer, answer);
  const candidate = await page.request.post(org + '/evaluations/cases', {data: {
    document_id, question, reference_answer: 'Decline without evidence.', kind: 'unanswerable', review_status: 'approved',
  }});
  assert.ok(candidate.ok());
  const job = await page.request.post(org + '/evaluations/runs', {data: {document_id, scope: 'document'}});
  assert.equal(job.status(), 202);
  await page.goto(origin + '/jobs');
  await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(1).waitFor();
  await page.reload();
  await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(1).waitFor();
};
