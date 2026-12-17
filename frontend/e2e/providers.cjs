const assert = require('node:assert/strict');

module.exports = async ({page, origin, press, setup, checkLayout}) => {
  const pick = async (name, choice) => {
    await page.getByRole('combobox', {name, exact: true}).click();
    await page.getByRole('option', {name: choice, exact: true}).press('Enter');
  };
  await setup(page);
  for (const provider of ['Anthropic', 'Gemini']) {
    await page.goto(origin + '/organizations/new');
    await page.getByLabel('Organization name').fill(provider);
    await press(page, 'Continue');
    await pick('Model provider', provider);
    await page.getByLabel(provider + ' API key').fill(provider.toLowerCase() + '-fixture');
    await press(page, 'Continue');
    await page.getByRole('combobox', {name: 'Embedding provider'}).click();
    assert.deepEqual(await page.getByRole('option').allInnerTexts(), ['OpenRouter', 'OpenAI']);
    await page.getByRole('option', {name: 'OpenAI', exact: true}).press('Enter');
    await page.getByLabel('Embedding and evaluation API key').fill('independent');
    await checkLayout(page);
    await press(page, 'Create organization');
    await page.waitForURL(origin + '/dashboard');
    await page.goto(origin + '/settings#provider');
    assert.equal(await page.getByRole('combobox', {name: 'Model provider'}).innerText(), provider);
    await checkLayout(page);
  }
};
