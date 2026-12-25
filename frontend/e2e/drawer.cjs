const assert = require('node:assert/strict');

/** A drawer: a rounded panel at the right with the same gap on every side. */
module.exports = async function checkDrawer(page, dialog = page.getByRole('dialog')) {
  await dialog.waitFor();
  await dialog.evaluate(async panel => Promise.all(panel.getAnimations().map(animation => animation.finished)));
  const box = await dialog.boundingBox();
  const {width, height} = page.viewportSize();
  const gap = width < 768 ? 8 : 12;
  assert.ok(Math.abs(box.x + box.width - (width - gap)) < 1, 'Drawer keeps its gap at the right');
  assert.ok(Math.abs(box.y - gap) < 1);
  assert.ok(Math.abs(box.height - (height - 2 * gap)) < 1);
  assert.ok(Math.abs(box.width - Math.min(544, width - 2 * gap)) < 1);
  assert.ok(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth));
};
