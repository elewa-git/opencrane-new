import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { setImmediate as nextEventLoopTurn } from 'node:timers/promises';
import { chromium } from 'playwright';
import { uploadPdf } from '../../tests/fixtures/files/src/upload-pdf.ts';
import { developmentWebsiteReady } from './web-server.mjs';

async function unusedPort() {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  function close(done) {
    reservation.close(done);
  }
  await new Promise(close);
  return port;
}

/**
 * Explain an early exit while the parent is still waiting for the development website.
 */
async function rejectOnEarlyExit(child, options) {
  const [exitCode, signal] = await once(child, 'exit', options);
  throw new Error(`Development website exited before readiness (${signal ?? exitCode})`);
}

/**
 * Wait for Angular to finish starting before making a single HTTP request.
 */
async function waitForWebsite(origin, child, output) {
  const deadline = AbortSignal.timeout(300_000);
  const listeners = new AbortController();
  const options = { signal: AbortSignal.any([deadline, listeners.signal]) };
  try {
    const ready = once(child, 'message', options);
    const exited = rejectOnEarlyExit(child, options);
    const [message] = await Promise.race([ready, exited]);
    assert.equal(message, developmentWebsiteReady);
  } catch (cause) {
    throw new Error(`Development website did not start: ${output()}`, { cause });
  } finally {
    listeners.abort();
  }

  const response = await fetch(origin, { signal: deadline });
  assert.ok(response.ok, `Development website returned HTTP ${response.status}: ${output()}`);
  return response;
}

/**
 * Wait for both the child and its output streams to close, even if it fails to spawn.
 */
function websiteClosed(child) {
  function waitForClose(done) {
    child.once('close', done);
  }
  return new Promise(waitForClose);
}

test('the development website is fetched once, after the child reports readiness', async (context) => {
  const child = new EventEmitter();
  child.exitCode = null;
  const origin = 'http://127.0.0.1:43210';
  const response = new Response('development page');
  function fetchWebsite() {
    return response;
  }
  const fetchMock = context.mock.method(globalThis, 'fetch', fetchWebsite);
  function output() {
    return 'child output';
  }

  const website = waitForWebsite(origin, child, output);
  await nextEventLoopTurn();
  const requestsBeforeReady = fetchMock.mock.callCount();
  child.emit('message', developmentWebsiteReady);

  assert.equal(await website, response);
  assert.equal(requestsBeforeReady, 0);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(fetchMock.mock.calls[0].arguments[0], origin);
});

test('the development website wait fails on an early child exit without fetching', async (context) => {
  const child = new EventEmitter();
  child.exitCode = null;
  function fetchWebsite() {
    return new Response('another process got the port');
  }
  const fetchMock = context.mock.method(globalThis, 'fetch', fetchWebsite);
  function output() {
    return 'child output';
  }

  const website = waitForWebsite('http://127.0.0.1:43210', child, output);
  child.exitCode = 42;
  child.emit('exit', 42, null);

  function isEarlyExitFailure(error) {
    assert.equal(error.message, 'Development website did not start: child output');
    assert.equal(error.cause?.message, 'Development website exited before readiness (42)');
    return true;
  }
  await assert.rejects(website, isEarlyExitFailure);
  assert.equal(fetchMock.mock.callCount(), 0);
});

function openPdf(bytes) {
  function previewResult(done) {
    function blocked(event) {
      done({ blocked: true, directive: event.violatedDirective,
        policy: event.originalPolicy, uri: event.blockedURI });
    }
    document.addEventListener('securitypolicyviolation', blocked, { once: true });
    const pdf = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
    const frame = document.createElement('iframe');
    frame.src = URL.createObjectURL(pdf);
    function loaded() {
      done({ blocked: false });
    }
    frame.addEventListener('load', loaded, { once: true });
    document.body.append(frame);
  }
  return new Promise(previewResult);
}

async function checksDevelopmentPreview() {
  const directory = await mkdtemp(`${tmpdir()}/development-preview-`);
  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  await writeFile(`${directory}/index.html`,
    '<html><head><meta name="opencrane-org" content=""></head><body></body></html>');
  await writeFile(`${directory}/proxy.json`, '{}');
  const args = [resolve('infra/dev-stack/web-server.mjs'), directory,
    String(port), 'example.test', `${directory}/proxy.json`, '--development'];
  const child = spawn(process.execPath, args, {
    env: { ...process.env, ORGANISATION_NAME: 'Acme <"&"> Sons', NG_BUILD_MAX_WORKERS: '2' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const closed = websiteClosed(child);
  let logs = '';
  function record(chunk) {
    logs += chunk.toString();
  }
  function output() {
    return logs;
  }
  child.stdout.on('data', record);
  child.stderr.on('data', record);
  let browser;
  try {
    const response = await waitForWebsite(origin, child, output);
    browser = await chromium.launch({ channel: 'chromium' });
    const page = await browser.newPage();
    await page.goto(origin);
    const policy = response.headers.get('content-security-policy');
    const preview = await page.evaluate(openPdf, [...uploadPdf()]);
    assert.equal(preview.blocked, false, `PDF preview blocked: ${JSON.stringify(preview)}; ${policy}`);
    const name = await page.locator('meta[name="opencrane-org"]').getAttribute('content');
    assert.equal(name, 'Acme <"&"> Sons');
    assert.match(await response.text(), /@vite\/client/u,
      'The secondary website must retain Angular development serving');
  } finally {
    try {
      await browser?.close();
    } finally {
      child.kill('SIGTERM');
      await closed;
      await rm(directory, { recursive: true, force: true });
    }
  }
}

test('the secondary development page serves the installation name and permits the native PDF preview',
  { timeout: 360_000 }, checksDevelopmentPreview);
