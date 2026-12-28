const assert = require('node:assert/strict');

module.exports = async function dashboard({page, origin, width, journey, password, press, visible, setup, checkLayout}) {
  const requests = [];
  const api = origin + '/api/v1';
  const empty = 'No exchanges in available history';
  const metric = (label, value) => visible(page.getByRole('group', {name: label, exact: true}), value);
  async function live(count) {
    if (!count) return visible(page, 'No channels are on.');
    const list = page.getByRole('list', {name: 'Live channels'}).getByRole('listitem');
    await list.first().waitFor();
    assert.equal(await list.count(), count);
  }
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

  async function account() {
    if (width === 360) await press(page, 'Open navigation');
    const trigger = page.getByRole('button', {name: 'Account menu'});
    await trigger.waitFor();
    const box = await trigger.boundingBox();
    assert.ok(box.y + box.height > page.viewportSize().height - 60, 'The account menu sits at the bottom of the sidebar');
    await press(page, 'Account menu');
  }

  async function logout() {
    await account();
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
    const chart = page.getByRole('group', {name: 'Exchanges by day'});
    await chart.waitFor();
    assert.equal(await page.locator('main summary, main table').count(), 0);
    const rows = await chart.getByRole('button').evaluateAll(items => items.map(button => button.getAttribute('aria-label')));
    assert.equal(rows.length, days);
    await checkLayout(page);
    return rows;
  }

  if (journey === 'E1-A') {
    await setup(page);
    const [org] = await (await page.request.get(api + '/orgs')).json();
    const members = api + '/orgs/' + org.id + '/members';
    const former = await (await page.request.post(members, {data: {email: 'former@example.org', password}})).json();
    assert.equal((await page.request.delete(members + '/' + former.user_id)).status(), 204);
    await account();
    await page.getByRole('menuitem', {name: 'My account'}).press('Enter');
    await page.waitForURL(origin + '/account');
    await logout();
    await page.goto(origin);
    await login();
    await page.waitForURL(origin + '/dashboard');
    await visible(page, empty);
    await page.getByRole('link', {name: 'Manage sources'}).press('Enter');
    await page.waitForURL(origin + '/knowledge');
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
    await page.waitForURL(origin + '/knowledge');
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
    await metric('Feedback', 'No ratings yet');
    const rows = await values(7);
    assert.match(rows[0], /Unavailable/);
    assert.match(rows.at(-1), /Partial day, 0 exchanges, Answered 0/);
    await switchOrganization();
    await metric('Conversations', '1,000');
    await period(30);
    await metric('Conversations', '1,000');
    const long = await values(30);
    assert.equal(long.filter(row => row.includes('Unavailable')).length, 28);
    assert.match(long.at(-1), /Answered 1000/);
    assert.deepEqual(requests, ['7', '7', '7', '30']);
    return;
  }

  await metric('Conversations', '2');
  await visible(page, '3 completed exchanges');
  await metric('Unanswered questions', '1');
  await metric('Feedback', '1 helpful · 1 not helpful');
  const [org] = await (await page.request.get(api + '/orgs')).json();
  if (journey === 'E1-B') {
    await live(1);
    await visible(page.getByRole('list', {name: 'Live channels'}), 'Version 1');
    const recent = page.getByRole('list', {name: 'Recent conversations'});
    await recent.getByRole('listitem').first().waitFor();
    assert.equal(await recent.getByText('foreign-marker').count(), 0);
    const chart = page.getByRole('group', {name: 'Exchanges by day'});
    const selected = chart.getByRole('button', {pressed: true});
    const outcomes = page.getByRole('group', {name: 'Reply status'});
    assert.deepEqual(await outcomes.locator('dd').allTextContents(), ['1', '1', '1']);
    assert.match(await selected.getAttribute('aria-label'), /Partial day, 2 exchanges, Answered 0, Conversational 1, Unanswered 1/);
    await selected.press('ArrowLeft');
    assert.match(await selected.getAttribute('aria-label'), /Dec 15, 2026 UTC, Full day, 1 exchange, Answered 1/);
    assert.ok(await selected.evaluate(el => el.matches(':focus-visible')));
    const zero = chart.getByRole('button').first();
    if (width === 360) await zero.tap();
    else {
      await zero.hover();
      await visible(chart, 'Thu, Dec 10');
      await zero.click();
    }
    assert.match(await selected.getAttribute('aria-label'), /Full day, 0 exchanges/);
    await selected.press('End');
    await visible(chart, 'So far');
    const rows = await values(7);
    assert.match(rows.at(-2), /Dec 15, 2026 UTC, Full day, 1 exchange, Answered 1, Conversational 0, Unanswered 0/);
    assert.match(rows.at(-1), /Dec 16, 2026 UTC, Partial day, 2 exchanges, Answered 0, Conversational 1, Unanswered 1/);
    await period(30);
    await metric('Conversations', '3');
    await visible(page, '4 completed exchanges');
    await selected.press('Home');
    assert.match(await selected.getAttribute('aria-label'), /Unavailable, Outside retained history/);
    assert.doesNotMatch(await selected.getAttribute('aria-label'), /0 exchanges|Answered 0/);
    await visible(chart, 'Outside retained history');
    await selected.press('End');
    await checkLayout(page);
    assert.equal((await values(30)).filter(row => row.includes('Unavailable')).length, 15);
    await period(7);
    await metric('Conversations', '2');
    const visitor = await page.context().browser().newContext();
    try {
      const channels = await (await page.request.get(api + '/orgs/' + org.id + '/channels')).json();
      const web = channels.find(item => item.kind === 'web').id;
      const vote = await visitor.request.post(api + '/public/channels/' + web + '/answers/' + org.id + 'miss/feedback', {data: {value: 'up'}});
      assert.equal(vote.status(), 204);
    } finally {
      await visitor.close();
    }
    await page.reload();
    await metric('Feedback', '2 helpful · 0 not helpful');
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
  await live(0);
  await metric('Conversations', '0');
  await finish();
  await live(0);
  assert.deepEqual(requests, ['7', '30', '7']);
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
