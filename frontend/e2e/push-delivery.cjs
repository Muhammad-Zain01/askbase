const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');

// The journey runner points every adapter at local fixtures, in the API and in the worker.
module.exports = async function pushDelivery({page, org, origin, visible, checkLayout, upload}) {
  await upload(page);
  await visible(page, 'Ready');
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'Returns'}})).status(), 201);
  const connect = async (kind, data) => {
    const response = await page.request.post(org + '/channels/' + kind, {data});
    assert.equal(response.status(), 201);
    const {id} = await response.json();
    assert.equal((await page.request.patch(org + '/channels/' + id, {data: {enabled: true}})).status(), 200);
    return id;
  };
  const secret = 'local-signature';
  const slack = await connect('slack', {name: 'Team', bot_token: 'xoxb-journey-token', signing_secret: secret});
  const gmail = await connect('gmail', {name: 'Inbox', address: 'journey.bot@gmail.com', app_password: 'journeypasswordxx'});
  const telegram = await connect('telegram', {name: 'Bot', bot_token: '123456789:journey-telegram-token-first-aaaa'});
  const appSecret = '0123456789abcdef0123456789abcdef';
  const whatsapp = await connect('whatsapp', {
    provider: 'meta', name: 'Phone', phone_number_id: '106540352242922', account_id: '102290129340398', access_token: 'EAAprivate-whatsapp-token-sentinel-one',
    app_secret: appSecret, contact: 'help@example.com',
  });
  const question = 'How long are returns accepted?';
  const data = JSON.stringify({type: 'event_callback', event_id: 'Ev0001', event: {
    type: 'message', user: 'U01ALLOWED', channel_type: 'im', channel: 'D0001', ts: '1700000000.000100', text: question,
  }});
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret).update('v0:' + timestamp + ':' + data).digest('hex');
  for (let i = 0; i < 2; i++) {
    const response = await page.request.post(origin + '/api/v1/channels/' + slack + '/webhook', {data, headers: {
      'X-Slack-Request-Timestamp': timestamp, 'X-Slack-Signature': 'v0=' + signature, 'Content-Type': 'application/json',
    }});
    assert.equal(response.status(), 200);
  }
  const event = JSON.stringify({object: 'whatsapp_business_account', entry: [{id: '102290129340398', changes: [{field: 'messages', value: {
    messaging_product: 'whatsapp', metadata: {display_phone_number: '15550783881', phone_number_id: '106540352242922'},
    messages: [{from: '16505551234', from_user_id: 'US.13491208655302741918', id: 'wamid.1', timestamp, type: 'text', text: {body: question}}],
  }}]}]});
  for (let i = 0; i < 2; i++) {
    const response = await page.request.post(origin + '/api/v1/channels/' + whatsapp + '/webhook', {data: event, headers: {
      'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', appSecret).update(event).digest('hex'), 'Content-Type': 'application/json',
    }});
    assert.equal(response.status(), 200);
  }
  await page.goto(origin + '/visitors');
  const selector = page.getByRole('combobox', {name: 'Channel'});
  const rows = page.getByRole('link', {name: question, exact: true});
  await rows.nth(3).waitFor();
  for (const [id, name] of [[slack, 'Team'], [gmail, 'Inbox'], [telegram, 'Bot'], [whatsapp, 'Phone']]) {
    const response = page.waitForResponse(r => r.url().includes('/visitors/conversations?') && r.url().includes(id));
    await selector.press('Enter');
    await page.getByRole('option', {name: new RegExp('^' + name)}).click();
    assert.equal((await (await response).json()).total, 1);
    await rows.nth(1).waitFor({state: 'detached'});
    await rows.first().waitFor();
    await checkLayout(page);
  }
  await rows.first().press('Enter');
  await page.getByText(/30 days/).first().waitFor();
};
