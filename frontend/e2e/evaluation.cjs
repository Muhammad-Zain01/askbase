const assert = require('node:assert/strict');
const channelUrl = require('./channel-url.cjs');
const checkDrawer = require('./drawer.cjs');

/** The whole way of an evaluation: questions from documents and conversations, a run, its causes, a fix and a second run. */
module.exports = async function evaluation(context) {
  const {page, origin, setup, upload, visible, checkLayout} = context;
  await setup(page, '/knowledge');
  await upload(page);
  await visible(page, 'Ready');
  const [{id}] = await (await page.request.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + id;
  const shipping = {name: 'shipping.md', mimeType: 'text/markdown', buffer: Buffer.from('Shipping costs 5 dollars.')};
  assert.equal((await page.request.post(org + '/ingest', {multipart: {file: shipping}})).status(), 202);
  await page.goto(origin + '/knowledge');
  await page.getByText('Ready', {exact: true}).nth(1).waitFor();
  await page.goto(origin + '/evaluations/questions');
  await generate(context);
  await draft(context);
  await checkLayout(page);
  await converse(context, org);
  await run(context, '1 of 3');
  await causes(context);
  await fix(context, org);
  await run(context, '2 of 3');
  await compare(context);
};

const RETURNS = 'How long are returns accepted?';
const SHIPPING = 'How much is shipping?';

async function generate({page, press, visible, checkLayout}) {
  const dialog = page.getByRole('dialog');
  await press(page, 'Generate questions');
  await checkDrawer(page);
  await visible(dialog, '2 of 2');
  await dialog.getByRole('checkbox', {name: 'shipping.md'}).press('Space');
  await visible(dialog, '1 of 2');
  await press(dialog, 'Select all');
  const count = dialog.getByLabel('Number of questions');
  await count.fill('51');
  await visible(dialog, 'Enter a number from 1 to 50.');
  assert.ok(await dialog.getByRole('button', {name: 'Generate', exact: true}).isDisabled());
  await count.fill('2');
  await press(dialog, 'Generate');
  await dialog.waitFor({state: 'hidden'});
  await page.getByRole('radio', {name: /^To review ?2$/}).waitFor();
  assert.equal(await page.getByRole('progressbar').count(), 0);
  await checkLayout(page);
  await press(page, RETURNS);
  await visible(dialog, 'policy.md');
  await press(dialog, 'Delete question');
  await press(page.getByRole('dialog', {name: 'Delete this question?'}), 'Delete question');
  await page.getByRole('radio', {name: /^To review ?1$/}).waitFor();
  await press(page, SHIPPING);
  await visible(dialog, 'shipping.md');
  await press(dialog, 'Approve');
  await dialog.waitFor({state: 'hidden'});
  await page.getByRole('radio', {name: /^Approved ?1$/}).waitFor();
}

async function draft({page, press, visible}) {
  const dialog = page.getByRole('dialog');
  await press(page, 'Add question');
  assert.ok(await dialog.getByRole('button', {name: 'Draft from documents'}).isDisabled());
  await dialog.getByLabel('Question', {exact: true}).fill('Does shipping cost anything?');
  await press(dialog, 'Draft from documents');
  await visible(dialog, 'shipping.md');
  assert.equal(await dialog.getByLabel('Good answer').inputValue(), 'Shipping costs 5 dollars.');
  await press(dialog, 'Save for review');
  await dialog.waitFor({state: 'hidden'});
  await press(page, 'Add question');
  await dialog.getByLabel('Question', {exact: true}).fill('Unknown?');
  await press(dialog, 'Draft from documents');
  await visible(dialog, 'Your documents do not answer this.');
  await press(dialog, 'It should say so');
  await dialog.getByRole('radio', {name: 'Say it doesn’t know', checked: true}).waitFor();
  await press(dialog, 'Approve');
  await dialog.waitFor({state: 'hidden'});
  await page.getByRole('radio', {name: /^Approved ?2$/}).waitFor();
}

/** A visitor gets an outdated answer, and a person turns it into a test with the right one. */
async function converse({page, press, visible, origin, checkLayout}, org) {
  assert.equal((await page.request.post(org + '/versions', {data: {name: 'First'}})).status(), 201);
  const channel = await channelUrl(page.request, org, 'web');
  assert.equal((await page.request.patch(channel, {data: {enabled: true}})).status(), 200);
  const ask = async data => {
    const reply = await page.request.post(origin + '/api/v1/public/channels/' + channel.split('/').at(-1) + '/chat', {data});
    const frames = (await reply.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
    assert.equal(frames.at(-1).type, 'run.completed');
    return frames.at(-1).content[1].data.id;
  };
  await ask({question: 'Thanks', previous_exchange_id: await ask({question: RETURNS})});
  const dialog = page.getByRole('dialog');
  const open = async question => {
    await page.goto(origin + '/visitors?view=messages');
    await page.getByRole('link', {name: question, exact: true}).click();
    await page.getByRole('article', {name: 'Assistant message'}).filter({hasText: question === RETURNS ? '30 days' : 'Hello'})
      .getByRole('button', {name: 'Use as a test'}).press('Enter');
  };
  await open('Thanks');
  await visible(dialog, 'This was a follow-up. Word the question so it makes sense by itself.');
  await press(dialog, 'Close');
  await open(RETURNS);
  await checkDrawer(page);
  await visible(dialog, '30 days.');
  assert.equal(await dialog.getByText(/follow-up/).count(), 0);
  await dialog.getByRole('radio', {name: 'Bad'}).press('Enter');
  await press(dialog, 'Add question');
  await visible(page, 'Test added');
  await page.goto(origin + '/evaluations/questions');
  await visible(page.getByRole('table'), 'Needs a good answer');
  await checkLayout(page);
  await press(page, RETURNS);
  await visible(dialog, 'Bad answer');
  assert.ok(await dialog.getByRole('button', {name: 'Approve', exact: true}).isDisabled());
  await dialog.getByLabel('Good answer').fill('45 days.');
  await press(dialog, 'Approve');
  await dialog.waitFor({state: 'hidden'});
}

async function run({page, press, visible, origin, checkLayout}, passed) {
  await page.goto(origin + '/evaluations/questions');
  await page.getByRole('radio', {name: /^Approved ?3$/}).waitFor();
  await press(page, 'Run evaluation');
  await press(page.getByRole('dialog'), 'Run evaluation');
  await page.waitForURL(origin + '/evaluations/reports/*');
  await visible(page, 'Completed');
  await visible(page, passed);
  await checkLayout(page);
}

async function causes({page, press, visible}) {
  const dialog = page.getByRole('dialog');
  assert.equal(await page.getByText('Broke', {exact: true}).count(), 0);
  await press(page, RETURNS);
  await visible(dialog, 'Your documents say something else.');
  await visible(dialog, 'Missed');
  assert.ok(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth));
  await dialog.locator('summary', {hasText: 'Show sources'}).press('Enter');
  await visible(dialog, 'Says something else');
  await dialog.getByRole('link', {name: 'Open Knowledge'}).waitFor();
  await press(dialog, 'Close');
  await press(page, SHIPPING);
  await visible(dialog, 'It had the information but answered wrong.');
  await dialog.getByRole('link', {name: 'Edit answer settings'}).waitFor();
  await press(dialog, 'Close');
}

/** Corrects the document. The second run is also checked by another model. */
async function fix({page, origin}, org) {
  const documents = await (await page.request.get(org + '/documents')).json();
  const {id} = documents.find(document => document.filename === 'policy.md');
  assert.ok((await page.request.delete(org + '/documents/' + id)).ok());
  const file = {name: 'policy.md', mimeType: 'text/markdown', buffer: Buffer.from('Returns are accepted within 45 days.')};
  assert.equal((await page.request.post(org + '/ingest', {multipart: {file}})).status(), 202);
  await page.goto(origin + '/knowledge');
  await page.getByText('Ready', {exact: true}).nth(1).waitFor();
  const settings = await page.request.patch(org + '/evaluations/settings', {data: {provider: 'openrouter', model: 'openai/gpt-5-mini'}});
  assert.equal(settings.status(), 200);
}

async function compare({page, press, visible}) {
  const dialog = page.getByRole('dialog');
  await page.getByRole('combobox', {name: 'Compared with'}).getByText(/^Draft · /).waitFor();
  await page.getByText(/^The earlier run was checked by /).waitFor();
  const row = name => page.getByRole('row').filter({hasText: name});
  await visible(row(RETURNS), 'Fixed');
  assert.equal(await row(SHIPPING).getByText(/Fixed|Broke/).count(), 0);
  await visible(page.getByRole('table'), 'It does not say: Shipping costs 5 dollars');
  await page.getByRole('radio', {name: /^Missed something ?1$/}).press('Enter');
  assert.equal(await row(RETURNS).count(), 0);
  await press(page, SHIPPING);
  await visible(dialog, 'How to fix it');
}
