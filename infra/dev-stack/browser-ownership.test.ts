import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, type Page, type Route } from 'playwright';
import { qualifyOwnershipTransfer, type Phase4Assertion } from './browser-phase4.ts';
import { openFormerOwnerChat } from './browser-former-owner.ts';
import { phase4JourneyScope } from './journey-guard.ts';

function preservesNightlyScope() {
  assert.equal(phase4JourneyScope('nightly-20261023T232200-run'), 'groups');
  assert.equal(phase4JourneyScope('fresh-1'), 'all');
  assert.equal(phase4JourneyScope('repeat-1'), 'all');
}

test('nightly checks keep their groups-only scope', preservesNightlyScope);

async function refusesAnAdminFixture() {
  const assertions: Phase4Assertion[] = [];
  async function get() {
    function status() {
      return 200;
    }
    async function json() {
      return { owners: [{ memberId: 'separate-owner', role: 'owner' }],
        viewer: { memberId: 'zitadel-owner', role: 'admin' } };
    }
    return { status, json };
  }
  function url() {
    return 'http://fixture.invalid/org/people/owners';
  }
  const page = { request: { get }, url } as unknown as Page;
  const options = { assertions } as Parameters<typeof qualifyOwnershipTransfer>[0];
  async function runJourney() {
    await qualifyOwnershipTransfer(options, page, '/unused', page, earlierChat);
  }
  await assert.rejects(runJourney, /requires a current Owner/);
  assert.equal(assertions.some(isUnprovedOwnership), false);
}

function isUnprovedOwnership(assertion: Phase4Assertion): boolean {
  return assertion.id === 'ownership.transfer' && assertion.status === 'NOT PROVEN';
}

test('ownership qualification refuses an Admin fixture instead of silently skipping',
  refusesAnAdminFixture);

async function preparesAndRestoresSavedAccounts() {
  const { prepareOwnershipJourney, restoreOwnershipJourney } =
    await import('./ownership-fixture.ts');
  const roles = new Map<string, string>([
    ['jente-rosseel', 'owner'], ['zitadel-owner', 'admin'], ['zitadel-member', 'member'],
  ]);
  const commands: Array<{ actor: string; action: string; target?: string }> = [];
  let sequence = 1;
  function client(actor: string) {
    function reply(body: unknown) {
      function status() {
        return 200;
      }
      async function json() {
        return body;
      }
      return { status, json };
    }
    async function get(url: string) {
      if (url.includes('/changes/')) {
        return reply({ projection: { content: 'current', iam: 'current' } });
      }
      if (url.endsWith('/api/ownership')) {
        const owners = [];
        for (const [memberId, role] of roles) {
          if (role === 'owner') owners.push({ memberId, role });
        }
        return reply({ sequence, owners, viewer: { memberId: actor, role: roles.get(actor) } });
      }
      const target = url.split('/').at(-1)!;
      return reply({ memberSequence: sequence, role: roles.get(target) });
    }
    async function post(url: string, options: { data: Record<string, unknown> }) {
      const data = options.data;
      assert.equal(data['expectedSequence'], sequence, 'Use the latest saved position');
      assert(['owner', 'admin'].includes(roles.get(actor)!));
      if (url.endsWith('/role')) {
        const target = url.split('/').at(-2)!;
        assert.notEqual(roles.get(target), 'owner', 'Never demote through the member stream');
        roles.set(target, String(data['newRole']));
        commands.push({ actor, action: 'role', target });
      } else {
        assert.equal(roles.get(actor), 'owner', 'Only an owner may change ownership');
        if (data['action'] === 'transfer') {
          const target = String(data['successorId']);
          roles.set(target, 'owner');
          commands.push({ actor, action: 'transfer', target });
        } else {
          const currentOwners = [];
          for (const [memberId, role] of roles) {
            if (role === 'owner') currentOwners.push(memberId);
          }
          assert(currentOwners.length > 1, 'Never leave the fixture without an owner');
          roles.set(actor, 'admin');
          commands.push({ actor, action: 'step_down' });
        }
      }
      sequence += 1;
      return reply({ status: 'appended' });
    }
    return { get, post } as unknown as import('playwright').APIRequestContext;
  }
  const separate = client('jente-rosseel');
  const owner = client('zitadel-owner');
  const member = client('zitadel-member');
  for (let attempt = 0; attempt < 2; attempt++) {
    await prepareOwnershipJourney(separate, owner, 'http://fixture.invalid');
    assert.equal(roles.get('jente-rosseel'), 'admin');
    assert.equal(roles.get('zitadel-owner'), 'owner');
    // Stand in for the browser's reviewed appointment, step-down and Member role change.
    roles.set('zitadel-member', 'owner');
    roles.set('zitadel-owner', 'member');
    await restoreOwnershipJourney(separate, member, 'http://fixture.invalid');
    assert.deepEqual([...roles], [
      ['jente-rosseel', 'owner'], ['zitadel-owner', 'admin'], ['zitadel-member', 'member'],
    ]);
  }
  assert.deepEqual(commands.slice(0, 2), [
    { actor: 'jente-rosseel', action: 'transfer', target: 'zitadel-owner' },
    { actor: 'jente-rosseel', action: 'step_down' },
  ]);
  assert.equal(commands.length, 12, 'Each repeat prepares and restores through six commands');
}

test('ownership fixture uses authorised commands and restores accounts for a saved-data repeat',
  preparesAndRestoresSavedAccounts);

async function doesNotReuseAnEarlierTransfer() {
  const { ownershipTransferEvent } = await import('./browser-phase4.ts');
  async function* readStream() {
    yield { event: { silo: 'test', type: 'ownership.transferred', commandId: 'earlier-attempt',
      data: { memberId: 'zitadel-member', transferredBy: 'zitadel-owner' } } };
  }
  const store = { readStream } as unknown as import('@opencrane/event-store/jetstream').EventStore;
  async function readCurrentTransfer() {
    await ownershipTransferEvent(store, 'test', 'zitadel-member', 'zitadel-owner',
      'current-attempt');
  }
  await assert.rejects(readCurrentTransfer, /No ownership transfer/);
}

test('saved-data evidence cannot use an earlier ownership transfer as the current result',
  doesNotReuseAnEarlierTransfer);

async function toleratesAStatusControlThatHasGone() {
  const { clickStatusWhenEnabled } = await import('./browser-phase4.ts');
  async function count() {
    return 1;
  }
  async function isEnabled() {
    throw new Error('The status button was removed after the count');
  }
  async function evaluateAll(check: (elements: Element[]) => boolean) {
    return check([]);
  }
  const button = { count, isEnabled, evaluateAll } as unknown as import('playwright').Locator;
  assert.equal(await clickStatusWhenEnabled(button), false,
    'A completed change may remove its read-only status control');
}

test('a status control that disappears after completion does not fail the journey',
  toleratesAStatusControlThatHasGone);


async function activatesOnlyAnAvailableStatusControl() {
  const { clickStatusWhenEnabled } = await import('./browser-phase4.ts');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.setContent('<button disabled>Check status</button><output>0</output>');
    await page.evaluate(installStatusCounter);
    const control = page.getByRole('button', { name: 'Check status', exact: true });
    assert.equal(await clickStatusWhenEnabled(control), false);
    assert.equal(await page.locator('output').innerText(), '0');
    await page.evaluate(enableStatusControl);
    assert.equal(await clickStatusWhenEnabled(control), true);
    assert.equal(await page.locator('output').innerText(), '1');
    assert.equal(await clickStatusWhenEnabled(control), false);
  } finally {
    await browser.close();
  }
}

function installStatusCounter() {
  const button = document.querySelector('button');
  const output = document.querySelector('output');
  if (!button || !output) throw new Error('The status fixture is missing');
  function recordClick() {
    if (!button || !output) throw new Error('The status fixture was removed too early');
    output.textContent = String(Number(output.textContent) + 1);
    button.remove();
  }
  button.addEventListener('click', recordClick);
}

function enableStatusControl() {
  const button = document.querySelector('button');
  if (!button) throw new Error('The status control is missing');
  button.disabled = false;
}

test('status checks ignore disabled or removed controls and activate an available control once',
  activatesOnlyAnAvailableStatusControl);


async function readsTheSavedStepDownThroughItsStatusButton() {
  const { waitForOwnershipMessage } = await import('./browser-phase4.ts');
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const page = await browser.newPage();
    await page.setContent('<button>Check status</button><strong>Applying</strong>');
    await page.evaluate(installStepDownStatus);
    await waitForOwnershipMessage(page, 'You are now an Admin', 1_000);
    assert.equal(await page.getByRole('button').count(), 0);
    assert.equal(await page.locator('strong').innerText(), 'You are now an Admin');
  } finally {
    await browser.close();
  }
}

function installStepDownStatus() {
  const button = document.querySelector('button');
  const status = document.querySelector('strong');
  if (!button || !status) throw new Error('The step-down fixture is missing');
  function readSavedStepDown() {
    if (!button || !status) throw new Error('The step-down fixture was removed too early');
    status.textContent = 'You are now an Admin';
    button.remove();
  }
  button.addEventListener('click', readSavedStepDown);
}

test('a saved step-down is read through Check status before expecting the confirmed screen',
  readsTheSavedStepDownThroughItsStatusButton);

const earlierChat = {
  conversationId: 'new-direct',
  memberMessage: 'Are you free on Tuesday?',
  ownerMessage: 'Yes, after lunch.',
};

async function reopenAfterHandover(workspace: string, attributes = '', exchange = earlierChat) {
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    const page = await browser.newPage();
    const origin = 'http://fixture.invalid';
    page.setDefaultTimeout(2_000);
    const pages = new Map([
      ['/workspace', workspace
        + '<a href="/workspace/conversations">Recent conversations</a>'],
      ['/workspace/conversations', '<a href="/workspace/direct?conversation=older">Direct chat</a>'
        + '<a href="/workspace/direct?conversation=new-direct">Direct chat</a>'],
      ['/workspace/direct?conversation=new-direct', '<section class="transcript">'
        + '<p>Are you free on Tuesday?</p><p>Yes, after lunch.</p></section>'
        + `<label>Message<textarea ${attributes}></textarea></label>`],
    ]);
    async function respond(route: Route) {
      const link = new URL(route.request().url());
      const body = pages.get(link.pathname + link.search);
      if (!body) return route.abort();
      await route.fulfill({ contentType: 'text/html', body });
    }
    await page.route('**/*', respond);
    await openFormerOwnerChat(page, origin, exchange);
    assert.equal(page.url(), origin + '/workspace/direct?conversation=new-direct');
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    assert(await composer.isEditable());
    assert.equal(await composer.inputValue(), '');
  } finally {
    await browser.close();
  }
}

async function reopensAfterSkipping() {
  await reopenAfterHandover('<a href="/welcome">Finish welcome</a>');
}

const assistantComposer = '<label>Message your agent<textarea></textarea></label>';

async function reopensAfterWelcome() {
  await reopenAfterHandover(assistantComposer);
}

async function refusesAnEarlierReply() {
  const current = { ...earlierChat, ownerMessage: 'A different reply from this run' };
  await assert.rejects(reopenAfterHandover(assistantComposer, '', current),
    /A different reply from this run/);
}

async function refusesReadOnlyChat() {
  await assert.rejects(reopenAfterHandover(assistantComposer, 'readonly'), /editable direct chat/);
}

test('a former owner who skipped welcome can reopen the same direct exchange', reopensAfterSkipping);
test('a personal composer cannot replace the earlier direct exchange', reopensAfterWelcome);
test('an older reply cannot stand in for the current conversation', refusesAnEarlierReply);
test('a read-only direct chat cannot prove the former owner can reply', refusesReadOnlyChat);
