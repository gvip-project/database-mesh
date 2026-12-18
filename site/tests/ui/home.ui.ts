/** The home page in a real browser: what jsdom cannot tell, having no layout, snapping, wheel or touch. */
import { expect, test, type Page } from '@playwright/test';

const WIDE = { width: 1440, height: 900 };
const LAPTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const STEPS = [1, 2, 3, 4, 5, 6];

async function open(page: Page, size: { width: number; height: number } = WIDE, address = './') {
  await page.setViewportSize(size);
  await page.goto(address);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

const status = (page: Page) => page.locator('[data-step-status]');
const card = (page: Page) => page.locator('[data-cards] [data-card][data-current]');
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const trackLeft = (page: Page) => page.locator('[data-track]').evaluate((track) => Math.round(track.scrollLeft));

/** Waits until the track rests on a step. */
async function settled(page: Page, step: number) {
  await expect(status(page)).toHaveText(`Step ${step} of 6`);
  await expect
    .poll(() =>
      page.evaluate((index) => {
        const track = document.querySelector<HTMLElement>('[data-track]')!;
        const articles = [...track.querySelectorAll<HTMLElement>('[data-step]')];
        return Math.abs(track.scrollLeft - (articles[index]!.offsetLeft - articles[0]!.offsetLeft));
      }, step - 1),
    )
    .toBeLessThanOrEqual(1);
}

async function expectStep(page: Page, step: number) {
  await settled(page, step);
  await expect(card(page)).toHaveCount(1);
  await expect(card(page).locator('.card-title')).toHaveText(
    (await page.locator(`[data-cards] [data-card]`).nth(step - 1).locator('.card-title').textContent())!,
  );
  await expect(page.locator('[data-route] a[aria-current="step"]')).toHaveAttribute('href', `#step-${step}`);
  expect(new URL(page.url()).hash).toBe(`#step-${step}`);
}

/** Pairs of visible pieces of text that cover each other, and boxes whose text does not fit. */
const faults = (page: Page, selector: string) =>
  page.evaluate((root) => {
    const found: string[] = [];
    // Text clipped away for the eye, and kept for screen readers, takes no room.
    const clipped = (element: Element | null): boolean =>
      element !== null && (getComputedStyle(element).clipPath !== 'none' || clipped(element.parentElement));
    for (const container of document.querySelectorAll<Element>(root)) {
      const texts: { box: DOMRect; text: string; owner: Element }[] = [];
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement!;
        if (!node.textContent!.trim() || owner.closest('.unseen, title, script, template, option')) continue;
        if (!owner.checkVisibility({ visibilityProperty: true })) continue;
        if (clipped(owner)) continue;
        // What the track has scrolled out of sight covers nothing.
        const view = owner.closest('[data-track]')?.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (box.width < 1 || (view && (box.right <= view.left + 1 || box.left >= view.right - 1))) continue;
          texts.push({ box, text: node.textContent!.trim().slice(0, 30), owner });
        }
      }
      texts.forEach((one, index) => {
        for (const other of texts.slice(index + 1)) {
          const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
          const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
          // Tight leading lets the boxes of neighbouring lines touch.
          if (across > 1.5 && down > 0.4 * Math.min(one.box.height, other.box.height)) found.push(`"${one.text}" covers "${other.text}"`);
        }
      });
      for (const element of [container, ...container.querySelectorAll('*')]) {
        if (!(element instanceof HTMLElement) || element.matches('.unseen, .unseen *, [data-track], .scroll, select, option')) continue;
        if (!clipped(element) && element.clientWidth && element.scrollWidth > element.clientWidth + 1 && element.checkVisibility({ visibilityProperty: true })) {
          found.push(`${element.tagName}.${element.className} is ${element.scrollWidth - element.clientWidth}px too narrow`);
        }
      }
    }
    return found;
  }, selector);

for (const scheme of ['light', 'dark'] as const) {
  for (const size of [WIDE, LAPTOP, PHONE]) {
    test(`screenshots at ${size.width} px, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await open(page, size);
      const shot = (name: string, target = page.locator('body')) =>
        target.screenshot({ path: `test-results/screenshots/home-${size.width}-${scheme}-${name}.png` });
      await page.screenshot({ path: `test-results/screenshots/home-${size.width}-${scheme}-full.png`, fullPage: true });
      await page.screenshot({ path: `test-results/screenshots/home-${size.width}-${scheme}-first-screen.png` });
      for (const step of STEPS) {
        if (step > 1) await page.locator('[data-next]').click();
        await settled(page, step);
        await shot(`step-${step}`, page.locator('.journey'));
      }
      const mesh = page.locator('[data-mesh-view]');
      await shot('map-idle', mesh);
      const narrow = size === PHONE;
      await page.locator(narrow ? '.mesh-list button[data-row="nvd"]' : '[data-map] [data-node="nvd"] .name').first().click();
      await shot('map-database', mesh);
      await page.locator('.field-entries [data-select="mitre-cve--nvd"]').first().click();
      await shot('map-flow', mesh);
      await page.locator('[data-lens-select]').selectOption('cpe');
      await shot('map-lens', mesh);
    });
  }
}

test('the page never scrolls sideways', async ({ page }) => {
  for (const width of [1440, 1280, 768, 390, 320]) {
    await open(page, { width, height: 800 });
    expect(await overflow(page), `at ${width} px`).toBeLessThanOrEqual(0);
  }
});

for (const width of [1440, 1280, 768, 390, 320]) {
  test(`no text overlaps or is cut at ${width} px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, { width, height: 900 });
    for (const part of ['.opening', '.stood', '.mistakes', '.field-entries', '.database-index', '.band']) {
      expect(await faults(page, part), part).toEqual([]);
    }
    for (const step of STEPS) {
      if (step > 1) await page.locator('[data-next]').click();
      await settled(page, step);
      expect(await faults(page, '.journey'), `step ${step}`).toEqual([]);
    }
    if (width >= 768) {
      expect(await faults(page, '[data-map]'), 'map').toEqual([]);
      const outside = await page.evaluate(() => {
        const drawing = document.querySelector('[data-map]')!.getBoundingClientRect();
        return [...document.querySelectorAll('[data-map] .name, [data-map] .zone')]
          .map((text) => ({ text: text.textContent, box: text.getBoundingClientRect() }))
          .filter(({ box }) => box.left < drawing.left - 1 || box.right > drawing.right + 1 || box.bottom > drawing.bottom + 1)
          .map(({ text }) => text);
      });
      expect(outside).toEqual([]);
    }
    // Every panel, cloned into place as the script does it.
    const keys = await page.locator('template[data-panel]').evaluateAll((list) => list.map((t) => t.getAttribute('data-panel')!));
    for (const key of keys) {
      await page.evaluate((wanted) => {
        const template = [...document.querySelectorAll<HTMLTemplateElement>('template[data-panel]')].find((t) => t.dataset.panel === wanted)!;
        document.querySelector('[data-panel-region]')!.replaceChildren(template.content.cloneNode(true));
      }, key);
      expect(await faults(page, '[data-panel-region]'), `panel ${key}`).toEqual([]);
    }
  });
}

for (const size of [WIDE, LAPTOP]) {
  test(`the stage fits ${size.width} × ${size.height}`, async ({ page }) => {
    await open(page, size);
    const stage = await page.locator('[data-journey]').boundingBox();
    expect(stage!.height).toBeLessThanOrEqual(size.height);
  });
}

test('the text is the main element of the stage', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, WIDE);
  const measured = await page.evaluate(() => {
    const stage = document.querySelector('[data-journey]')!;
    const inner = stage.clientWidth - parseFloat(getComputedStyle(stage).paddingLeft) - parseFloat(getComputedStyle(stage).paddingRight);
    const paragraphs = [...stage.querySelectorAll('.body p')];
    const lengths: number[] = [];
    for (const paragraph of paragraphs) {
      const lines = new Map<number, number>();
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        // A source line break shows as one space.
        for (let at = 0; at < node.textContent!.length; at++) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          const box = range.getClientRects()[0];
          if (!box) continue;
          const line = Math.round((box.top + box.bottom) / 20);
          lines.set(line, (lines.get(line) ?? 0) + 1);
        }
      }
      // The last line of a paragraph is as short as it happens to be.
      lengths.push(...[...lines.entries()].sort((a, b) => a[0] - b[0]).slice(0, -1).map(([, length]) => length));
    }
    return {
      share: paragraphs[0]!.getBoundingClientRect().width / inner,
      size: parseFloat(getComputedStyle(paragraphs[0]!).fontSize),
      characters: lengths.reduce((sum, length) => sum + length, 0) / lengths.length,
      values: [...stage.querySelectorAll('.cards .value, .cards .value code')].map((value) => parseFloat(getComputedStyle(value).fontSize)),
    };
  });
  expect(measured.share).toBeGreaterThanOrEqual(0.55);
  expect(measured.share).toBeLessThanOrEqual(0.6);
  expect(measured.size).toBeGreaterThanOrEqual(20);
  expect(measured.characters).toBeGreaterThanOrEqual(60);
  expect(measured.characters).toBeLessThanOrEqual(70);
  expect(Math.min(...measured.values)).toBeGreaterThanOrEqual(15);
});

test('the headline is the largest type on the page', async ({ page }) => {
  for (const size of [WIDE, PHONE]) {
    await open(page, size);
    const sizes = await page.evaluate(() => {
      const of = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
      return {
        headline: of(document.querySelector('h1')!),
        rest: Math.max(...[...document.querySelectorAll('main h2, main h3, .facts dd, .statement, .missed')].map(of)),
      };
    });
    expect(sizes.headline).toBeGreaterThan(sizes.rest);
  }
});

test('button, arrow key, route line and sideways scrolling each move the journey', async ({ page }) => {
  await open(page);
  await page.locator('[data-next]').click();
  await expectStep(page, 2);
  await page.locator('[data-track]').press('ArrowRight');
  await expectStep(page, 3);
  await page.locator('[data-route] a[href="#step-5"]').click();
  await expectStep(page, 5);
  await page.locator('[data-previous]').click();
  await expectStep(page, 4);
  // A trackpad moves the track sideways.
  await page.locator('[data-track]').hover();
  const width = await page.locator('#step-1').evaluate((article) => article.getBoundingClientRect().width);
  await page.mouse.wheel(width, 0);
  await expectStep(page, 5);
  await page.locator('[data-next]').click();
  await expectStep(page, 6);
});

test('a window shrunk to nothing and back keeps its step', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, PHONE);
  await page.locator('[data-route] a[href="#step-4"]').click();
  await expectStep(page, 4);
  // What an element screenshot does for a frame, held long enough for the browser to report it.
  await page.setViewportSize({ width: 1, height: 1 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.setViewportSize(PHONE);
  await expectStep(page, 4);
});

test('two quick clicks on Next move two steps', async ({ page }) => {
  await open(page);
  await page.locator('[data-next]').dblclick();
  await expectStep(page, 3);
});

test.describe('by touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('a swipe moves the journey', async ({ page }) => {
    await open(page, PHONE);
    await page.locator('[data-track]').scrollIntoViewIfNeeded();
    const box = (await page.locator('#step-1').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    // A finger moving left, sent as raw touches: the built-in scroll gesture does nothing without a screen.
    const at = (share: number) => [{ x: box.x + box.width * share, y: box.y + 60 }];
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.85) });
    for (let move = 1; move <= 12; move++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.85 - (0.7 * move) / 12) });
      await page.waitForTimeout(16);
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expectStep(page, 2);
  });
});

for (const [name, selector] of [['the text', '[data-track]'], ['the card', '[data-cards]'], ['the route line', '[data-route]']] as const) {
  test(`the wheel scrolls the page past the stage, over ${name}`, async ({ page }) => {
    await open(page);
    await page.locator('[data-journey]').evaluate((stage) => stage.scrollIntoView());
    const before = await page.evaluate(() => scrollY);
    await page.locator(selector).hover({ position: { x: 100, y: 20 } });
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 500);
    await expect(status(page)).toHaveText('Step 1 of 6');
    expect(await trackLeft(page)).toBe(0);
  });
}

test('Previous and Next are disabled at the ends and keep focus', async ({ page }) => {
  await open(page);
  const previous = page.locator('[data-previous]');
  const next = page.locator('[data-next]');
  await expect(previous).toHaveAttribute('aria-disabled', 'true');
  for (const step of STEPS.slice(1)) {
    await next.press('Enter');
    await settled(page, step);
  }
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expectStep(page, 6);
});

test('a link to a step opens there, with the stage in view', async ({ page }) => {
  await open(page, WIDE, './#step-4');
  await settled(page, 4);
  const top = await page.locator('[data-journey]').evaluate((stage) => stage.getBoundingClientRect().top);
  expect(Math.abs(top)).toBeLessThanOrEqual(2);
});

test('a link to a selection opens with the map in view', async ({ page }) => {
  for (const size of [WIDE, PHONE]) {
    await open(page, size, './?select=nvd');
    await expect(page.locator('[data-panel-title]')).toHaveText('NVD');
    await expect(page.locator(size === WIDE ? '[data-map]' : '.mesh-list')).toBeInViewport();
  }
});

test('reduced motion jumps, with no positions in between', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.locator('[data-track]').evaluate((track) => {
    const seen: number[] = [];
    track.addEventListener('scroll', () => seen.push(Math.round(track.scrollLeft)));
    Object.assign(window, { seen });
  });
  await page.locator('[data-route] a[href="#step-6"]').click();
  await expectStep(page, 6);
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
  expect(new Set(seen)).toEqual(new Set([await trackLeft(page)]));
});

test('the card never jumps', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const size of [WIDE, LAPTOP, PHONE]) {
    await open(page, size);
    const boxes: string[] = [];
    const rows: string[] = [];
    for (const step of STEPS) {
      if (step > 1) await page.locator('[data-next]').click();
      await settled(page, step);
      const measured = await card(page).evaluate((element) => {
        const box = element.getBoundingClientRect();
        const top = box.top + scrollY;
        return {
          box: [box.left, top, box.width, box.height].map(Math.round).join(),
          rows: [...element.querySelectorAll('dl > div')].map((row) => Math.round(row.getBoundingClientRect().height)).join(),
        };
      });
      boxes.push(measured.box);
      rows.push(measured.rows);
    }
    // Above a phone's card the steps differ in length, so only its size is fixed there.
    const fixed = size === PHONE ? boxes.map((box) => box.split(',').slice(2).join()) : boxes;
    expect(new Set(fixed).size, `${size.width}: ${boxes.join(' ')}`).toBe(1);
    expect(new Set(rows.join().split(',')).size, `${size.width}: rows ${rows.join(' ')}`).toBe(1);
  }
});

test('the panel height is stable, and nothing in it needs scrolling', async ({ page }) => {
  for (const size of [WIDE, LAPTOP, { width: 768, height: 900 }]) {
    await open(page, size);
    const region = page.locator('[data-panel-region]');
    const height = (await region.boundingBox())!.height;
    const keys = await page.locator('template[data-panel]').evaluateAll((list) => list.map((t) => t.getAttribute('data-panel')!).filter(Boolean));
    for (const key of keys) {
      await page.evaluate((wanted) => {
        const template = [...document.querySelectorAll<HTMLTemplateElement>('template[data-panel]')].find((t) => t.dataset.panel === wanted)!;
        document.querySelector('[data-panel-region]')!.replaceChildren(template.content.cloneNode(true));
      }, key);
      const measured = await region.evaluate((element) => ({ height: element.getBoundingClientRect().height, spare: element.clientHeight - element.scrollHeight }));
      expect(measured.height, key).toBe(height);
      expect(measured.spare, `${key} at ${size.width} needs inner scrolling`).toBeGreaterThanOrEqual(0);
    }
  }
});

test('on a phone: opening another database leaves the tapped row where it was', async ({ page }) => {
  await open(page, PHONE);
  const row = (key: string) => page.locator(`.mesh-list button[data-row="${key}"]`);
  const top = async (key: string) => (await row(key).boundingBox())!.y;
  await row('nvd').click();
  // A lower row, then a higher one, then the same again to close it.
  for (const key of ['vulnerablecode', 'mitre-cve', 'mitre-cve']) {
    await row(key).evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const before = await top(key);
    await row(key).click();
    expect(Math.abs((await top(key)) - before), key).toBeLessThanOrEqual(1);
  }
});

test('on a phone: the field lens lists the flows that document the field', async ({ page }) => {
  await open(page, PHONE, './?field=cpe');
  const list = page.locator('[data-lens-flows="cpe"]');
  await expect(list).toBeInViewport();
  const documented = Number(/documented on (\d+) of/.exec((await page.locator('[data-lens-count]').textContent())!)![1]);
  expect(documented).toBeGreaterThan(0);
  await expect(list.locator('li')).toHaveCount(documented);
  for (const item of await list.locator('li').all()) await expect(item.locator('.badge .symbol').first()).toBeVisible();
  await expect(page.locator('[data-lens-legend]')).toBeHidden();
  await expect(page.locator('[data-lens-count] .map-note')).toBeHidden();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await list.locator('a').first().click();
  await expect(page.locator('.mesh-list [data-panel-title]')).toBeInViewport();
  await page.locator('[data-lens-select]').selectOption('');
  await expect(list).toBeHidden();
  // Where there is a map, the map is the answer.
  await page.setViewportSize(WIDE);
  await page.locator('[data-lens-select]').selectOption('cpe');
  await expect(list).toBeHidden();
});

test('on a phone: no map, the panel under the row, every masthead link, nothing pinned', async ({ page }) => {
  await open(page, PHONE);
  await expect(page.locator('[data-map]')).toBeHidden();
  const row = page.locator('.mesh-list button[data-row="nvd"]');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('xpath=ancestor::li').locator('[data-panel-title]')).toHaveText('NVD');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() => scrollTo(0, 0));
  for (const link of await page.locator('header a').all()) {
    await expect(link).toBeInViewport();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  }
  await expect(page.locator('header a')).toHaveCount(8);
  const pinned = await page.evaluate(() =>
    [...document.querySelectorAll('body *:not(.skip)')].filter((element) => ['sticky', 'fixed'].includes(getComputedStyle(element).position)).length,
  );
  expect(pinned).toBe(0);
});

test('the keyboard alone reaches and works every control, with a visible focus', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  /** Tabs until the focused element matches. */
  const tabTo = async (selector: string, key = 'Tab') => {
    for (let presses = 0; presses < 200; presses++) {
      await page.keyboard.press(key);
      if (await page.evaluate((wanted) => document.activeElement!.matches(wanted), selector)) {
        const outline = await page.evaluate(() => {
          const style = getComputedStyle(document.activeElement!);
          return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
        });
        expect(outline, `no focus outline on ${selector}`).toBe(true);
        return;
      }
    }
    throw new Error(`Tab never reached ${selector}`);
  };
  await tabTo('.to-map');
  await tabTo('[data-route] a[href="#step-3"]');
  await page.keyboard.press('Enter');
  await expectStep(page, 3);
  await tabTo('[data-lens-select]');
  await page.keyboard.press('c');
  await expect(page.locator('[data-lens-count]')).toContainText('documented on');
  await tabTo('[data-clear]');
  await tabTo('[data-map] [data-node="nvd"]');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-panel-title]')).toHaveText('NVD');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-panel-title]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-panel-title]')).toHaveCount(1);
  await tabTo('[data-clear]', 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-panel-title]')).toHaveCount(0);
  await tabTo('[data-select]');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-panel-title]')).toBeFocused();
});

test('every state has a symbol and a word, and the panel shows seven effects', async ({ page }) => {
  await open(page);
  const bare = await page.evaluate(() =>
    [...document.querySelectorAll('.card .state, .card .changed, .stood .status, .badge')]
      .filter((element) => !element.querySelector('[aria-hidden="true"]')?.textContent?.trim() || !/\p{L}{2,}/u.test(element.textContent!))
      .map((element) => element.outerHTML),
  );
  expect(bare).toEqual([]);
  await expect(page.locator('.stood .status')).toHaveText(['✓ OK', '! Degraded', '! Degraded', '○ Missing', '≈ Diluted']);
  await page.locator('[data-map] [data-hit="mitre-cve--nvd"]').first().dispatchEvent('click');
  await expect(page.locator('[data-panel-region] .effects > div')).toHaveCount(7);
  await expect(page.locator('[data-panel-region] q')).toHaveCount(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('every step, text and card can be read, and the list of flows opens', async ({ page }) => {
    for (const size of [WIDE, PHONE]) {
      await page.setViewportSize(size);
      await page.goto('./');
      for (const step of STEPS) {
        const article = page.locator(`#step-${step}`);
        await expect(article.locator('h2')).toBeVisible();
        await expect(article.locator('.body')).toBeVisible();
        await expect(article.locator('.card')).toBeVisible();
      }
      await expect(page.locator('[data-next]')).toBeHidden();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      await page.locator('.hop-list summary').click();
      await expect(page.locator('.hop-list li').first()).toBeVisible();
    }
    await page.screenshot({ path: 'test-results/screenshots/home-390-no-script.png', fullPage: true });
  });
});

test('asks nothing of any other server, and logs no error', async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(new URL(baseURL!).origin)) elsewhere.push(request.url());
  });
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await page.locator('[data-next]').click();
  await page.locator('[data-map] [data-node="nvd"] .name').first().click();
  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});
