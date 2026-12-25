const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');
const openTab = require('./tab.cjs');
const checkModal = require('./modal.cjs');

const NUMBER_ID = '106540352242922';
const ACCOUNT_ID = '102290129340398';
const TOKEN = 'EAAprivate-whatsapp-token-sentinel-one';
const SECRET = '0123456789abcdef0123456789abcdef';
const OTHER_SECRET = 'fedcba9876543210fedcba9876543210';
const AUTH = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';

// WhatsApp on the Channels page and a channel's own page. Through Meta: refuse a bad contact and an unknown token, connect,
// register with a PIN, watch the checklist while Meta calls, change the settings, turn on, replace the keys and remove.
// Through Twilio: connect its sandbox, whose address is pasted by hand. Local servers stand in for both.
module.exports = async function whatsapp({page, org, origin, press, visible, checkLayout, upload, failures}) {
  const button = (root, name) => root.getByRole('button', {name, exact: true});
  const row = async () => (await (await page.request.get(org + '/channels')).json()).find(item => item.kind === 'whatsapp');
  const secrets = new RegExp([TOKEN, SECRET, OTHER_SECRET, AUTH].join('|'));
  const toggle = page.getByRole('switch', {name: 'WhatsApp on'});
  const dialog = page.getByRole('dialog');
  const section = name => page.getByRole('region', {name, exact: true});
  const heading = name => page.getByRole('heading', {level: 1, name, exact: true});
  // At a narrow width a toast covers the switch, so wait until the toasts are gone before using it.
  const flip = async () => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toast]'), null, {timeout: 12000});
    await toggle.click();
  };
  const response = (method, path = '') => page.waitForResponse(r => r.url().startsWith(org + '/channels/') && r.url().endsWith(path) && r.request().method() === method);
  const save = async (name, method = 'PATCH') => {
    const saved = response(method);
    await press(section(name), 'Save changes');
    const result = (await saved).status();
    if (result === 200) await visible(section(name), 'Saved');
    return result;
  };
  const choose = async (provider) => {
    await press(page, 'Add channel');
    await press(dialog, /^WhatsApp/);
    await press(dialog, new RegExp('^' + provider));
    await visible(dialog, 'Before you start');
    await checkLayout(page);
    await press(dialog, 'Next');
  };

  // Enabling a channel needs a version.
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Version 1'}})).status(), 201);
  await page.goto(origin + '/channels');
  await heading('Channels').waitFor();

  // A contact is required and checked before anything is sent. An unknown token saves nothing and keeps what was typed.
  await choose('Meta');
  await dialog.getByLabel('Phone number ID', {exact: true}).fill(NUMBER_ID);
  await dialog.getByLabel('WhatsApp Business Account ID', {exact: true}).fill(ACCOUNT_ID);
  await dialog.getByLabel('Access token', {exact: true}).fill('EAAunknown-whatsapp-token-sentinel');
  await dialog.getByLabel('App secret', {exact: true}).fill(SECRET);
  await dialog.getByLabel('Allowed phone numbers', {exact: true}).fill('+1 650 555 1234');
  assert.equal(await button(dialog, 'Connect WhatsApp').isDisabled(), true);
  await dialog.getByLabel('Human contact', {exact: true}).fill('ask us');
  assert.equal(await button(dialog, 'Connect WhatsApp').isDisabled(), true);
  await dialog.getByLabel('Human contact', {exact: true}).fill('help@example.com');
  await checkLayout(page);
  const refused = response('POST');
  await press(dialog, 'Connect WhatsApp');
  assert.equal((await refused).status(), 502);
  await visible(dialog, 'WhatsApp was not connected');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  assert.equal(await row(), undefined);
  assert.equal(await dialog.getByLabel('Human contact', {exact: true}).inputValue(), 'help@example.com');

  await dialog.getByLabel('Access token', {exact: true}).fill(TOKEN);
  const connected = response('POST');
  await press(dialog, 'Connect WhatsApp');
  assert.equal((await connected).status(), 201);

  // The last step: a wrong PIN, the right one, then Meta's check of the address and a first message appear by themselves.
  const step = (root, label, state) => root.getByRole('listitem').filter({hasText: new RegExp(`^${label}\\s*${state}\\.`)}).waitFor();
  const progress = dialog.getByRole('list', {name: 'Connection progress'});
  await progress.waitFor();
  const created = await row();
  assert.deepEqual([created.status, created.registered, created.webhook_state], ['off', false, 'waiting']);
  assert.equal(await dialog.getByLabel('Callback URL', {exact: true}).inputValue(), created.webhook_url);
  assert.equal(await dialog.getByLabel('Verify token', {exact: true}).inputValue(), created.config.verify_token);
  await checkLayout(page);
  const register = async (pin) => {
    await dialog.getByLabel('Six-digit PIN', {exact: true}).fill(pin);
    const answered = response('POST', '/registration');
    await press(dialog, 'Register number');
    return (await answered).status();
  };
  assert.equal(await register('111111'), 502);
  await visible(dialog, 'This number already has a different PIN. Enter that one, or change it in WhatsApp Manager.');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  assert.equal(await register('246810'), 200);
  await dialog.getByLabel('Six-digit PIN', {exact: true}).waitFor({state: 'detached'});
  const webhook = origin + new URL(created.webhook_url).pathname;
  const params = {'hub.mode': 'subscribe', 'hub.challenge': '4242', 'hub.verify_token': created.config.verify_token};
  assert.equal((await page.request.get(webhook, {params: {...params, 'hub.verify_token': 'wrong'}})).status(), 403);
  const handshake = await page.request.get(webhook, {params});
  assert.deepEqual([handshake.status(), await handshake.text()], [200, '4242']);
  await step(progress, 'Address confirmed by Meta', 'Done');
  await step(progress, 'First message received', 'Waiting');
  const data = JSON.stringify({object: 'whatsapp_business_account', entry: [{id: ACCOUNT_ID, changes: [{field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: {display_phone_number: '15550783881', phone_number_id: NUMBER_ID},
    messages: [{from: '16505551234', id: 'wamid.1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: {body: 'Hello'}}],
  }}]}]});
  const sign = secret => ({'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', secret).update(data).digest('hex'), 'Content-Type': 'application/json'});
  assert.equal((await page.request.post(webhook, {data, headers: sign(OTHER_SECRET)})).status(), 401);
  assert.equal((await page.request.post(webhook, {data, headers: sign(SECRET)})).status(), 200);
  await step(progress, 'First message received', 'Done');
  await press(dialog, 'Done');

  // The channel's own page.
  await heading('WhatsApp').waitFor();
  assert.equal(new URL(page.url()).pathname, '/channels/' + created.id);
  await openTab(page, 'Connection');
  assert.equal(await section('Number').getByLabel('Chat link', {exact: true}).inputValue(), 'https://wa.me/15550783881');
  await visible(section('Messages from Meta'), 'Messages arrive.');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
  assert.doesNotMatch(JSON.stringify(await row()), secrets);
  await press(section('Connection test'), 'Test connection');
  await visible(section('Connection test'), 'Connected as Acme, +15550783881. Its messages come to this channel.');
  await checkLayout(page);

  // Each section saves on its own. The number the assistant answers is no way to reach a person.
  await openTab(page, 'Settings');
  await section('Human contact').getByLabel('Human contact', {exact: true}).fill('+1 555 078 3881');
  assert.equal(await button(section('Human contact'), 'Save changes').isDisabled(), true);
  await section('Human contact').getByLabel('Human contact', {exact: true}).fill('+1 650 555 0000');
  await section('Allowed people').getByLabel('Allowed phone numbers', {exact: true}).fill('');
  assert.equal(await save('Human contact'), 200);
  assert.deepEqual([(await row()).config.contact, (await row()).config.allowed_users], ['+16505550000', ['+16505551234']]);
  assert.equal(await save('Allowed people'), 200);
  await section('Daily limit').getByLabel('Answers in 24 hours', {exact: true}).fill('50');
  assert.equal(await save('Daily limit'), 200);
  const {config} = await row();
  assert.deepEqual([config.contact, config.allowed_users, config.daily_limit, config.verify_token], ['+16505550000', [], 50, created.config.verify_token]);

  const enabled = response('PATCH');
  await flip();
  assert.equal((await enabled).status(), 200);
  assert.equal((await row()).status, 'connected');
  const disabled = response('PATCH');
  await flip();
  assert.equal((await disabled).status(), 200);

  // A secret of another app is refused and the old keys stay. Good keys are saved, cleared and linked again.
  await openTab(page, 'Connection');
  const credentials = section('Credentials');
  await credentials.getByLabel('New access token', {exact: true}).fill(TOKEN);
  await credentials.getByLabel('New app secret', {exact: true}).fill(OTHER_SECRET);
  assert.equal(await save('Credentials', 'PUT'), 502);
  await visible(credentials, 'Changes were not saved');
  assert.deepEqual(failures.splice(0), ['console HTTP 502']);
  await credentials.getByLabel('New app secret', {exact: true}).fill(SECRET);
  assert.equal(await save('Credentials', 'PUT'), 200);
  assert.equal(await credentials.getByLabel('New access token', {exact: true}).inputValue(), '');
  await step(section('Messages from Meta'), 'First message received', 'Waiting');
  await press(section('Messages from Meta'), 'Connect to Meta');
  await checkModal(page, dialog);
  const linked = response('PUT', '/webhook');
  await press(dialog, 'Connect to Meta');
  assert.equal((await linked).status(), 200);
  await dialog.waitFor({state: 'detached'});
  await checkLayout(page);

  const remove = async () => {
    await press(page, 'Channel actions');
    await page.getByRole('menuitem', {name: 'Remove channel'}).press('Enter');
    const removed = response('DELETE');
    await press(dialog, 'Remove channel');
    assert.equal((await removed).status(), 204);
    await heading('Channels').waitFor();
    assert.equal(await row(), undefined);
  };
  await remove();

  // Twilio's sandbox: connected, with the address to paste, and no PIN.
  await choose('Twilio');
  await dialog.getByLabel('Account SID', {exact: true}).fill('AC' + 'a'.repeat(32));
  await dialog.getByLabel('Auth token', {exact: true}).fill(AUTH);
  await dialog.getByLabel('WhatsApp number', {exact: true}).fill('+1 415 523 8886');
  await dialog.getByLabel('Human contact', {exact: true}).fill('+1 650 555 0000');
  const sandbox = response('POST');
  await press(dialog, 'Connect WhatsApp');
  assert.equal((await sandbox).status(), 201);
  await visible(dialog, 'Twilio was not told where to send messages');
  assert.equal(await dialog.getByLabel('Address', {exact: true}).inputValue(), (await row()).webhook_url);
  assert.equal(await dialog.getByLabel('Six-digit PIN').count(), 0);
  await checkLayout(page);
  await press(dialog, 'Done');
  await heading('WhatsApp').waitFor();
  await openTab(page, 'Connection');
  await step(section('Messages from Twilio'), 'First message received', 'Waiting');
  assert.doesNotMatch(await page.locator('body').innerText(), secrets);
};
