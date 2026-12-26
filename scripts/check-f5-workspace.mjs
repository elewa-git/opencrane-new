import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { chatFixture } from './chat-fixture.mjs';
import { serveWebBuild } from './serve-web-build.mjs';
import { outline, pageHasNoOverflow, waitForFonts } from './visual-helpers.mjs';

const output = resolve('docs/process/f5-workspace');
const build = resolve('apps/web/dist/web/browser');
const origin = 'https://f5.opencrane.test';
const captures = [];
const budgetStatus = {
  status: 'stopped', stopId: 'fixture-stop', calls: [],
  reasons: [{ scope: 'paying_group', period: 'monthly', cause: 'bound_refused',
    resetAt: '2026-11-01T00:00:00Z', remedy: 'ask_admin_or_wait', limitCents: 20000 }],
  work: [{ turnId: 'event-2', execution: 'ended' }],
  positions: { stop: 3, turn: 4, conversation: 5, computer: 6, budget: 7 },
};
async function serveAssets(route) {
  await serveWebBuild(route, build);
}

async function serveScreenshotThumbnail(route) {
  const url = new URL(route.request().url());
  const path = url.searchParams.get('path');
  if (path === 'uploads/chat/screen/quarterly-screen-capture.png') {
    const screenshot = '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900">'
      + '<rect width="1440" height="900" fill="#172a2d"/>'
      + '<rect x="80" y="76" width="1280" height="64" rx="8" fill="#e4f6f9"/>'
      + '<rect x="80" y="176" width="800" height="560" rx="8" fill="#fbfcfc"/>'
      + '<rect x="920" y="176" width="440" height="260" rx="8" fill="#9fdde8"/>'
      + '</svg>';
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: screenshot });
    return;
  }
  await route.fulfill({ status: 404 });
}

function focused(node) {
  return node === globalThis.document.activeElement;
}

function panelAnimation(node) {
  const style = globalThis.getComputedStyle(node);
  return style.animationName;
}

function agentBadgeStyle(node) {
  const style = globalThis.getComputedStyle(node);
  return {
    background: style.backgroundColor,
    fontFamily: style.fontFamily,
    padding: style.padding,
  };
}

async function scrollTranscriptToLatest(page) {
  const transcript = page.locator('.transcript');
  await transcript.evaluate(scrollElementToLatest);
  await page.evaluate(waitForAnimationFrame);
}

function scrollElementToLatest(element) {
  element.scrollTop = element.scrollHeight;
}

function waitForAnimationFrame() {
  function finishAtNextFrame(resolve) {
    globalThis.requestAnimationFrame(resolve);
  }
  return new Promise(finishAtNextFrame);
}

async function checkDirectChatLink(page, width) {
  if (width < 700) {
    await page.getByRole('button', { name: 'Open session navigation' }).click();
  }
  const links = page.locator('a[href="/workspace/direct"]:visible');
  await links.first().waitFor({ state: 'visible' });
  assert.equal(await links.count(), 1, 'Show one direct chat entry in the visible navigation');
  const bounds = await links.first().boundingBox();
  assert(bounds && bounds.height >= 44, 'The direct chat entry needs a 44px target');
  if (width < 700) await page.keyboard.press('Escape');
}

async function capture(page, name, width, motion) {
  assert(await page.locator('html').evaluate(pageHasNoOverflow), 'No horizontal overflow');
  const filename = `${name}-${width}-${motion}.png`;
  await page.screenshot({ path: `${output}/${filename}`, fullPage: true });
  captures.push(filename);
}

/** Follow a failed command from its keyboard disclosure to the saved result and back. */
async function checkToolAndBudget(page)
{
  const toolLine = page.locator('oc-tool-activity-line').first();
  await toolLine.waitFor();
  const button = toolLine.locator('.tool-line');
  const commandLabel = 'Ran a command · Failed (exit code 1)';
  assert.equal((await button.textContent())?.trim(), commandLabel);
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  await button.focus();
  assert.deepEqual(await button.evaluate(outline),
    ['2px', 'rgb(10, 132, 151)', '2px']);
  await page.keyboard.press('Enter');
  const details = toolLine.getByRole('region', { name: commandLabel, exact: true });
  await details.waitFor();
  assert.equal(await details.getByRole('button', { name: /retry/i }).count(), 0,
    'Tool details do not suggest a fresh message retry');
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.equal(await button.getAttribute('aria-controls'), await details.getAttribute('id'));
  const result = details.getByText('Failed (exit code 1)', { exact: true });
  assert(await result.isVisible(), 'Show the recorded exit code in the details');
  assert.equal(await details.locator('[data-state="failed"]').count(), 0);
  assert((await button.innerHTML()).includes('data-state="failed"'));
  assert(await button.evaluate(focused), 'The inline details keep focus on the command');
  await page.keyboard.press('Enter');
  await details.waitFor({ state: 'hidden' });
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert(await button.evaluate(focused), 'Closing details keeps focus on the command');
  await page.getByText('Reply failed', { exact: true }).waitFor();

  const budgetNotice = page.locator('oc-budget-stop-notice');
  await budgetNotice.waitFor();
  await budgetNotice.getByText('Group monthly limit reached: €200.00.').waitFor();
  const budgetCopy = await budgetNotice.textContent();
  assert(budgetCopy?.includes('Stopped — spending limit'));
  assert((await budgetNotice.textContent())?.includes('Resets 1 Nov 2026, 00:00 UTC.'));
  assert.equal(await budgetNotice.getByRole('alert').count(), 0);
  assert.equal(await budgetNotice.getByRole('button', { name: 'Check again' }).count(), 0);
}

async function checkFileCard(page, width) {
  const assistantCard = page.locator('oc-conversation-file-card:has(.file-card.created)');
  await assistantCard.waitFor();
  assert((await assistantCard.innerText()).includes('quarterly-board-pack.xlsx'));
  const assistantBadge = assistantCard.locator('.file-card .agent-badge');
  const badgeStyle = await assistantBadge.evaluate(agentBadgeStyle);
  assert.equal(badgeStyle.background, 'rgb(238, 250, 252)');
  assert(badgeStyle.fontFamily.includes('DM Mono'));
  assert.equal(badgeStyle.padding, '2px 4px');
  assert.equal(await assistantCard.getByRole('link', { name: /Download/ }).count(), 0);
  const screenshotCard = page.locator('oc-conversation-file-card').filter({
    hasText: 'quarterly-screen-capture.png',
  });
  const download = screenshotCard.getByRole('link', {
    name: 'Download quarterly-screen-capture.png',
  });
  const screenshotThumbnail = screenshotCard.locator('.screenshot-thumbnail');
  assert(await screenshotThumbnail.evaluate(imageHasLoaded), 'Screenshot thumbnail has an image');
  const filesButton = assistantCard.getByRole('button', { name: 'Open session files' });
  const href = await download.getAttribute('href');
  assert(href?.includes('uploads%2Fchat%2Fscreen%2Fquarterly-screen-capture.png'));
  if (width === 390) {
    const open = assistantCard.getByRole('button', {
      name: 'Open quarterly-board-pack.xlsx',
    });
    assert((await open.boundingBox()).height >= 44);
    assert((await filesButton.boundingBox()).height >= 44);
    assert((await assistantCard.locator('.file-name').boundingBox()).width > 80);
    const screenshotOpen = screenshotCard.getByRole('button', {
      name: 'Open preview of quarterly-screen-capture.png',
    });
    assert((await screenshotOpen.boundingBox()).height >= 44);
    assert((await download.boundingBox()).height >= 44);
    assert((await screenshotCard.locator('.file-name').boundingBox()).width > 80);
  }
  if (width === 320) {
    assert((await assistantCard.locator('.file-name').boundingBox()).width > 80);
    assert((await screenshotCard.locator('.file-name').boundingBox()).width > 80);
  }
}

async function imageHasLoaded(image) {
  await image.decode();
  return image.naturalWidth > 0;
}

/** Distinguish a failed history read from lost access or a new, empty conversation. */
async function checkReadFailures(browser)
{
  for (const status of [500, 503, 403]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route(`${origin}/**`, serveAssets);
    await chatFixture(page, `read-${status}`);
    await page.goto(`${origin}/workspace?conversation=chat`);
    if (status === 403) {
      await page.getByText('You no longer have access').waitFor();
    } else {
      const warning = page.getByRole('status').filter({ hasText: "Couldn't load newer messages" });
      await warning.waitFor();
      assert.equal(await warning.getAttribute('aria-live'), 'polite');
      const retry = warning.getByRole('button', { name: 'Try again', exact: true });
      assert(await retry.isVisible(), 'A failed history read offers another attempt');
    }
    assert.equal(await page.getByText('No messages yet', { exact: true }).count(), 0);
    assert.equal(await page.getByText('No screenshots yet', { exact: true }).count(), 0);
    await page.close();
  }
}

async function checkStreamingLayout(browser, width, motion) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    reducedMotion: motion,
  });
  await page.route(`${origin}/**`, serveAssets);
  await chatFixture(page, 'streaming');
  await page.goto(`${origin}/workspace?conversation=chat`);
  const stopButton = page.locator('oc-chat-composer')
    .getByRole('button', { name: 'Stop', exact: true });
  await stopButton.waitFor();
  assert.equal(await stopButton.evaluate(button => button.scrollWidth <= button.clientWidth), true);
  await capture(page, 'streaming', width, motion);
  await page.close();
}

async function checkPhonePanel(page, motion) {
  const opener = page.getByRole('button', { name: 'Session panel' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Session', exact: true });
  await panel.waitFor();
  assert.equal(await panel.locator('.panel-header').count(), 0);
  assert.equal(await panel.locator(':scope > .body > :first-child').getAttribute('class'),
    'panel-tabs');
  assert(await panel.getByRole('tab', { name: /Files/ }).isVisible());
  assert(await panel.getByRole('tab', { name: /Activity/ }).isVisible());
  assert(await panel.getByText('No screenshots yet', { exact: true }).isVisible());
  const panelCopy = await panel.textContent();
  assert(!panelCopy?.includes('Decisions'));
  assert(!panelCopy?.includes('People'));
  const expectedAnimation = motion === 'reduce' ? 'none' : 'oc-hinge';
  assert.equal(await panel.evaluate(panelAnimation), expectedAnimation);
  await capture(page, 'phone-panel', 390, motion);
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  assert(await opener.evaluate(focused), 'Escape returns focus to the panel opener');
}

const browser = await chromium.launch();
try {
  await mkdir(output, { recursive: true });
  for (const width of [1280, 390, 320]) {
    for (const motion of ['no-preference', 'reduce']) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: motion });
      await page.route(`${origin}/**`, serveAssets);
      await chatFixture(page, 'empty-selected');
      await page.goto(`${origin}/workspace?conversation=chat`);
      await page.locator('oc-chat-composer').waitFor();
      await checkDirectChatLink(page, width);
      await page.evaluate(waitForFonts);
      if (width === 390) {
        const emptyMessage = page.getByText('No messages yet', { exact: true });
        await emptyMessage.waitFor();
        assert(await emptyMessage.isVisible());
      }
      await capture(page, 'empty-workspace', width, motion);
      if (width === 390) {
        await checkPhonePanel(page, motion);
      }
      await page.close();

      const evidencePage = await browser.newPage({
        viewport: { width, height: 900 },
        reducedMotion: motion,
      });
      await evidencePage.route(`${origin}/**`, serveAssets);
      await chatFixture(evidencePage, 'workspace-evidence', { budgetStatus });
      await evidencePage.route('**/files/view?*', serveScreenshotThumbnail);
      await evidencePage.goto(`${origin}/workspace?conversation=chat`);
      await evidencePage.locator('oc-tool-activity-line').first().waitFor();
      await checkToolAndBudget(evidencePage);
      await checkFileCard(evidencePage, width);
      await evidencePage.evaluate(waitForFonts);
      await scrollTranscriptToLatest(evidencePage);
      await capture(evidencePage, 'workspace-effects', width, motion);
      await evidencePage.close();

      if (width < 700) {
        await checkStreamingLayout(browser, width, motion);
      }
    }
  }
  await checkReadFailures(browser);

  const result = {
    result: 'PASS',
    widths: [1280, 390, 320],
    motion: ['no-preference', 'reduce'],
    captures: captures.length,
    files: captures,
    environment: 'Built Angular assets; Chromium; intercepted protocol fixtures; no stack',
    frames: [
      'WRK-01-1280', 'WRK-01-390',
      'WRK-03-1280', 'WRK-03-390', 'WRK-04-1280', 'WRK-04-390',
      'WRK-80-1280', 'WRK-80-390', 'WRK-83-1280', 'WRK-83-390',
      'WRK-40-1280', 'WRK-40-390', 'WRK-41-1280', 'WRK-41-390',
      'WRK-42-1280', 'WRK-42-390', 'SPD-54-1280', 'SPD-54-390',
    ],
    checks: [
      'Sanitised tool line opens by keyboard and keeps a 2px focus ring',
      'Failed commands and turns show failure without offering a retry',
      'Budget stop shows the group limit, reset and stopped work',
      'Open conversations offer Download for your own uploads and screenshots',
      'Assistant file badges keep their colour, spacing and mono font',
      'Failed and refused reads never look like empty conversations',
      'Phone panel keeps Files and Activity tabs and closes with Escape',
      '44px phone file actions',
      'No horizontal overflow',
      'Reduced-motion panel entrance is immediate',
    ],
  };
  await writeFile(`${output}/visual.json`, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`PASS F5 workspace: ${captures.length} captures; 1280/390/320 and reduced motion`);
} finally {
  await browser.close();
}
