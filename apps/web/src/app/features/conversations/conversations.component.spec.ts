import { TestBed } from '@angular/core/testing';
import { chatListWithWelcomeSchema } from '@opencrane/protocol-chat-directory';
import { dialogFixture } from '../../../../test/support/dialog-fixture';
import { fixtureElement } from '../../../../test/support/fixture-element';
import { ConversationsComponent } from './conversations.component';

const dialogs = dialogFixture();
const emptyPage = chatListWithWelcomeSchema.parse({ rows: [], nextCursor: null });

beforeEach(dialogs.install);
afterEach(resetConversations);

/** Put back the shared browser fixtures after leaving the conversation list. */
function resetConversations(): void
{
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  dialogs.restore();
  history.replaceState({}, '', '/');
}

/** Give each section its own response body. */
function readSection(): Promise<Response>
{
  return Promise.resolve(Response.json(emptyPage));
}

/** Only a change of section or an explicit dismissal closes the phone menu. */
async function closeNavigation(): Promise<void>
{
  history.replaceState({}, '', '/workspace/conversations');
  const reads = vi.spyOn(globalThis, 'fetch');
  reads.mockImplementation(readSection);
  const fixture = TestBed.createComponent(ConversationsComponent);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const menu = root.querySelector<HTMLButtonElement>('.menu-toggle');
  const dismiss = root.querySelector<HTMLButtonElement>('[aria-label="Close navigation"]');
  const [recent, archived] = root.querySelectorAll<HTMLButtonElement>('.sections button');
  if (!menu || !dismiss || !recent || !archived)
    throw new Error('Missing navigation controls');

  menu.click();
  await fixture.whenStable();
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  dismiss.click();
  await fixture.whenStable();
  expect(menu.getAttribute('aria-expanded')).toBe('false');

  menu.click();
  await fixture.whenStable();
  recent.click();
  await fixture.whenStable();
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  expect(reads).toHaveBeenCalledOnce();
  archived.click();
  await fixture.whenStable();
  expect(menu.getAttribute('aria-expanded')).toBe('false');
  expect(location.search).toBe('?section=archived');
  expect(reads).toHaveBeenCalledTimes(2);
}

it('closes the phone menu on dismissal or a different section', closeNavigation);
