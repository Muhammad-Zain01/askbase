const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');

const dates = 'How many days from 2026-01-01 to 2026-01-08?';

async function ask(page, question, answer) {
  const log = page.getByRole('log');
  await page.getByRole('textbox', {name: 'Your question'}).fill(question);
  const previous = await log.getByRole('article', {name: 'Answer'}).count();
  await page.getByRole('textbox', {name: 'Your question'}).press('Enter');
  await log.getByRole('article', {name: 'Answer'}).nth(previous).getByText(answer).waitFor();
  await page.getByRole('button', {name: 'Send question'}).waitFor();
}

async function toggle(page, org, name, enabled) {
  const change = await page.request.patch(org + '/tools/switch', {data: {name, enabled}});
  assert.equal(change.status(), 204);
}

async function first({page, origin, org, visible, password, checkLayout, failures, observe}) {
  const account = {email: 'member@example.org', password};
  assert.equal((await page.request.post(org + '/members', {data: account})).status(), 201);
  const member = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    const requests = {};
    await observe(member, failures, requests);
    assert.equal((await member.request.post(origin + '/api/v1/auth/login', {data: account})).status(), 200);
    await member.goto(origin + '/chat');
    await visible(member, 'No indexed knowledge yet.');
    await visible(member, 'Say hello or ask what this assistant can do.');
    await checkLayout(member);
    assert.equal(await member.getByText('Manage tools').count(), 0);
    assert.ok(!Object.keys(requests).some(path => path.endsWith('/tools')));
  } finally {
    await member.close();
  }

  await toggle(page, org, 'knowledge', false);
  await toggle(page, org, 'test.days', true);
  await page.goto(origin + '/chat');
  await visible(page, 'No version yet.');
  await visible(page, 'No indexed knowledge yet.');
  await page.getByText(/Try an enabled tool/).waitFor();
  await ask(page, dates, /Seven days/);
  await page.waitForURL(origin + '/chat/*');
  const session = page.url();
  const noInspector = async () => assert.equal(await page.getByRole('button', {name: /Inspect retrieval|Retrieval inspector/}).count(), 0);
  await noInspector();
  await toggle(page, org, 'test.days', false);
  await page.goto(origin + '/chat');
  await page.getByText(/All tools are off/).waitFor();
  await page.goto(session);
  await ask(page, 'Hello', /Hello! How can I help/);
  await ask(page, 'Unsupported fact?', /find enough information/);
  await page.reload();
  await page.getByText(/Seven days/).first().waitFor();
  await noInspector();
  assert.doesNotMatch(await page.locator('body').innerText(), /Invented/);
}

async function selectTarget(page, label) {
  const select = page.getByRole('combobox', {name: 'Answer from'});
  await select.press('Enter');
  await page.getByRole('option', {name: label}).click();
  await select.getByText(label).waitFor();
}

const policy = 'How long are returns accepted?';

async function inspect({page, origin, org, upload, visible, checkLayout, send, observe, failures, requests, press}) {
  await page.goto(origin + '/knowledge');
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  await page.goto(origin + '/chat');
  await page.getByText(/Ask about your indexed knowledge/).waitFor();
  await toggle(page, org, 'test.days', true);
  for (const name of ['Latest', 'Version 1']) {
    await selectTarget(page, name);
    await page.getByText(/Changing the selection affects future replies only/).filter({hasText: 'Version 1 (#1)'}).waitFor();
    if (name === 'Latest') await visible(page, 'Chat with Latest');
    await ask(page, 'Hello', /Hello! How can I help/);
    await page.waitForURL(origin + '/chat/*');
    await page.reload();
    await page.getByRole('combobox', {name: 'Answer from'}).getByText(name).waitFor();
    await checkLayout(page);
  }
  await visible(page, 'Latest · Version 1');
  await selectTarget(page, 'Draft');
  await ask(page, policy, /30 days/);
  await ask(page, dates, /Seven days/);
  const log = page.getByRole('log');
  await log.getByRole('button', {name: 'Open source 1: policy.md', exact: true}).click();
  const citation = page.getByRole('dialog', {name: 'policy.md'});
  await citation.getByText(/Similarity measures how closely this passage matches the search/).waitFor();
  await press(citation, 'Close');
  await citation.waitFor({state: 'hidden'});
  const inspectAnswer = async () => {
    assert.equal(await log.getByRole('button', {name: 'Inspect retrieval'}).count(), 1);
    await press(log, 'Inspect retrieval');
    const list = page.getByRole('list', {name: 'Retrieved passages'});
    await visible(list, 'Returns are accepted within 30 days.');
    await visible(list, 'Cited in answer');
    assert.doesNotMatch(await list.innerText(), /Day count/);
    await checkLayout(page);
    if (page.viewportSize().width === 360) await press(page.getByRole('dialog'), 'Close');
    else await press(page, 'Close inspector');
  };
  await inspectAnswer();
  await page.reload();
  await log.getByText(/Day count.*complete/).waitFor();
  await log.getByText(/Search knowledge.*complete/).waitFor();
  await inspectAnswer();
  assert.equal((await page.request.patch(org + '/tools', {data: {workspace_activity: false}})).status(), 204);
  for (const kind of ['web', 'api']) assert.equal((await page.request.patch(await channelUrl(page.request, org, kind), {data: {enabled: true}})).status(), 200);
  assert.equal((await page.request.patch(org + '/assistant', {data: {show_sources: false}})).status(), 200);
  await page.reload();
  await log.getByText(/Seven days/).waitFor();
  await inspectAnswer();
  await ask(page, policy, /30 days/);
  await ask(page, dates, /Seven days/);
  assert.equal(await log.getByRole('status').count(), 0);
  const history = await (await page.request.get(org + '/sessions/' + page.url().split('/').at(-1) + '/messages')).json();
  assert.ok(history.every(item => !item.retrieval || !('activity' in item.retrieval)));
  assert.equal(history.at(-3).citations[0].filename, 'policy.md');
  const touch = page.viewportSize().width === 360;
  const visitor = await page.context().browser().newPage({viewport: page.viewportSize(), hasTouch: touch});
  try {
    await observe(visitor, failures, requests);
    await visitor.goto(origin + '/a/' + (await channelUrl(page.request, org, 'web')).split('/').at(-1));
    await send(visitor, policy);
    for (const name of ['Copy answer', 'Helpful', 'Not helpful']) {
      const action = visitor.getByRole('button', {name, exact: true});
      await action.waitFor();
      assert.ok(await action.evaluate(node => node.checkVisibility({opacityProperty: true})));
    }
    const rated = visitor.waitForResponse(r => r.url().endsWith('/feedback') && r.status() === 204);
    if (touch) await visitor.getByRole('button', {name: 'Helpful', exact: true}).tap();
    else await press(visitor, 'Helpful');
    await rated;
    await visitor.getByRole('button', {name: 'Helpful', exact: true, pressed: true}).waitFor();
    assert.doesNotMatch(await visitor.locator('body').innerText(), /policy.md|\[1\]|Search knowledge/);
  } finally {
    await visitor.close();
  }
  const key = await (await page.request.post((await channelUrl(page.request, org, 'api')) + '/keys', {data: {name: 'fixture'}})).json();
  const response = await page.request.post(origin + '/api/v1/responses', {
    headers: {Authorization: 'Bearer ' + key.key}, data: {question: policy},
  });
  assert.equal(response.status(), 200);
  const json = await response.json();
  assert.equal(json.answer, '30 days.');
  assert.deepEqual(json.citations, []);
  assert.ok(!json.activity?.length);
}

async function cancel({page, origin, org, model, upload, press, visible, observe, failures, requests, send}) {
  const {signal} = require('./dispatch.cjs');
  await page.goto(origin + '/knowledge');
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  for (const kind of ['web', 'api']) assert.equal((await page.request.patch(await channelUrl(page.request, org, kind), {data: {enabled: true}})).status(), 200);
  await page.goto(origin + '/chat');
  await ask(page, 'Hello', /Hello! How can I help/);
  await page.waitForURL(origin + '/chat/*');
  const session = page.url();
  const messages = async () => (await page.request.get(org + '/sessions/' + session.split('/').at(-1) + '/messages')).json();
  async function interrupt(client, turn) {
    await client.getByPlaceholder('Ask a question…').fill(turn);
    await press(client, 'Send question');
    await signal(model, 'wait', turn);
    try {
      if (turn === 'stop') {
        await client.getByRole('button', {name: 'Stop answer'}).evaluate(button => {
          button.click();
          button.click();
        });
        await client.getByRole('button', {name: 'Send question'}).waitFor();
        assert.equal(await client.getByPlaceholder('Ask a question…').inputValue(), turn);
        await client.goto(origin + '/dashboard');
      } else {
        await client.close();
      }
      await signal(model, 'cancelled', turn);
    } finally {
      await signal(model, 'resume', turn);
    }
  }
  await interrupt(page, 'stop');
  assert.equal((await messages()).length, 2);
  await page.goto(session);
  await ask(page, policy, /30 days/);
  assert.deepEqual((await messages()).map(item => item.role), ['user', 'assistant', 'user', 'assistant']);
  const hosted = origin + '/a/' + (await channelUrl(page.request, org, 'web')).split('/').at(-1);
  const visitor = await page.context().browser().newContext({viewport: page.viewportSize()});
  try {
    const open = async () => {
      const client = await visitor.newPage();
      await observe(client, failures, requests);
      await client.goto(hosted);
      return client;
    };
    const total = async () => (await (await page.request.get(org + '/visitors')).json()).total;
    await interrupt(await open(), 'disconnect');
    assert.equal(await total(), 0);
    await send(await open(), policy);
    assert.equal(await total(), 1);
  } finally {
    await visitor.close();
  }
}

module.exports = async function chat(context) {
  const {page, origin, setup, journey} = context;
  await setup(page);
  const api = origin + '/api/v1';
  const [tenant] = await (await page.request.get(api + '/orgs')).json();
  const org = api + '/orgs/' + tenant.id;
  const run = {'E4-A': first, 'E4-B': inspect, 'E4-C': cancel, 'E4-D': require('./version-journey.cjs')};
  await run[journey]({...context, org, policy, dates, ask, selectTarget});
};
