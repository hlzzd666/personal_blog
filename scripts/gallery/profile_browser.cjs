const assert = require('node:assert/strict');
const { run, withScene, shot, settle } = require('./check_browser.cjs');

const label = process.env.GALLERY_PROFILE_LABEL || 'profile';
assert(!/[\\/]/.test(label), 'GALLERY_PROFILE_LABEL 必须是文件名');

async function sample() {
  const scene = window.scene;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const times = [];
  let calls = 0;
  let triangles = 0;
  scene.setAutoCruise(true);
  try {
    const start = await frame();
    let previous = start;
    while (previous - start < 6000) {
      const now = await frame();
      const stats = scene.getResourceStats();
      times.push(now - previous);
      previous = now;
      calls += stats.drawCalls;
      triangles += stats.triangles;
    }
    if (!window.navigationState.autoCruise || !calls || !triangles) throw new Error('巡展采样无效');
    const canvas = document.querySelector('canvas');
    const elapsed = previous - start;
    const frames = times.length;
    times.sort((left, right) => left - right);
    const round = value => Number(value.toFixed(2));
    return {
      quality: scene.getQuality(), frames, durationMs: round(elapsed), fps: round(1000 * frames / elapsed),
      p95FrameMs: round(times[Math.ceil(frames * 0.95) - 1]), drawCalls: round(calls / frames),
      triangles: round(triangles / frames), pixelRatio: canvas.width / innerWidth,
    };
  } finally {
    scene.setAutoCruise(false);
  }
}

run(label, async (withPage, report) => {
  report.viewport = { width: 1920, height: 912 };
  report.samples = [];
  for (const quality of ['balanced', 'high']) {
    await withPage(quality, async page => {
      const result = await withScene(page, 15, async record => {
        await page.evaluate(preset => {
          window.scene.setQuality(preset);
          window.scene.enterExhibition('drag');
        }, quality);
        await settle(page, 2);
        Object.assign(record, await page.evaluate(sample));
        assert.equal(record.quality, quality);
        await page.evaluate(() => window.scene.returnToLanding());
        record.screenshots = {};
        for (const preset of ['morning', 'sunset', 'night']) {
          await page.evaluate(value => window.scene.setAtmosphere(value), preset);
          await settle(page);
          const name = `${label}-${quality}-${preset}`;
          await shot(page, name);
          record.screenshots[preset] = `${name}.png`;
        }
      }, { reduced: false });
      report.samples.push(result);
    }, { viewport: report.viewport });
  }
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
