const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');
const checkDrawer = require('./drawer.cjs');
const checkModal = require('./modal.cjs');
const {chromium} = require('playwright');
const [origin, journey, size, model] = process.argv.slice(2);
const width = Number(size);
const password = 'synthetic browser fixture';
const button = (root, name) => root.getByRole('button', {name, exact: true});
async function press(root, name) {
  const target = button(root, name);
  await target.click({trial: true});
  await target.press('Enter');
}
const visible = (root, value) => root.getByText(value, {exact: true}).first().waitFor();

async function setup(page, entry = '') {
  await page.goto(origin + entry);
  await page.getByLabel('Your name').fill('Fixture Owner');
  await page.getByLabel('Email').fill('owner@example.org');
  await page.locator('input[autocomplete="new-password"]').fill(password);
  await press(page, 'Continue');
  await page.getByLabel('Organization name').fill('Workspace A');
  await press(page, 'Continue');
  await page.getByLabel(/API key/).fill('test-only');
  await press(page, 'Continue');
  const registration = page.waitForResponse(r => r.url().endsWith('/auth/register'));
  await press(page, 'Set up AskBase');
  assert.equal((await registration).status(), 201);
  await page.waitForURL(origin + (entry || '/dashboard'));
  await visible(page, entry ? 'No sources yet' : 'No exchanges in available history');
}

async function upload(page) {
  await button(page, 'Add source').first().press('Enter');
  await page.locator('input[type=file]').setInputFiles({
    name: 'policy.md', mimeType: 'text/markdown', buffer: Buffer.from('Returns are accepted within 30 days.'),
  });
  await press(page, 'Continue');
  const accepted = page.waitForResponse(r => r.url().endsWith('/ingest') && r.status() === 202);
  await press(page, 'Add sources');
  return (await accepted).json();
}

async function evaluate(page) {
  await visible(page, 'Ready');
  await press(page, 'Actions for policy.md');
  await page.getByRole('menuitem', {name: 'Delete document'}).press('Enter');
  await checkModal(page);
  await press(page.getByRole('dialog'), 'Cancel');
  await page.goto(origin + '/tools');
  const toggle = page.getByRole('switch', {name: 'Knowledge retrieval in draft chat'});
  for (const enabled of [false, true]) {
    const saved = page.waitForResponse(r => r.url().endsWith('/tools/switch') && r.status() === 204);
    await toggle.press('Enter');
    await saved;
    await page.reload();
    assert.equal(await toggle.getAttribute('aria-checked'), String(enabled));
  }
  await page.goto(origin + '/chat');
  await page.getByPlaceholder('Ask a question…').fill('How long are returns accepted?');
  await press(page, 'Send question');
  await page.getByText(/30 days/).first().waitFor();
  await page.reload();
  await page.getByText(/30 days/).first().waitFor();
  if (width === 360) await press(page, 'Conversations');
  await page.getByRole('button', {name: /^Delete “/}).press('Enter');
  const confirmation = page.getByRole('dialog', {name: 'Delete this conversation?'});
  await checkModal(page, confirmation);
  await press(confirmation, 'Cancel');
  await confirmation.waitFor({state: 'hidden'});
  if (width === 360) await press(page.getByRole('dialog'), 'Close');
  const [tenant] = await (await page.request.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + tenant.id;
  for (const number of [1, 2]) {
    const version = await page.request.post(org + '/versions', {data: {name: 'Version ' + number}});
    assert.equal(version.status(), 201);
    assert.equal((await version.json()).number, number);
  }
  for (const kind of ['web', 'api']) assert.equal((await page.request.patch(await channelUrl(page.request, org, kind), {data: {enabled: true}})).status(), 200);
  const visitor = await page.context().browser().newContext();
  try {
    const url = origin + '/api/v1/public/channels/' + (await channelUrl(page.request, org, 'web')).split('/').at(-1);
    const reply = await visitor.request.post(url + '/chat', {data: {question: 'How long are returns accepted?'}});
    assert.equal(reply.status(), 200);
    const frames = (await reply.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
    assert.equal(frames.at(-1).type, 'run.completed');
    const [answer, meta] = frames.at(-1).content;
    assert.match(answer.text, /30 days/);
    assert.equal(meta.data.version, 2);
    const rating = await visitor.request.post(url + '/answers/' + meta.data.id + '/feedback', {data: {value: 'up'}});
    assert.equal(rating.status(), 204);
  } finally {
    await visitor.close();
  }
  // Open the drawer while its documents are still loading.
  const documents = url => url.href.split('?')[0] === org + '/documents';
  const versionList = Promise.withResolvers();
  await page.route(documents, async route => {
    await versionList.promise;
    await route.continue();
  });
  await page.goto(origin + '/evaluations/questions');
  await press(page, 'Add question');
  await page.getByRole('dialog', {name: 'Add a question'}).waitFor();
  versionList.resolve();
  await page.unroute(documents);
  const editor = page.getByRole('region', {name: 'New question'});
  await editor.getByRole('combobox').press('Enter');
  await page.getByRole('option', {name: 'Greeting'}).press('Enter');
  await editor.getByLabel('Question', {exact: true}).fill('Hello');
  await press(editor, 'Save and approve');
  await editor.waitFor({state: 'hidden'});
  await visible(page, 'Hello');
  const dialog = page.getByRole('dialog');
  await press(page, 'Hello');
  const question = page.getByRole('dialog', {name: 'Question', exact: true});
  await press(question, 'Delete question');
  const remove = page.getByRole('dialog', {name: 'Delete this question?'});
  await checkModal(page, remove);
  await press(remove, 'Cancel');
  await press(question, 'Close');
  await press(page, 'Generate questions');
  await checkDrawer(page);
  await press(dialog, 'Next');
  const count = dialog.getByLabel(/Number of questions/);
  assert.equal(await count.inputValue(), '1');
  await dialog.getByRole('link', {name: /pricing/}).waitFor();
  await count.fill('3');
  await press(dialog, 'Back');
  await press(dialog, 'Next');
  assert.equal(await count.inputValue(), '3');
  await press(dialog, 'Back');
  await press(dialog, 'Cancel');
  await press(page, 'Run evaluation');
  await checkDrawer(page);
  const queued = page.waitForResponse(r => r.url().endsWith('/evaluations/runs') && r.status() === 202);
  await press(page.getByRole('dialog'), 'Run evaluation');
  await queued;
  await page.goto(origin + '/jobs');
  await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(1).waitFor();
  await page.reload();
  await page.getByRole('table', {name: 'Background jobs'}).getByText('Completed', {exact: true}).nth(1).waitFor();
  await page.goto(origin + '/evaluations/reports');
  await visible(page, 'Completed');
  await page.reload();
  await visible(page, 'Completed');
  await page.getByRole('button', {name: /^Actions for the report/}).press('Enter');
  await page.getByRole('menuitem', {name: 'Delete report'}).press('Enter');
  await checkModal(page);
  await press(dialog, 'Cancel');
  await page.goto(origin + '/visitors?view=messages');
  await page.getByRole('link', {name: 'How long are returns accepted?', exact: true}).click();
  await press(page, 'Use as a test');
  const source = dialog.getByRole('combobox', {name: 'Document', exact: true});
  const expected = dialog.getByRole('combobox', {name: 'Expected result'});
  const submit = dialog.getByRole('button', {name: 'Add to evaluation questions'});
  assert.match(await source.innerText(), /Choose a document/);
  assert.ok(await expected.isDisabled());
  await source.press('Enter');
  await page.getByRole('option', {name: 'policy.md'}).press('Enter');
  assert.match(await expected.innerText(), /Choose what should happen/);
  await dialog.getByLabel('Question', {exact: true}).fill('Does a gift qualify?');
  await expected.press('Enter');
  await page.getByRole('option', {name: 'The documents do not answer it'}).press('Enter');
  assert.ok(await submit.isDisabled());
  await dialog.getByLabel('Reference answer').fill('Explain that the policy does not cover gifts.');
  await submit.press('Enter');
  await visible(page, 'Test added');
}


async function accessFixture(page, org) {
  const owner = page.request;
  const add = async name => {
    const response = await owner.post(org + '/members', {data: {email: name + '@example.org', password}});
    assert.equal(response.status(), 201);
    return (await response.json()).user_id;
  };
  const admin = await add('admin');
  assert.equal((await owner.patch(org + '/members/' + admin, {data: {role: 'admin'}})).status(), 204);
  await add('member');
  const outsider = await add('outsider');
  const former = await add('former');
  assert.equal((await owner.delete(org + '/members/' + former)).status(), 204);
  const removed = await page.context().browser().newContext();
  try {
    const login = await removed.request.post(origin + '/api/v1/auth/login', {data: {email: 'former@example.org', password}});
    assert.equal(login.status(), 200);
    assert.deepEqual(await (await removed.request.get(origin + '/api/v1/orgs')).json(), []);
    assert.equal((await removed.request.get(org + '/jobs')).status(), 404);
  } finally {
    await removed.close();
  }
  const other = await page.context().browser().newContext();
  try {
    const login = await other.request.post(origin + '/api/v1/auth/login', {data: {email: 'outsider@example.org', password}});
    assert.equal(login.status(), 200);
    const created = await other.request.post(origin + '/api/v1/orgs', {
      data: {name: 'Workspace B', settings: {provider: 'openai', api_key: 'test-only', chat_model: 'openai/gpt-5-mini'}},
    });
    assert.equal(created.status(), 201);
    const base = origin + '/api/v1/orgs/' + (await created.json()).id;
    const shared = await other.request.post(base + '/members', {data: {email: 'member@example.org'}});
    assert.equal(shared.status(), 201);
    assert.equal((await owner.delete(org + '/members/' + outsider)).status(), 204);
    assert.equal((await other.request.get(base + '/jobs')).status(), 200);
    return other;
  } catch (error) {
    await other.close();
    throw error;
  }
}

// After verifying the real job, control the read transport to delay a refresh
// beyond one polling period and return its stale result after a newer response.
async function delayedJobs(page, org, fixture) {
  const table = page.getByRole('table', {name: 'Background jobs'});
  let reads = 0;
  const match = url => url.href.startsWith(org + '/jobs?');
  const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const nextFrame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  const delayed = Promise.withResolvers();
  await page.route(match, route => {
    reads++;
    if (reads === 1) return route.fulfill({json: [{...fixture, status: 'running', error: null, finished_at: null}]});
    if (reads === 2) return delayed.resolve(route);
    return route.continue();
  });
  await refresh();
  await visible(page, 'Running');
  await page.clock.fastForward(3500);
  const slow = await delayed.promise;
  await page.clock.fastForward(3500);
  await nextFrame();
  assert.equal(reads, 2, 'a slow poll must not be replaced by its own interval');
  await refresh();
  await visible(table, 'Completed');
  await slow.fulfill({json: [fixture]});
  await nextFrame();
  assert.equal(reads, 3);
  await visible(table, 'Completed');
  await page.unroute(match);
}

async function retryUpload(page, jobId) {
  const [tenant] = await (await page.request.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + tenant.id;
  await page.clock.install();
  const table = page.getByRole('table', {name: 'Background jobs'});
  await page.goto(origin + '/jobs');
  await visible(table, 'Failed');
  await page.reload();
  await visible(table, 'Failed');
  const jobs = await (await page.request.get(org + '/jobs')).json();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].id, jobId);
  assert.match(jobs[0].error, /embedding provider rejected the API key/);
  assert.doesNotMatch(jobs[0].error, /private-provider-sentinel|AuthenticationError/);
  const other = await accessFixture(page, org);
  try {
    for (const response of [await other.request.get(org + '/jobs'), await other.request.post(org + '/jobs/' + jobId + '/retry')]) {
      assert.equal(response.status(), 404);
      assert.ok(!(await response.text()).includes('policy.md'));
    }
  } finally {
    await other.close();
  }
  // Simulate a gateway replacing a retry response. No second POST until the user acts.
  let submissions = 0;
  await page.route(org + '/jobs/' + jobId + '/retry', route => {
    submissions++;
    return route.fulfill({status: 200, contentType: 'text/html', body: '<html>private-marker</html>'});
  }, {times: 1});
  await press(page, 'Retry');
  await visible(page, 'Could not retry job');
  assert.equal(submissions, 1);
  assert.doesNotMatch(await page.locator('body').innerText(), /private-marker|Job queued for retry/);
  await press(page, 'Retry');
  await visible(table, 'Completed');
  assert.equal(await page.getByText('Could not retry job').count(), 0);
  let polls = 0;
  page.on('request', request => {
    if (request.url().startsWith(org + '/jobs?')) polls++;
  });
  await page.clock.fastForward(10000);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  assert.equal(polls, 0);
  await delayedJobs(page, org, jobs[0]);
  await page.goto(origin + '/knowledge');
  await visible(page, 'Ready');
}

async function send(page, question) {
  await page.getByPlaceholder('Ask a question…').fill(question);
  const response = page.waitForResponse(r => r.url().endsWith('/chat'));
  await press(page, 'Send question');
  const result = await response;
  assert.equal(result.status(), 200);
  if (question === 'Reject this request') {
    const alert = page.getByRole('alert');
    await alert.waitFor();
    assert.equal(await alert.count(), 1);
    const message = await alert.innerText();
    assert.doesNotMatch(message, /private-provider-sentinel|AuthenticationError/);
    return message;
  }
  await page.getByText(/30 days/).first().waitFor();
}

async function sessionRecovery(page) {
  await visible(page, 'Ready');
  await page.goto(origin + '/settings#indexing');
  const overlap = page.getByLabel('Chunk overlap', {exact: true});
  const size = page.getByLabel('Chunk size', {exact: true});
  await size.fill('900');
  await overlap.fill('900');
  await press(page, 'Save settings');
  await visible(page, 'Overlap must be smaller than the chunk size.');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-invalid') === 'true');
  assert.ok(await overlap.evaluate(input => input === document.activeElement && input.matches(':focus-visible')));
  assert.equal(await size.inputValue(), '900');
  await overlap.fill('150');
  assert.equal(await overlap.getAttribute('aria-invalid'), null);
  await press(page, 'Discard changes');
  await page.goto(origin + '/chat');
  assert.match(await send(page, 'Reject this request'), /provider rejected the API key/);
  assert.equal((await page.request.get(origin + '/api/v1/auth/me')).status(), 200);
  assert.equal((await page.request.post(origin + '/api/v1/auth/logout')).status(), 204);
  await page.goto(origin + '/chat');
  await page.waitForURL(origin + '/login');
  await page.locator('input[type=email]').fill('owner@example.org');
  await page.locator('input[autocomplete=current-password]').fill(password);
  await press(page, 'Sign in');
  await page.waitForURL(origin + '/chat');
  await send(page, 'How long are returns accepted?');
}

async function streamRecovery(page, failures, requests) {
  await visible(page, 'Ready');
  const [tenant] = await (await page.request.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + tenant.id;
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  for (const kind of ['web', 'api']) assert.equal((await page.request.patch(await channelUrl(page.request, org, kind), {data: {enabled: true}})).status(), 200);
  await page.goto(origin + '/chat');
  assert.match(await send(page, 'Reject this request'), /provider rejected the API key/);
  assert.deepEqual(await (await page.request.get(org + '/sessions')).json(), []);
  const invalid = await page.request.post(org + '/chat', {data: {question: ''}});
  assert.equal(invalid.status(), 422);
  assert.deepEqual((await invalid.json()).detail[0].loc, ['body', 'question']);
  const key = await (await page.request.post((await channelUrl(page.request, org, 'api')) + '/keys', {data: {name: 'fixture'}})).json();
  const rejected = await page.request.post(origin + '/api/v1/responses', {
    headers: {Authorization: 'Bearer ' + key.key}, data: {question: 'Reject this request'},
  });
  assert.equal(rejected.status(), 502);
  assert.equal((await rejected.json()).detail, 'The assistant could not answer. Try again.');
  const visitor = await page.context().browser().newPage({viewport: page.viewportSize()});
  try {
    await observe(visitor, failures, requests);
    await visitor.goto(origin + '/a/' + (await channelUrl(page.request, org, 'web')).split('/').at(-1));
    assert.equal(await send(visitor, 'Reject this request'), 'The assistant could not answer. Try again.');
    assert.equal((await (await page.request.get(org + '/visitors')).json()).total, 0);
    await send(visitor, 'How long are returns accepted?');
    await checkLayout(visitor);
  } finally {
    await visitor.close();
  }
  await send(page, 'How long are returns accepted?');
}

async function checkLayout(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.doesNotMatch(await page.locator('body').innerText(), /private-provider-sentinel|AuthenticationError|undefined|NaN|\[object Object\]/);
}

async function observe(page, failures, requests) {
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => failures.push(error.name));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const status = message.text().match(/status of (\d{3})/)?.[1];
    failures.push(status ? 'console HTTP ' + status : 'console error');
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const key = new URL(response.url()).pathname.replace(/[a-f0-9-]{32,}/g, ':id');
    console.log('HTTP', response.status(), key);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      failures.push('unexpected origin');
      return route.abort();
    }
    if (url.pathname.startsWith('/api/')) {
      const key = route.request().method() + ' ' + url.pathname.replace(/[a-f0-9-]{32,}/g, ':id');
      requests[key] = (requests[key] ?? 0) + 1;
    }
    return route.continue();
  });
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({viewport: {width, height: width === 360 ? 800 : 900}, hasTouch: width === 360 && ['E1-B', 'E2-C', 'E4-D'].includes(journey)});
  const failures = [];
  const requests = {};
  await observe(page, failures, requests);
  try {
    if (journey === 'E7-setup') {
      await require('./providers.cjs')({page, origin, press, setup, checkLayout});
    } else if (journey === 'E6-B') {
      await require('./roles.cjs')({page, origin, press, setup, checkLayout, failures});
    } else if (journey.startsWith('E5-')) {
      await require('./usage.cjs')({page, origin, width, journey, password, press, visible, setup, checkLayout, upload, failures});
    } else if (journey.startsWith('E4-')) {
      await require('./chat.cjs')({
        page, origin, journey, password, press, visible, setup, checkLayout, upload, send, failures, requests, observe, model,
      });
    } else if (journey.startsWith('E3-')) {
      await require('./assistant.cjs')({
        page, origin, width, journey, password, press, visible, setup, checkLayout, accessFixture, upload, send, failures, requests, observe, model,
      });
    } else if (journey.startsWith('E2-')) {
      await require('./knowledge.cjs')({page, origin, width, journey, password, press, visible, setup, checkLayout});
    } else if (journey.startsWith('E1-')) {
      await require('./dashboard.cjs')({page, origin, width, journey, password, press, visible, setup, checkLayout});
    } else {
      await setup(page);
      await page.getByRole('link', {name: 'Manage sources'}).press('Enter');
      await visible(page, 'No sources yet');
      const uploadResult = await upload(page);
      if (journey === 'E0-A') await evaluate(page);
      else if (journey === 'E0-B') await sessionRecovery(page);
      else if (journey === 'E0-C') await streamRecovery(page, failures, requests);
      else await retryUpload(page, uploadResult.job_id);
    }
    await checkLayout(page);
    assert.deepEqual(failures, []);
  } finally {
    console.log(journey, width, requests, failures);
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
