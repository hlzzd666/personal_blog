const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const base = (process.env.GALLERY_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
const output = process.env.GALLERY_QA_OUTPUT || path.join(os.tmpdir(), 'gallery-museum-qa');
const names = ['蒙奇·D·路飞', '罗罗诺亚·索隆', '娜美', '乌索普', '山治', '乔巴', '妮可·罗宾', '弗兰奇', '甚平'];
const titles = ['路飞的草帽', '电话虫', '记录指针', '橡胶果实', '和道一文字', '黄金梅利号'];
const chapters = ['东海群像', '伟大航路', '新世界'].map((title, index) => ({
  id: index + 1, title, heading: title, subtitle: '航海章节', description: '章节说明', note: '查阅本章人物',
  label: '人物故事', story: '章节故事', artwork_index: index + 1, is_visible: true, sort_order: index,
}));
function characters(count, posters = false) {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1, chapter_id: index < 5 ? 1 : index < 8 ? 2 : 3,
    name: names[index] || `航海者${index + 1}`, epithet: '航海者', faction: '草帽一伙',
    bounty: '档案记录', ability: '测试能力', description: '公开人物履历。', quote: '向着梦想启航。',
    poster_url: posters ? `/qa-posters/${index + 1}.png` : null, is_visible: true, sort_order: index,
  }));
}
const data = {
  settings: { id: 1, hall_name: '伟大航路 · 浮海星穹典藏馆', entry_title: '人物展馆', show_entry: true, show_logo: false, logo_url: null },
  chapters, characters: characters(9),
};
const shot = (page, name, fullPage = false) => page.screenshot({ path: path.join(output, `${name}.png`), fullPage });
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
const hidden = locator => locator.waitFor({ state: 'hidden' });

async function run(label, task) {
  fs.mkdirSync(output, { recursive: true });
  const report = { errors: [] };
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
    async function withPage(name, test, options = {}) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 912 }, deviceScaleFactor: 1, serviceWorkers: 'block', ...options });
      page.on('pageerror', error => report.errors.push(`${name}: ${error.message}`));
      page.on('console', message => {
        const text = message.text();
        const expected = /Failed to load resource/.test(text) && (
          (name === 'api' && message.location().url.endsWith('/api/v1/gallery') && text.includes('503')) ||
          (name === 'broken-poster' && message.location().url.endsWith('/gallery-qa-missing.png')) ||
          (name === 'model' && message.location().url.endsWith('/den-den-mushi.glb')));
        if (/GL_INVALID_|mergeGeometries\(\) failed|Shader Error/i.test(text) || (message.type() === 'error' && !expected)) {
          report.errors.push(`${name}: ${text}`);
        }
      });
      try {
        await page.route('**/api/v1/**', route => route.fulfill({
          json: { code: 200, status: 200, data: route.request().method() === 'GET' ? [] : null },
        }));
        await test(page);
      } catch (error) {
        await shot(page, `failure-${name}`).catch(() => {});
        throw error;
      } finally {
        await page.close();
      }
      assert.deepEqual(report.errors, []);
    }
    await task(withPage, report);
  } catch (error) {
    report.failure = error.message;
    throw error;
  } finally {
    await browser?.close();
    fs.writeFileSync(path.join(output, `${label}.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  }
}

async function withScene(page, count, test, { reduced = true, broken = false } = {}) {
  await page.route('**/qa-scene', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' }));
  await page.route('**/qa-posters/*.png', route => route.fulfill({
    contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  }));
  if (broken) await page.route('**/gallery/artifacts/den-den-mushi.glb', route => route.fulfill({ status: 404, body: '' }));
  await page.goto(`${base}/qa-scene`);
  const result = { count };
  try {
    await page.evaluate(async ({ records, chapters, reduced }) => {
      const { GalleryScene } = await import('/src/gallery/GalleryScene.ts');
      const container = document.createElement('div');
      Object.assign(container.style, { position: 'fixed', inset: '0' });
      document.body.append(container);
      window.progress = [];
      window.scene = new GalleryScene(container, records, reduced, {
        onActiveCharacter() {}, onLockChange() {}, onOpenCharacter() {},
        onNavigation(state) { window.navigationState = state; },
        onUnavailable(reason) { throw new Error(reason); },
        onLoadProgress(value) { window.progress.push(value); },
      }, chapters);
      window.scene.ready.then(() => { window.loaded = true; });
    }, { records: characters(count, reduced), chapters, reduced });
    await page.waitForFunction(() => window.loaded && window.navigationState && window.scene.getResourceStats().drawCalls > 0);
    result.models = await page.evaluate(async () => {
      const { artifacts } = await import('/src/gallery/artifacts.ts');
      const ids = [...artifacts.map(item => item.id), 'one-piece-logo'];
      return {
        completed: window.progress.length,
        missing: ids.filter(id => !window.scene.scene.getObjectByName(`artifact-model-${id}`)),
        total: ids.length, characters: window.navigationState.markers.length,
      };
    });
    assert.deepEqual(result.models, { completed: 7, missing: broken ? ['den-den-mushi'] : [], total: 7, characters: count });
    await test(result);
  } finally {
    result.disposed = await page.evaluate(() => {
      if (!window.scene) return null;
      window.scene.dispose();
      const { geometries, materials, textures } = window.scene.getResourceStats();
      return { geometries, materials, textures, canvases: document.querySelectorAll('canvas').length };
    });
    if (result.disposed) assert.deepEqual(result.disposed, { geometries: 0, materials: 0, textures: 0, canvases: 0 });
  }
  return result;
}

async function capacity(page, count, broken = false) {
  const requests = new Set();
  page.on('request', request => {
    if (request.url().includes('/qa-posters/')) requests.add(new URL(request.url()).pathname);
  });
  return withScene(page, count, async result => {
    const stats = async () => {
      const snapshot = await page.evaluate(() => window.scene.getResourceStats());
      assert(snapshot.posterCacheSize <= 12, JSON.stringify(snapshot));
      return snapshot;
    };
    result.initial = await stats();
    if (!count) return;
    await page.evaluate(() => window.scene.teleportToCharacter(1));
    await page.waitForFunction(() => window.navigationState.zoneId === 'portraits' && window.scene.getResourceStats().posterCacheSize > 0);
    result.front = await stats();
    if (count !== 40) return;
    await page.evaluate(() => window.scene.teleportToCharacter(40));
    await page.waitForFunction(() => {
      const state = window.navigationState;
      return state.markers.at(-1).near && window.scene.getResourceStats().posterCacheSize >= 4;
    });
    assert(requests.has('/qa-posters/40.png'));
    result.tail = await stats();
    await page.evaluate(() => window.scene.teleportToWorldPoint(0, -2));
    await page.waitForFunction(() => window.navigationState.zoneId === 'rotunda' && window.scene.getResourceStats().posterCacheSize === 0);
    result.returned = await stats();
  }, { broken });
}

async function settle(page, seconds = 1.3) {
  await page.evaluate(async duration => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let previous = await frame();
    while (duration > 0) {
      const now = await frame();
      duration -= Math.min(0.1, (now - previous) / 1000);
      previous = now;
    }
  }, seconds);
}

async function openGallery(page, records = data.characters, retry = false) {
  let failed = retry;
  await page.route('**/api/v1/gallery', route => {
    if (route.request().method() !== 'GET') return route.abort();
    if (failed) return route.fulfill({ status: 503, json: { code: 503, message: '暂时无法读取' } });
    return route.fulfill({ json: { code: 200, status: 200, data: { ...data, characters: records } } });
  });
  await page.goto(`${base}/gallery`, { waitUntil: 'domcontentloaded' });
  if (retry) {
    const retryButton = button(page, /重新读取|重试|重新加载/);
    await retryButton.waitFor();
    await page.getByText(/无法读取|加载失败|读取失败|暂时无法|出错|不可用/).first().waitFor();
    failed = false;
    await retryButton.click();
    await hidden(retryButton);
  }
}

async function landing(page, width, height) {
  await openGallery(page);
  const canvas = page.locator('.gallery-scene-root canvas');
  await canvas.waitFor();
  await page.getByTestId('gallery-landing').waitFor();
  const enter = page.getByTestId('btn-enter-exhibition');
  await enter.click({ trial: true });
  await page.evaluate(() => document.fonts.ready);
  const box = await enter.boundingBox();
  assert(box && box.y >= 0 && box.y + box.height <= height);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const colors = await canvas.evaluate(source => new Promise(resolve => requestAnimationFrame(() => {
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 32;
    const context = sample.getContext('2d');
    context.drawImage(source, 0, 0, 48, 32);
    resolve(new Set(new Uint32Array(context.getImageData(0, 0, 48, 32).data.buffer)).size);
  })));
  assert(colors > 1, `${width}: 3D 画布为纯色`);
  for (const preset of ['morning', 'sunset', 'night']) {
    const selector = `[data-testid="atmosphere-${preset}"]`;
    await page.locator(`${selector}:visible`).click();
    await page.locator(`${selector}[aria-pressed="true"]:visible`).waitFor();
    await settle(page);
    await shot(page, `landing-${preset}${width === 1920 ? '' : `-${width}`}`);
  }
  return { width, height, colors };
}

async function tour(page) {
  const map = page.getByTestId('gallery-minimap');
  const pressed = (id, value) => page.locator(`[data-testid="${id}"][aria-pressed="${value}"]`).waitFor();
  await page.getByTestId('btn-enter-exhibition').click();
  await hidden(page.getByTestId('gallery-landing'));
  await map.waitFor();
  await pressed('control-drag', true);
  await settle(page);
  assert.equal(await map.locator('[data-character-id]').count(), names.length);
  assert.equal(await map.locator('[data-artifact-id]').count(), titles.length);
  await shot(page, 'tour-hud');
  const pose = () => map.locator('g[transform*="rotate"]').getAttribute('transform');
  const start = await pose();
  for (const key of 'wasd') {
    await page.keyboard.down(key);
    await settle(page, 0.25);
    await page.keyboard.up(key);
    if (key === 'w') assert.notEqual(await pose(), start);
  }
  const beforeDrag = await pose();
  const canvas = page.locator('.gallery-scene-root canvas');
  await canvas.hover();
  const rect = await canvas.boundingBox();
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  await page.mouse.down();
  await page.mouse.move(center.x + 125, center.y + 36, { steps: 8 });
  await page.mouse.up();
  await settle(page, 0.25);
  assert.notEqual((await pose()).split('rotate')[1], beforeDrag.split('rotate')[1]);
  await page.getByTestId('btn-guide-drawer').click();
  const drawer = page.getByTestId('guide-drawer');
  await drawer.waitFor();
  for (const text of ['中央海穹圆厅', ...titles, ...names]) assert((await drawer.textContent()).includes(text), text);
  await button(drawer, '伟大航路人物弧廊').click();
  await hidden(drawer);
  await page.mouse.move(center.x, center.y);
  await page.getByRole('heading', { name: '伟大航路人物弧廊', exact: true }).waitFor();
  await settle(page);
  await shot(page, 'portrait-corridor');
  await page.getByTestId('btn-guide-drawer').click();
  await drawer.waitFor();
  await page.keyboard.press('Escape');
  await hidden(drawer);
  for (const quality of ['high', 'balanced', 'performance']) {
    await page.getByTestId(`quality-${quality}`).click();
    await pressed(`quality-${quality}`, true);
  }
  for (const id of ['btn-start-cruise', 'btn-sound-toggle']) {
    for (const enabled of [true, false]) {
      await page.getByTestId(id).click();
      await pressed(id, enabled);
    }
  }
  const hat = map.locator('[data-artifact-id="straw-hat"]');
  await hat.click();
  await page.mouse.move(center.x, center.y);
  await settle(page);
  await map.locator('[data-artifact-id="straw-hat"].near').waitFor();
  await button(page, /3D 端详/).waitFor();
  await page.keyboard.press('f');
  const panel = page.getByTestId('inspect-panel');
  await panel.getByText(titles[0], { exact: true }).waitFor();
  const slider = page.getByTestId('inspect-light-slider');
  const initial = await slider.inputValue();
  const track = await slider.boundingBox();
  const middle = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width / 2, middle);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * (Number(initial) > Math.PI ? 0.2 : 0.8), middle, { steps: 10 });
  await page.mouse.up();
  await settle(page);
  assert.notEqual(await slider.inputValue(), initial);
  await shot(page, 'inspect-straw-hat');
  await page.getByTestId('btn-exit-inspect').click();
  await hidden(panel);
}

async function fullArchive(page) {
  const archive = page.getByTestId('gallery-archive');
  await archive.waitFor();
  for (const text of [...names, ...titles]) await archive.getByText(text, { exact: true }).first().waitFor();
  return archive;
}

async function archiveFlow(page) {
  await page.getByTestId('btn-open-archive').click();
  const archive = await fullArchive(page);
  const person = index => archive.getByText(names[index], { exact: true }).first();
  const chapter = archive.getByRole('combobox', { name: '章节筛选' });
  await chapter.selectOption({ label: chapters[1].title });
  await person(5).waitFor();
  await hidden(person(0));
  await hidden(person(8));
  await chapter.selectOption('0');
  await person(0).waitFor();
  const search = archive.getByRole('searchbox');
  await search.fill('索隆');
  await person(1).waitFor();
  await hidden(person(0));
  await search.fill('');
  await person(0).waitFor();
  await button(archive, `查阅${names[0]}`).click();
  const dialog = page.getByTestId('character-dialog');
  const title = dialog.locator('#character-title');
  await title.filter({ hasText: names[0] }).waitFor();
  await button(dialog, /下一份|下一位/).click();
  await title.filter({ hasText: names[1] }).waitFor();
  await page.keyboard.press('Escape');
  await hidden(dialog);
  for (const text of titles) {
    await archive.getByRole('button').filter({ hasText: text }).first().click();
    const artifact = page.getByTestId('artifact-dialog');
    await artifact.locator('#artifact-title').filter({ hasText: text }).waitFor();
    await page.keyboard.press('Escape');
    await hidden(artifact);
  }
  for (const view of ['航海图志', '经典时刻']) {
    await button(page, view).click();
    await page.getByRole('heading', { name: view, exact: true }).waitFor();
    await page.getByText(view === '航海图志' ? chapters[0].story : data.characters[0].quote).first().waitFor();
  }
}

async function fallback(page, mode) {
  if (mode === 'mobile' || mode === 'webgl') {
    await page.addInitScript(disable => {
      window.webglContexts = 0;
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (disable && type === 'webgl2') return null;
        const context = original.call(this, type, ...args);
        if (context && type.includes('webgl')) window.webglContexts++;
        return context;
      };
    }, mode === 'webgl');
    await openGallery(page);
    await fullArchive(page);
    assert.equal(await page.locator('.gallery-scene-root canvas').count(), 0);
    if (mode === 'mobile') {
      assert.equal(await page.evaluate(() => window.webglContexts), 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(page, 'mobile-archive', true);
    }
    return;
  }
  if (mode === 'api') {
    await openGallery(page, data.characters, true);
    await page.getByTestId('gallery-landing').waitFor();
    await page.getByTestId('btn-open-archive').click();
    await fullArchive(page);
    return;
  }
  let missed = false;
  await page.route('**/gallery-qa-missing.png', route => {
    missed = true;
    return route.fulfill({ status: 404, body: '' });
  });
  await openGallery(page, mode === 'empty' ? [] : [{ ...data.characters[0], poster_url: '/uploads/gallery-qa-missing.png' }]);
  await page.getByTestId('gallery-landing').waitFor();
  await page.getByTestId('btn-open-archive').click();
  const archive = page.getByTestId('gallery-archive');
  if (mode === 'empty') {
    await archive.getByRole('status').filter({ hasText: '尚未入馆' }).waitFor();
    await archive.getByText(titles[0], { exact: true }).first().waitFor();
  } else {
    await button(archive, `查阅${names[0]}`).click();
    const dialog = page.getByTestId('character-dialog');
    await dialog.getByRole('img', { name: /路飞.*插画/ }).waitFor();
    await hidden(dialog.locator('img[src*="gallery-qa-missing"]'));
    assert(missed, '未请求坏海报');
  }
}

async function regression(withPage, report) {
  report.layouts = [];
  for (const [width, height] of [[1920, 912], [1440, 900], [1280, 720]]) {
    await withPage(`desktop-${width}`, async page => {
      report.layouts.push(await landing(page, width, height));
      if (width === 1920) {
        await tour(page);
        report.tour = true;
        await archiveFlow(page);
        report.archive = true;
      }
    }, { viewport: { width, height } });
  }
  report.cases = [];
  for (const count of [0, 1, 9, 40]) {
    await withPage(`capacity-${count}`, async page => report.cases.push(await capacity(page, count)));
  }
  await withPage('model', async page => { report.modelRecovery = await capacity(page, 9, true); });
  report.fallbacks = [];
  const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  for (const mode of ['mobile', 'webgl', 'api', 'empty', 'broken-poster']) {
    await withPage(mode, page => fallback(page, mode), mode === 'mobile' ? mobile : {});
    report.fallbacks.push(mode);
  }
}

module.exports = { run, withScene, shot, settle };
if (require.main === module) run('browser-report', regression).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
