const assert = require('node:assert/strict');

module.exports = async function dashboard({page, origin, width, journey, password, press, visible, setup, checkLayout}) {
  const requests = [];
  const api = origin + '/api/v1';
  const empty = 'No visitor activity in this period';
  const metric = (label, value) => visible(page.getByRole('group', {name: label, exact: true}), value);
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/dashboard') && url.pathname.startsWith('/api/')) requests.push(url.searchParams.get('days'));
  });

  async function login(email = 'owner@example.org') {
    await page.waitForURL(origin + '/login');
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[autocomplete=current-password]').fill(password);
    await press(page, 'Sign in');
  }

  async function logout() {
    await press(page, 'Account menu');
    await page.getByRole('menuitem', {name: 'Sign out'}).press('Enter');
    await page.waitForURL(origin + '/login');
  }

  async function switchOrganization() {
    if (width === 360) await press(page, 'Open navigation');
    await press(page, 'Organization: Workspace A');
    await page.getByRole('menuitem', {name: 'Workspace B'}).press('Enter');
  }

  async function period(days) {
    const radio = page.getByRole('radio', {checked: true});
    await radio.press(days === 30 ? 'ArrowRight' : 'ArrowLeft');
    await page.getByRole('radio', {checked: true, name: days + ' days'}).waitFor();
  }

  async function values(days) {
    const summary = page.locator('summary', {hasText: 'Daily values'});
    await summary.press('Enter');
    assert.ok(await summary.evaluate(el => el.matches(':focus-visible')));
    const table = page.getByRole('table', {name: 'Daily exchanges in UTC'});
    await table.waitFor();
    await checkLayout(page);
    const rows = await table.locator('tbody tr').evaluateAll(items => items.map(row => [...row.cells].map(cell => cell.textContent)));
    assert.equal(rows.length, days);
    await summary.press('Enter');
    return rows;
  }

  if (journey === 'E1-A') {
    await setup(page);
    const [org] = await (await page.request.get(api + '/orgs')).json();
    const members = api + '/orgs/' + org.id + '/members';
    const former = await (await page.request.post(members, {data: {email: 'former@example.org', password}})).json();
    assert.equal((await page.request.delete(members + '/' + former.user_id)).status(), 204);
    await logout();
    await page.goto(origin);
    await login();
    await page.waitForURL(origin + '/dashboard');
    await visible(page, empty);
    await page.getByRole('link', {name: 'Manage sources'}).press('Enter');
    await page.waitForURL(origin + '/ingestion');
    await visible(page, 'No sources yet');
    if (width === 360) {
      await press(page, 'Open navigation');
      await page.getByRole('link', {name: 'Dashboard'}).press('Enter');
    } else {
      await page.getByRole('link', {name: 'AskBase'}).press('Enter');
    }
    await page.waitForURL(origin + '/dashboard');
    await visible(page, empty);
    await page.goBack();
    await page.waitForURL(origin + '/ingestion');
    await visible(page, 'No sources yet');
    await logout();
    const deep = origin + '/evaluations/questions?status=approved#review';
    await page.goto(deep);
    await login();
    await page.waitForURL(deep);
    // Wait for the protected query to complete before revoking its session.
    await visible(page, 'No questions match');
    await logout();
    await page.goto(origin);
    await login('former@example.org');
    await page.waitForURL(origin + '/organizations/new');
    await page.getByLabel('Organization name').fill('Workspace B');
    await press(page, 'Continue');
    await page.getByLabel(/API key/).fill('test-only');
    await press(page, 'Continue');
    await press(page, 'Create organization');
    await page.waitForURL(origin + '/dashboard');
    await visible(page, empty);
    assert.deepEqual(requests, ['7', '7', '7', '7']);
    return;
  }

  if (journey === 'E1-D') {
    await page.route('**/api/v1/orgs/*/dashboard?*', route => route.fulfill({status: 200, body: '<html>private-marker</html>'}), {times: 1});
  }
  await page.goto(origin);
  await login();
  await page.waitForURL(origin + '/dashboard');
  if (journey === 'E1-D') {
    await visible(page, 'Could not load dashboard');
    await press(page, 'Try again');
    await visible(page, empty);
    await metric('Feedback', 'Unrated');
    const rows = await values(7);
    assert.equal(rows[0][1], 'unavailable');
    assert.equal(rows.at(-1)[2], '0');
    await switchOrganization();
    await metric('Active conversations', '1000');
    await period(30);
    await metric('Active conversations', '1000');
    const long = await values(30);
    assert.equal(long.filter(row => row[1] === 'unavailable').length, 28);
    assert.equal(long.at(-1)[2], '1000');
    assert.deepEqual(requests, ['7', '7', '7', '30']);
    return;
  }

  await metric('Active conversations', '2');
  await visible(page, '3 completed exchanges');
  await metric('Unanswered questions', '1');
  await metric('Feedback', '1 up · 1 down');
  const [org] = await (await page.request.get(api + '/orgs')).json();
  if (journey === 'E1-B') {
    await metric('Live release', 'r1');
    await visible(page, 'Sharing on');
    const rows = await values(7);
    assert.deepEqual(rows.at(-2), ['2026-12-15', 'full', '1', '0', '0']);
    assert.deepEqual(rows.at(-1), ['2026-12-16', 'partial', '0', '1', '1']);
    await period(30);
    await metric('Active conversations', '3');
    await visible(page, '4 completed exchanges');
    assert.equal((await values(30)).filter(row => row[1] === 'unavailable').length, 15);
    await period(7);
    await metric('Active conversations', '2');
    const visitor = await page.context().browser().newContext();
    try {
      const vote = await visitor.request.post(api + '/public/assistants/' + org.id + '/answers/' + org.id + 'miss/feedback', {data: {value: 'up'}});
      assert.equal(vote.status(), 204);
    } finally {
      await visitor.close();
    }
    await page.reload();
    await metric('Feedback', '2 up · 0 down');
    assert.deepEqual(requests, ['7', '30', '7', '7']);
    return;
  }

  const delayed = Promise.withResolvers();
  await page.route(api + '/orgs/' + org.id + '/dashboard?days=30', async route => {
    const response = await route.fetch();
    assert.equal((await response.json()).completed, 4);
    delayed.resolve(() => route.fulfill({response}));
  });
  await period(30);
  const finish = await delayed.promise;
  await page.getByRole('status', {name: 'Loading dashboard'}).waitFor();
  assert.equal(await page.getByText('3 completed exchanges').count(), 0);
  await switchOrganization();
  await visible(page, 'Could not check the live release');
  await metric('Active conversations', '0');
  await finish();
  await press(page, 'Try again');
  await metric('Live release', 'No release');
  await metric('Active conversations', '0');
  assert.deepEqual(requests, ['7', '30', '7', '7']);
  const outsider = await page.context().browser().newContext();
  try {
    const signed = await outsider.request.post(api + '/auth/login', {data: {email: 'outsider@example.org', password}});
    assert.equal(signed.status(), 200);
    const denied = await outsider.request.get(api + '/orgs/' + org.id + '/dashboard');
    assert.equal(denied.status(), 404);
    assert.ok(!(await denied.text()).includes('completed'));
  } finally {
    await outsider.close();
  }
};
