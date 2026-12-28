const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');
const {createServer} = require('node:http');
const {once} = require('node:events');

async function widgetHost({origin, org, page}) {
  const widget = (await channelUrl(page.request, org, 'widget')).split('/').at(-1);
  const html = '<script src="' + origin + '/askbase-widget.js" data-assistant="' + widget + '"></script>';
  const host = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(html);
  });
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  return host;
}

async function visitorDoors(context, key, checkBlocked) {
  const {page, origin, org, policy, press, observe, failures, requests, send, checkLayout, allowed, blocked} = context;
  const tenant = (await channelUrl(page.request, org, 'web')).split('/').at(-1);
  const browser = await page.context().browser().newContext({viewport: page.viewportSize()});
  try {
    const guest = await browser.newPage();
    await observe(guest, failures, requests);
    await guest.goto(origin + '/a/' + tenant);
    await guest.getByRole('heading', {level: 1, name: 'Returns desk'}).waitFor();
    await guest.getByText('Ask about returns', {exact: true}).waitFor();
    assert.equal(await guest.locator('main header').evaluate(el => getComputedStyle(el).getPropertyValue('--primary')), '#7e22ce');
    await send(guest, policy);
    await checkLayout(guest);
    assert.equal(await guest.getByRole('list', {name: 'Sources'}).count(), 1);

    const parent = async host => {
      await guest.route(host + '/', route => route.continue());
      await guest.goto(host);
      const launcher = guest.getByRole('button', {name: 'Open chat'});
      await launcher.and(guest.locator('[style*="50%"]')).waitFor();
      assert.equal(await launcher.evaluate(el => el.getBoundingClientRect().left), 16);
      assert.equal(await launcher.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(15, 118, 110)');
      assert.equal(await guest.locator('iframe').getAttribute('src'), null);
      await press(guest, 'Open chat');
      return guest.frameLocator('iframe');
    };
    if (checkBlocked) {
      const errors = failures.length;
      const [response] = await Promise.all([
        guest.waitForResponse(r => r.url().includes('?embed=1')),
        guest.waitForEvent('framenavigated', frame => frame.url().startsWith('chrome-error:')),
        parent(blocked),
      ]);
      assert.equal(response.headers()['content-security-policy'], "frame-ancestors 'self' " + allowed);
      assert.deepEqual(failures.splice(errors), ['console error']);
    }
    const widget = await parent(allowed);
    await widget.getByText('Need help with a return?').waitFor();
    await widget.getByRole('heading', {name: 'Store help'}).waitFor();
    const link = widget.getByRole('link', {name: 'Get help'});
    assert.equal(await link.getAttribute('href'), 'https://example.org/help');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await widget.locator('header').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(15, 118, 110)');
    assert.equal(await widget.getByPlaceholder('Ask a question…').evaluate(el => el === document.activeElement), false);
    await widget.getByPlaceholder('Ask a question…').fill(policy);
    await press(widget, 'Send question');
    await widget.getByText(/30 days/).waitFor();
    assert.equal(await widget.getByRole('list', {name: 'Sources'}).count(), 1);
    await press(widget, 'Helpful');
    await widget.getByRole('button', {name: 'Helpful', exact: true, pressed: true}).waitFor();
    await press(guest, 'Close chat');
    await press(guest, 'Open chat');
    await widget.getByText(/30 days/).waitFor();
    await checkLayout(guest);

    const result = await browser.request.post(origin + '/api/v1/responses', {
      headers: {Authorization: 'Bearer ' + key}, data: {question: policy},
    });
    assert.equal(result.status(), 200);
    assert.match(result.headers()['content-type'], /^application\/json/);
    const json = await result.json();
    assert.equal(json.version, 1);
    assert.equal(json.answer, '30 days. [1]');
    assert.equal(json.citations[0].text, 'Returns are accepted within 30 days.');
    return json.id;
  } finally {
    await browser.close();
  }
}

async function evaluate({page, org, origin, visible}, document_id, id, days) {
  const runs = org + '/evaluations/runs';
  const queued = await page.request.post(runs, {data: {document_id, target: 'draft', scope: 'document'}});
  assert.equal(queued.status(), 202);
  const {run_id} = await queued.json();
  await page.goto(origin + '/jobs');
  await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(days === 30 ? 1 : 3).waitFor({timeout: 30000});
  const report = await (await page.request.get(runs + '/' + run_id)).json();
  assert.equal(report.status, 'completed');
  assert.equal(report.config.target, 'draft');
  const results = await (await page.request.get(runs + '/' + run_id + '/results')).json();
  assert.deepEqual(results.map(row => row.case_id), [id]);
  assert.equal(results[0].data.execution.answer, days + ' days. [1]');
  assert.ok(Math.abs(results[0].data.metrics.context_precision.value - 1) < 1e-9);
  await page.goto(origin + '/evaluations/reports');
  await visible(page, 'Completed');
  return run_id;
}

module.exports = async function versionJourney(context) {
  await require('./widget.cjs').createWidget(context);
  const hosts = [];
  try {
    for (let i = 0; i < 2; i++) hosts.push(await widgetHost(context));
    const [allowed, blocked] = hosts.map(host => 'http://127.0.0.1:' + host.address().port);
    await compare({...context, allowed, blocked});
  } finally {
    for (const host of hosts) host.close();
  }
};

async function compare(context) {
  const {page, origin, org, policy, dates, ask, visible, checkLayout, upload, selectTarget} = context;
  const api = page.request;
  const evaluations = org + '/evaluations';
  const quote = days => 'Returns are accepted within ' + days + ' days.';
  const reference = days => ({
    question: policy, reference_answer: quote(days), review_status: 'approved', evidence: [{text: quote(days)}],
  });
  await page.goto(origin + '/tools');
  const toggle = page.getByRole('switch', {name: 'Day count in draft chat'});
  assert.equal(await toggle.getAttribute('aria-checked'), 'false');
  await toggle.press('Enter');
  await page.getByRole('switch', {name: 'Day count in draft chat', checked: true}).waitFor();
  await page.goto(origin + '/chat');
  await ask(page, dates, /Seven days/);
  await page.waitForURL(origin + '/chat/*');
  const session = page.url();
  await page.goto(origin + '/knowledge');
  const first = await upload(page);
  await visible(page, 'Ready');
  await page.goto(session);
  await ask(page, policy, /30 days/);
  const settings = await (await api.get(evaluations + '/settings')).json();
  assert.equal((await api.patch(evaluations + '/settings', {data: {...settings, metrics: ['context_precision']}})).status(), 200);
  const approved = await api.post(evaluations + '/cases', {data: {document_id: first.document_id, ...reference(30)}});
  assert.equal(approved.status(), 201);
  await evaluate(context, first.document_id, (await approved.json()).id, 30);

  assert.equal((await api.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  for (const kind of ['web', 'api']) assert.equal((await api.patch(await channelUrl(api, org, kind), {data: {enabled: true}})).status(), 200);
  await require('./widget.cjs').configureWidget(context);
  assert.equal((await api.patch(org + '/assistant', {data: {
    show_sources: true,
  }})).status(), 200);
  const {key} = await (await api.post((await channelUrl(api, org, 'api')) + '/keys', {data: {name: 'fixture'}})).json();
  await visitorDoors(context, key, true);
  assert.equal((await api.patch(org + '/assistant', {data: {instructions: 'Use the revised policy'}})).status(), 200);
  assert.equal((await api.delete(org + '/documents/' + first.document_id)).status(), 204);
  const replacement = await api.post(org + '/ingest', {multipart: {
    file: {name: 'revised.md', mimeType: 'text/markdown', buffer: Buffer.from(quote(45))},
  }});
  assert.equal(replacement.status(), 202);
  const {document_id} = await replacement.json();
  await page.goto(origin + '/knowledge');
  await visible(page, 'Ready');
  await page.goto(session);
  await ask(page, policy, /45 days/);
  await selectTarget(page, 'Version 1');
  await ask(page, policy, /30 days/);
  await page.reload();
  await page.getByRole('combobox', {name: 'Answer from'}).getByText('Version 1').waitFor();
  await page.getByRole('log').getByText(/45 days/).waitFor();
  await checkLayout(page);
  const exchange = await visitorDoors(context, key, false);
  const rating = await api.post(origin + '/api/v1/responses/' + exchange + '/feedback', {
    headers: {Authorization: 'Bearer ' + key}, data: {value: 'up'},
  });
  assert.equal(rating.status(), 204);
  const promote = await api.post(org + '/visitors/' + exchange + '/promote', {
    data: {document_id, question: policy, reference_answer: quote(45)},
  });
  assert.equal(promote.status(), 200);
  const {promoted_case_id} = await promote.json();
  const pending = await (await api.get(evaluations + '/cases?review_status=pending')).json();
  assert.deepEqual(pending.items.map(row => row.id), [promoted_case_id]);
  assert.equal((await api.patch(evaluations + '/cases/' + promoted_case_id, {data: reference(45)})).status(), 200);
  const run = await evaluate(context, document_id, promoted_case_id, 45);

  const second = await api.post(origin + '/api/v1/orgs', {
    data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
  });
  assert.equal(second.status(), 201);
  const other = origin + '/api/v1/orgs/' + (await second.json()).id;
  for (const path of ['/sessions', '/documents', '/versions']) assert.deepEqual(await (await api.get(other + path)).json(), []);
  const tools = await (await api.get(other + '/tools')).json();
  assert.ok(tools.python_tools.every(item => !item.enabled));
  const foreign = ['/sessions/' + session.split('/').at(-1) + '/messages', '/evaluations/runs/' + run];
  for (const path of foreign) assert.equal((await api.get(other + path)).status(), 404);
  await page.goto(session);
  await page.getByRole('log').getByText(/45 days/).waitFor();
  await versionsPage(context);
}

// Rename and Save as new version from the Versions table: a version's name and note change, and a saved version
// shares the snapshot of the one it came from.
async function versionsPage({page, origin, org, visible, press, checkLayout}) {
  const row = name => page.getByRole('row').filter({hasText: name});
  const open = async (name, item) => {
    await page.getByRole('button', {name: 'Actions for ' + name}).click();
    await page.getByRole('menuitem', {name: item}).click();
  };
  await page.goto(origin + '/versions');
  await visible(page, 'All versions');
  await open('Version 1 (#1)', 'Rename');
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Version name').fill('Policy v1');
  await dialog.getByLabel('Note').fill('Thirty days');
  await press(dialog, 'Save');
  await row('Policy v1').getByText('Thirty days').waitFor();
  await open('Policy v1 (#1)', 'Save as new version');
  dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByLabel('Embedding model').getAttribute('readonly') !== null, true);
  await dialog.getByLabel('Version name').fill('Short answers');
  await dialog.getByRole('spinbutton', {name: 'Passages', exact: true}).fill('2');
  const summary = dialog.getByRole('region', {name: 'Publication summary'});
  await summary.getByText(/Knowledge from Policy v1/).waitFor();
  await summary.getByText(/2 passages per search/).waitFor();
  const saved = page.waitForResponse(r => r.url() === org + '/versions' && r.request().method() === 'POST');
  await press(dialog, 'Save as new version');
  const created = await (await saved).json();
  assert.equal(created.snapshot, 1);
  assert.equal(created.settings.top_k, 2);
  await row('Short answers').getByText('Knowledge from #1').waitFor();
  await checkLayout(page);
  const all = await (await page.request.get(org + '/versions')).json();
  assert.deepEqual(all.map(item => item.name), ['Short answers', 'Policy v1']);

  // The version's page: another choice of tools changes this version, and no new one is made.
  await page.getByRole('link', {name: 'Policy v1', exact: true}).click();
  await page.waitForURL(origin + '/versions/1');
  const save = page.getByRole('button', {name: 'Save', exact: true});
  const knowledge = page.getByRole('button', {name: 'Remove Knowledge', exact: true});
  await page.getByRole('heading', {name: 'Policy v1', exact: true}).waitFor();
  await knowledge.waitFor();
  assert.equal(await save.count(), 0);
  await knowledge.click();
  await checkLayout(page);
  const versions = async () => (await (await page.request.get(org + '/versions')).json()).map(item => [item.name, item.tools.knowledge]);
  await save.click();
  await save.waitFor({state: 'detached'});
  assert.equal(page.url(), origin + '/versions/1');
  assert.deepEqual(await versions(), [['Short answers', true], ['Policy v1', false]]);
  await page.reload();
  await visible(page, 'No tools');
  await press(page, 'Add tool');
  await dialog.getByRole('checkbox', {name: 'Knowledge'}).press('Space');
  await press(dialog, 'Add tool');
  await knowledge.waitFor();
  await save.click();
  await save.waitFor({state: 'detached'});
  assert.deepEqual(await versions(), [['Short answers', true], ['Policy v1', true]]);
  await page.goto(origin + '/versions/99');
  await visible(page, 'Version not found');
}

module.exports.widgetHost = widgetHost;
