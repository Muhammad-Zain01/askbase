/** Opens one tab of a channel or tool page. The other panels stay mounted but hidden, so their controls cannot be used. */
module.exports = async function openTab(page, name) {
  const tab = page.getByRole('tab', {name, exact: true});
  await tab.click();
  await tab.and(page.locator('[aria-selected=true]')).waitFor();
};
