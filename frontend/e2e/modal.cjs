const assert = require('node:assert/strict');

/** A question before something is removed: a small modal in the middle of the screen. */
module.exports = async function checkModal(page, dialog = page.getByRole('dialog')) {
  await dialog.waitFor();
  await dialog.evaluate(async panel => Promise.all(panel.getAnimations().map(animation => animation.finished)));
  const box = await dialog.boundingBox();
  const {width, height} = page.viewportSize();
  assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1, 'Modal is centred');
  assert.ok(Math.abs(box.y + box.height / 2 - height / 2) <= 1);
  assert.ok(Math.abs(box.width - Math.min(448, width - 32)) < 1);
  assert.ok(box.height <= height - 32);
  assert.ok(await dialog.evaluate(panel => panel.scrollWidth <= panel.clientWidth));
};
