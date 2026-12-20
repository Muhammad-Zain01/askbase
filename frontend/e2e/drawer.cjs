const assert = require('node:assert/strict');

module.exports = async function checkDrawer(page, dialog = page.getByRole('dialog'), wide = false) {
  await dialog.waitFor();
  await dialog.evaluate(async panel => Promise.all(panel.getAnimations().map(animation => animation.finished)));
  const box = await dialog.boundingBox();
  const {width, height} = page.viewportSize();
  assert.equal(box.x + box.width, width, 'Drawer sits against the right edge');
  assert.equal(box.y, 0);
  assert.equal(box.height, height);
  const expected = wide ? (width < 768 ? width : Math.min(840, width * 0.8)) : Math.min(544, width);
  assert.ok(Math.abs(box.width - expected) < 1);
  assert.ok(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth));
};
