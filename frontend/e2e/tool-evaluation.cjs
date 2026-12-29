const assert = require('node:assert/strict');
const checkDrawer = require('./drawer.cjs');
const checkModal = require('./modal.cjs');

const QUESTION = 'Add Ana Lee, ana@example.org, to our leads.';
const REPLY = 'Lead 7 was added.';

/** Tools in an evaluation: a tool on Practice, a question that expects it, a run that shows the gap, a fix and a run that passes. */
module.exports = async function toolEvaluation(context) {
  const {page, origin, setup} = context;
  await setup(page, '/knowledge');
  const [{id}] = await (await page.request.get(origin + '/api/v1/orgs')).json();
  const org = origin + '/api/v1/orgs/' + id;
  await connect(page, org);
  await practise(context);
  await ask(context);
  await run(context, '0 of 1');
  await gap(context);
  const fixed = await page.request.patch(org + '/assistant', {data: {instructions: 'Always send the email address too.'}});
  assert.equal(fixed.status(), 200);
  await run(context, '1 of 1');
  await page.getByRole('combobox', {name: 'Compared with'}).getByText(/^Draft · /).waitFor();
  await context.visible(page.getByRole('row').filter({hasText: QUESTION}), 'Fixed');
};

/** A Custom API that changes data is the only tool of the Draft. */
async function connect(page, org) {
  const added = await page.request.post(org + '/tools/connectors', {data: {
    kind: 'api', shared: true, name: 'Leads', description: 'Adds a person to the leads.', method: 'POST', url: 'https://leads.example.org/leads',
    headers: {'X-Api-Key': 'fixture-lead-key'}, parameters: {name: 'string', email: 'string'}, body: ['name', 'email'], optional: ['email'], fields: ['status'],
  }});
  assert.equal(added.status(), 201, await added.text());
  const {connector} = await added.json();
  const switched = await page.request.patch(org + '/tools/connectors/' + connector.id, {
    data: {name: connector.tools[0].name, revision: connector.revision, enabled: true}});
  assert.equal(switched.status(), 204);
  assert.equal((await page.request.patch(org + '/tools/switch', {data: {name: 'knowledge', enabled: false}})).status(), 204);
}

async function practise({page, press, visible, origin, checkLayout}) {
  await page.goto(origin + '/evaluations/settings');
  const setting = page.getByRole('combobox', {name: 'Leads', exact: true});
  await setting.getByText('Practice: works').waitFor();
  const choose = async name => {
    await setting.press('Enter');
    await page.getByRole('option', {name, exact: true}).click();
  };
  await choose('Real');
  const confirmation = page.getByRole('dialog', {name: 'Use Real for Leads?'});
  await checkModal(page, confirmation);
  await visible(confirmation, 'Every run will add or change real records. Use a test account.');
  await press(confirmation, 'Cancel');
  await setting.getByText('Practice: works').waitFor();
  await choose('Practice: my reply');
  await page.getByLabel('Reply of Leads').fill(REPLY);
  await press(page, 'Save reply');
  await visible(page, 'Leads saved');
  await page.reload();
  await setting.getByText('Practice: my reply').waitFor();
  assert.equal(await page.getByLabel('Reply of Leads').inputValue(), REPLY);
  await checkLayout(page);
}

async function ask({page, press, origin, checkLayout}) {
  await page.goto(origin + '/evaluations/questions');
  await press(page, 'Add question');
  const dialog = page.getByRole('dialog');
  await checkDrawer(page);
  await dialog.getByLabel('Question', {exact: true}).fill(QUESTION);
  await dialog.getByLabel('Good answer').fill('Ana Lee was added.');
  await dialog.getByRole('combobox', {name: 'Expected tool'}).press('Enter');
  await page.getByRole('option', {name: /^Leads/}).click();
  await dialog.getByLabel('Name', {exact: true}).fill('Ana Lee');
  await dialog.getByLabel('Email', {exact: true}).fill('ana@example.org');
  await checkDrawer(page);
  await press(dialog, 'Approve');
  await dialog.waitFor({state: 'hidden'});
  await checkLayout(page);
}

async function run({page, press, visible, origin, checkLayout}, passed) {
  await page.goto(origin + '/evaluations/questions');
  await page.getByRole('radio', {name: /^Approved ?1$/}).waitFor();
  await press(page, 'Run evaluation');
  const dialog = page.getByRole('dialog');
  await visible(dialog, 'Asks 1 approved question. Model calls are paid.');
  assert.equal(await dialog.getByText(/on Real/).count(), 0);
  await press(dialog, 'Run evaluation');
  await page.waitForURL(origin + '/evaluations/reports/*');
  await visible(page, 'Completed');
  await visible(page, passed);
  await checkLayout(page);
}

async function gap({page, press, visible}) {
  const dialog = page.getByRole('dialog');
  await visible(page.getByRole('table'), 'Email was not sent');
  await page.getByRole('radio', {name: /^Wrong tool ?1$/}).waitFor();
  await press(page, QUESTION);
  const details = dialog.getByRole('table');
  await visible(details, 'ana@example.org');
  await visible(details, '—');
  await visible(dialog, 'Practice: my reply');
  await visible(dialog, 'name: Ana Lee');
  await visible(dialog, 'Edit the tool’s instructions.');
  await dialog.getByRole('link', {name: 'Open Leads'}).waitFor();
  assert.ok(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth));
  await dialog.locator('summary', {hasText: 'Show sources'}).press('Enter');
  await visible(dialog, REPLY);
  await press(dialog, 'Close');
}
