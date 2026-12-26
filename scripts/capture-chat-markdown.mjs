/** @file Check formatted agent replies in Chromium at desktop and phone widths. */

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { chatFixture } from './chat-fixture.mjs';
import { serveWebBuild } from './serve-web-build.mjs';
import { pageHasNoOverflow, waitForFonts } from './visual-helpers.mjs';

const output = resolve('docs/process/chat-markdown-1');
const build = resolve('apps/web/dist/web/browser');
const reply = '# A clear plan\n\nUse **small steps** and *check each result*. '
  + 'Read the [guide](https://example.test/guide) or use `status`. Source [1]\n\n'
  + '- Review the request\n- Prepare the reply\n\n1. Check the details\n2. Share the result\n\n'
  + '> Keep the next step clear.\n\n```ts\nconst ready = true;\n```\n\n'
  + '```mermaid\ngraph LR\n  Request --> Reply\n```\n\n'
  + '<img src=x onerror=alert(1)> [Unsafe link](javascript:alert)';

/** Restrict each check to the agent's reply. Member messages use the same renderer. */
function agentMarkdown(page)
{
  const options = { name: 'Agent reply', exact: true };
  const article = page.getByRole('article', options);
  return article.locator('oc-assistant-markdown');
}

/** Use the local production build for every page request. */
async function serveAssets(route)
{
  await serveWebBuild(route, build);
}

/** Check that the transcript fits the available width. */
function transcriptHasNoOverflow(element)
{
  return element.scrollWidth <= element.clientWidth;
}

/** Check rendered Markdown and browser clipboard feedback at one width. */
async function capture(browser, width)
{
  const page = await browser.newPage({ viewport: { width, height: 1100 },
    reducedMotion: 'reduce' });
  try {
    await page.route('**/*', serveAssets);
    const fixture = await chatFixture(page, 'empty-selected');
    const question = fixture.add('message.posted',
      { text: 'Please show the plan with examples.', authorId: 'me' });
    fixture.add('agent.turn_started', { turnId: question.id });
    fixture.add('agent.message_delta', { turnId: question.id, messageId: 'reply', text: reply });
    fixture.add('agent.turn_completed', { turnId: question.id });
    await page.goto('https://markdown.opencrane.test/workspace?conversation=chat');
    const markdown = agentMarkdown(page);
    await markdown.getByRole('heading', { name: 'A clear plan' }).waitFor();
    await page.evaluate(waitForFonts);
    const drawing = markdown.getByRole('img', { name: 'Diagram' });
    await drawing.waitFor();
    const image = await drawing.getAttribute('src');
    assert.match(image, /^data:image\/svg\+xml;base64,/u);
    assert.equal(await markdown.locator('pre').count(), 1);
    assert.equal(await markdown.locator('img').count(), 1);
    assert.equal(await markdown.locator('script, iframe, svg').count(), 0);
    assert.equal(await markdown.locator('a').count(), 1);
    assert(await page.evaluate(pageHasNoOverflow));
    assert(await page.locator('.transcript').evaluate(transcriptHasNoOverflow));
    await markdown.scrollIntoViewIfNeeded();
    await page.locator('.transcript').evaluate(scrollToStart);
    await page.screenshot({ path: resolve(output, `reply-${width}.png`), fullPage: true });
    await page.evaluate(installClipboard, true);
    await markdown.getByRole('button', { name: 'Copy code' }).click();
    await markdown.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
    await page.screenshot({ path: resolve(output, `copied-${width}.png`), fullPage: true });
    await page.evaluate(installClipboard, false);
    await markdown.getByRole('button', { name: 'Copy code' }).click();
    await markdown.getByText('Could not copy. Try again.').waitFor();
    await page.screenshot({ path: resolve(output, `copy-refused-${width}.png`), fullPage: true });
  } finally {
    await page.close();
  }
}

/** Let the page exercise a successful copy and a refusal. */
function installClipboard(allowed)
{
  /** Return the configured browser response without copying to the system clipboard. */
  function writeText()
  {
    if (allowed)
      return Promise.resolve();
    return Promise.reject(new Error('Refused'));
  }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
}

/** Check streamed text, indentation and copy feedback after a new message fragment. */
async function captureRegressions(browser, width)
{
  const page = await browser.newPage({ viewport: { width, height: 1100 },
    reducedMotion: 'reduce' });
  try {
    await page.route('**/*', serveAssets);
    const fixture = await chatFixture(page, 'empty-selected');
    const question = fixture.add('message.posted',
      { text: 'Show the formatting and interactive card.', authorId: 'me' });
    fixture.add('agent.turn_started', { turnId: question.id });
    const code = 'keep\n    ```\n    [outside](https://example.test)';
    const text = '**first\nsecond**\n\n```text\n' + code + '\n```\n\n'
      + '```a2ui\n{}\n```\n\nThe reply continues.';
    fixture.add('agent.message_delta', { turnId: question.id, messageId: 'reply', text });
    await page.goto('https://markdown.opencrane.test/workspace?conversation=chat');
    const markdown = agentMarkdown(page);
    await markdown.locator('.a2ui .agent-badge').waitFor();
    await page.evaluate(waitForFonts);
    assert.equal(await markdown.locator('strong').textContent(), 'first\nsecond');
    assert.equal(await markdown.locator('pre code').textContent(), code);
    assert.equal(await markdown.locator('a').count(), 0);
    await page.evaluate(installClipboard, true);
    await markdown.getByRole('button', { name: 'Copy code' }).click();
    await markdown.getByRole('status').filter({ hasText: 'Copied' }).waitFor();
    fixture.add('agent.message_delta',
      { turnId: question.id, messageId: 'reply', text: ' More text arrives.' });
    await markdown.getByText('The reply continues. More text arrives.').waitFor();
    assert.equal(await markdown.getByRole('status').textContent(), 'Copied');
    assert(await page.evaluate(pageHasNoOverflow));
    await page.screenshot({ path: resolve(output, `regressions-${width}.png`), fullPage: true });
  } finally {
    await page.close();
  }
}

/** Start each capture at the top of the transcript. */
function scrollToStart(element)
{
  element.scrollTop = 0;
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [1280, 390]) {
    await capture(browser, width);
    await captureRegressions(browser, width);
  }
} finally {
  await browser.close();
}
console.log('PASS: intercepted Markdown replies at 1280 and 390 px.');
