import { TestBed } from '@angular/core/testing';
import type { PersonalProfileRow } from '@opencrane/protocol/personal-connections/types';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { assistantChoice, readRevocation } from '../../../../../../test/support/tools/personal-tool-commands';
import type { ConnectionReply, ProfilePage }
  from '../../../../../../test/support/tools/personal-tool-replies.types';
import { ToolConnectionsComponent } from './tool-connections.component';

const saved: PersonalProfileRow = {
  serverId: 'odoo', profileId: 'alex', profileRevision: 3,
  controlRevision: 0, status: 'saved_unverified', generation: 1,
  adminBlocked: false, serverAvailable: true, callsAvailable: false,
  ownerKind: 'personal', selected: true,
};

/** Keep empty error bodies separate from profile details and saved changes. */
function response(value: ConnectionReply | undefined, status = 200): Promise<Response>
{
  return Promise.resolve(new Response(JSON.stringify(value ?? {}), { status }));
}

/** Label each page with its onward cursor while testing the original loading order. */
function page(rows: PersonalProfileRow[], next: string | null = null): ProfilePage
{
  return { rows, next, generation: 1, sequence: 4, complete: next === null };
}

function view(): { fixture: ReturnType<typeof TestBed.createComponent<ToolConnectionsComponent>>;
  element: HTMLElement } {
  const fixture = TestBed.createComponent(ToolConnectionsComponent);
  fixture.componentRef.setInput('serverId', 'odoo');
  fixture.componentRef.setInput('name', 'Orders');
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  return { fixture, element };
}

describe('My tools', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ToolConnectionsComponent] });
    sessionStorage.clear();
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) { this.removeAttribute('open'); },
    });
  });

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('shows loading, then an empty list', async () => {
    let finish!: (value: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => {
      finish = resolve;
    }));
    const { fixture, element } = view();
    expect(element.textContent).toContain('Loading');
    finish(new Response(JSON.stringify(page([]))));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('No saved connections');
    });
  });

  it('loads page two and keeps loaded rows when refresh fails', async () => {
    let reads = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (typeof url !== 'string' || !url.includes('/profiles?')) return response(undefined, 503);
      reads += 1;
      if (reads === 1) return response(page([saved], 'next'));
      if (reads === 2) {
        return response(page([{ ...saved, profileId: 'second', selected: false,
          adminBlocked: true }]));
      }
      return response({ status: 'unavailable' }, 503);
    });
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('[data-action="more"]')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('second');
      expect(element.textContent).toContain('Disabled by an administrator');
    });
    element.querySelector<HTMLButtonElement>('[data-action="refresh"]')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('last loaded');
      expect(element.textContent).toContain('alex');
      expect(element.textContent).toContain('second');
    });
    expect(element.textContent).toContain('Selection does not grant access');
  });

  it('shows no matches and clears protected rows after a refused read', async () => {
    let reads = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      reads += 1;
      return reads === 1 ? response(page([saved])) : response({ status: 'refused' }, 403);
    });
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    const search = element.querySelector<HTMLInputElement>('input[type="search"]');
    if (!search) throw new Error('Missing search');
    search.value = 'missing';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.textContent).toContain('No matches');
    element.querySelector<HTMLButtonElement>('[data-action="refresh"]')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Access changed');
      expect(element.textContent).not.toContain('alex');
    });
  });

  it('checks one revoke reference after an unknown reply and keeps 404 unknown', async () => {
    const requests: Array<{ url: string; body?: string }> = [];
    function serve(url: string | URL | Request, init?: RequestInit): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      const body = typeof init?.body === 'string' ? init.body : '';
      requests.push({ url: address, body });
      if (address.endsWith('/revoke')) return response(undefined, 503);
      if (address.endsWith('/changes/')) throw new Error('Missing reference');
      if (address.includes('/changes/')) return response(undefined, 404);
      if (address.endsWith('/alex')) return response(saved);
      return response(page([saved]));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Saved version');
    });
    element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    element.querySelector<HTMLButtonElement>('.danger')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Outcome unknown');
    });
    element.querySelector<HTMLButtonElement>('.notice button')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Still unknown');
    });
    const posts = requests.filter((request) => request.url.endsWith('/revoke'));
    expect(posts).toHaveLength(1);
    const { changeRef, expectedSequence } = readRevocation(posts[0]?.body);
    expect(changeRef).toBeTruthy();
    expect(expectedSequence).toBe(3);
    expect(requests.some((request) => request.url.endsWith(`/changes/${changeRef}`)))
      .toBe(true);
    expect(element.querySelector('.danger-outline')).toBeNull();
  });

  it('keeps the last chosen profile when detail replies arrive in reverse order', async () => {
    const second = { ...saved, profileId: 'bea', selected: false };
    let finishAlex!: (value: Response) => void;
    let finishBea!: (value: Response) => void;
    let postedUrl = '';
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.endsWith('/alex')) {
        return new Promise<Response>((resolve) => { finishAlex = resolve; });
      }
      if (address.endsWith('/bea')) {
        return new Promise<Response>((resolve) => { finishBea = resolve; });
      }
      if (address.endsWith('/revoke')) {
        postedUrl = address;
        return response(undefined, 503);
      }
      return response(page([saved, second]));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelectorAll('.profile')).toHaveLength(2);
    });
    const profiles = element.querySelectorAll<HTMLButtonElement>('.profile');
    profiles[0]?.click();
    profiles[1]?.click();
    finishBea(new Response(JSON.stringify(second)));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector('.detail h2')?.textContent).toContain('bea');
    });
    finishAlex(new Response(JSON.stringify(saved)));
    /** Let the late first read settle before checking which profile a revoke would affect. */
    function settleRead(resolve: () => void)
    {
      setTimeout(resolve, 0);
    }
    await new Promise<void>(settleRead);
    fixture.detectChanges();
    expect(element.querySelector('.detail h2')?.textContent).toContain('bea');
    element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    element.querySelector<HTMLButtonElement>('.danger')?.click();
    expect(postedUrl).toContain('/bea/revoke');
  });

  it('keeps an unknown revoke reference across navigation for a status check', async () => {
    const requests: string[] = [];
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      requests.push(address);
      if (address.endsWith('/revoke')) return response(undefined, 503);
      if (address.includes('/changes/')) return response(undefined, 404);
      if (address.endsWith('/alex')) return response(saved);
      return response(page([saved]));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const first = view();
    await vi.waitFor(() => {
      first.fixture.detectChanges();
      expect(first.element.querySelector('.profile')).not.toBeNull();
    });
    first.element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      first.fixture.detectChanges();
      expect(first.element.querySelector('.danger-outline')).not.toBeNull();
    });
    first.element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    first.element.querySelector<HTMLButtonElement>('.danger')?.click();
    await vi.waitFor(() => {
      first.fixture.detectChanges();
      expect(first.element.textContent).toContain('Outcome unknown');
    });
    const originalReference = first.element.querySelector('.notice code')?.textContent?.trim();
    expect(originalReference).toBeTruthy();
    expect(sessionStorage.getItem('my-tools-revoke:odoo')).toContain(originalReference);
    first.fixture.destroy();
    const second = view();
    await vi.waitFor(() => {
      second.fixture.detectChanges();
      expect(second.element.querySelector('.profile')).not.toBeNull();
    });
    expect(second.element.textContent).toContain(originalReference);
    second.element.querySelector<HTMLButtonElement>('.notice button')?.click();
    await vi.waitFor(() => {
      second.fixture.detectChanges();
      expect(second.element.textContent).toContain('Still unknown');
    });
    expect(requests.some((address) =>
      address.endsWith(`/alex/changes/${originalReference}`))).toBe(true);
    expect(requests.filter((address) => address.endsWith('/revoke'))).toHaveLength(1);
    expect(sessionStorage.getItem('my-tools-revoke:odoo')).toContain(originalReference);
  });

  it('names the tool and the saved profile in the revoke review', async () => {
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.endsWith('/alex')) return response(saved);
      return response(page([saved]));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector('.profile')).not.toBeNull();
    });
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.querySelector('.danger-outline')).not.toBeNull();
    });
    element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    const review = element.querySelector('dialog');
    expect(review?.textContent).toContain('Orders');
    expect(review?.textContent).toContain('alex');
  });

  it('accepts a matching revoke receipt and refreshes the safe detail', async () => {
    let revoked = false;
    function serve(url: string | URL | Request, init?: RequestInit): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.endsWith('/revoke')) {
        revoked = true;
        const { changeRef } = readRevocation(init?.body);
        return response({ status: 'revoked', changeRef, sequence: 4 });
      }
      const current: PersonalProfileRow = revoked ? { ...saved, status: 'unavailable',
        profileRevision: 4, generation: null } : saved;
      if (address.endsWith('/alex')) return response(current);
      return response(page([current]));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Saved version');
    });
    element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    element.querySelector<HTMLButtonElement>('.danger')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Connection revoked here');
      expect(element.textContent).toContain('Revoked or unavailable');
    });
    expect(element.querySelector('.danger-outline')).toBeNull();
  });

  it('ignores a late profile detail after membership is refused', async () => {
    let finishDetail!: (value: Response) => void;
    let listReads = 0;
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.endsWith('/alex')) {
        return new Promise<Response>((resolve) => { finishDetail = resolve; });
      }
      listReads += 1;
      if (listReads === 1) return response(page([saved]));
      return response({ status: 'refused' }, 403);
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    element.querySelector<HTMLButtonElement>('[data-action="refresh"]')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Access changed');
    });
    finishDetail(new Response(JSON.stringify(saved)));
    await Promise.resolve();
    fixture.detectChanges();
    expect(element.textContent).not.toContain('alex');
    expect(element.textContent).not.toContain('Saved version');
  });

  it('ignores a late list page after a detail read refuses membership', async () => {
    let finishPage!: (value: Response) => void;
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.includes('cursor=')) {
        return new Promise<Response>((resolve) => { finishPage = resolve; });
      }
      if (address.endsWith('/alex')) return response({ status: 'refused' }, 403);
      return response(page([saved], 'next'));
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('[data-action="more"]')?.click();
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Access changed');
    });
    finishPage(new Response(JSON.stringify(page([{ ...saved, profileId: 'late' }]))));
    await Promise.resolve();
    fixture.detectChanges();
    expect(element.textContent).not.toContain('late');
    expect(element.textContent).not.toContain('alex');
  });

  it('ignores a late revoke reply after membership is refused', async () => {
    let finishRevoke!: (value: Response) => void;
    let listReads = 0;
    function serve(url: string | URL | Request): Promise<Response> {
      const address = url instanceof Request ? url.url : url.toString();
      if (address.endsWith('/revoke')) {
        return new Promise<Response>((resolve) => { finishRevoke = resolve; });
      }
      if (address.endsWith('/alex')) return response(saved);
      listReads += 1;
      if (listReads === 1) return response(page([saved]));
      return response({ status: 'refused' }, 403);
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
    const { fixture, element } = view();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('alex');
    });
    element.querySelector<HTMLButtonElement>('.profile')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Saved version');
    });
    element.querySelector<HTMLButtonElement>('.danger-outline')?.click();
    element.querySelector<HTMLButtonElement>('.danger')?.click();
    element.querySelector<HTMLButtonElement>('[data-action="refresh"]')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element.textContent).toContain('Access changed');
    });
    finishRevoke(new Response(JSON.stringify({ status: 'revoked' })));
    await Promise.resolve();
    fixture.detectChanges();
    expect(element.textContent).not.toContain('alex');
    expect(element.textContent).not.toContain('Connection revoked here');
  });
});

async function refreshRetriesAssistantChoices() {
  let settingsReads = 0;
  function read(input: string | URL | Request) {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.endsWith('/connection')) {
      settingsReads += 1;
      if (settingsReads === 1) return response(undefined, 503);
      return response({ serverId: 'odoo', connectionId: 'installed', identityTool: 'who_am_i',
        selectionRevision: 8, selectedProfileId: 'alex' });
    }
    if (path === '/api/chat') return response({ memberId: 'alice', assistantId: 'own' });
    if (path === '/api/assistants') return response({ rows: [] });
    return response(page([saved]));
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(read);
  const { fixture, element } = view();
  function failed() {
    fixture.detectChanges();
    expect(element.textContent).toContain('Assistant choices could not be loaded');
  }
  await vi.waitFor(failed);
  element.querySelector<HTMLButtonElement>('[data-action="refresh"]')!.click();
  function recovered() {
    fixture.detectChanges();
    expect(element.querySelector('input[type=checkbox]')).not.toBeNull();
  }
  await vi.waitFor(recovered);
  expect(settingsReads).toBe(2);
  fixture.destroy();
  vi.restoreAllMocks();
}
it('refreshing My tools retries failed assistant choices in an existing profile row',
  refreshRetriesAssistantChoices);

async function consentDoesNotRefreshPausedProfiles() {
  let selectionRevision = 8;
  let allowedAssistantIds = ['own'];
  let profileReads = 0;
  const expectedRevisions: number[] = [];
  function serve(input: string | URL | Request, options?: RequestInit) {
    const path = input instanceof Request ? input.url : input.toString();
    if (path.includes('/profiles?')) {
      profileReads += 1;
      // Pause the inventory projection after its initial page; later reads would fail.
      if (profileReads > 1) return response(undefined, 503);
      return response(page([saved]));
    }
    if (options?.method === 'POST') {
      const command = assistantChoice(options.body);
      expectedRevisions.push(command.expectedSequence);
      allowedAssistantIds = command.allowedAssistantIds;
      selectionRevision += 1;
      return response({ changeRef: command.changeRef, sequence: selectionRevision });
    }
    if (path === '/api/chat') return response({ memberId: 'alice', assistantId: 'own' });
    if (path === '/api/assistants') return response({ rows: [] });
    return response({ serverId: 'odoo', connectionId: 'installed', identityTool: 'who_am_i',
      selectionRevision, selectedProfileId: 'alex', allowedAssistantIds });
  }
  vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
  const { fixture, element } = view();
  function loaded() {
    fixture.detectChanges();
    expect(element.querySelector('input[type=checkbox]')).not.toBeNull();
  }
  await vi.waitFor(loaded);
  const checkbox = element.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  for (const checked of [false, true]) {
    checkbox.click();
    function savedChoice() {
      fixture.detectChanges();
      expect(element.textContent).toContain('Assistant choices saved');
      expect(checkbox.checked).toBe(checked);
      expect(checkbox.matches(':disabled')).toBe(false);
      expect(element.textContent).not.toContain('last loaded');
    }
    await vi.waitFor(savedChoice);
  }
  expect(expectedRevisions).toEqual([8, 9]);
  expect(profileReads).toBe(1);
  fixture.destroy();
  vi.restoreAllMocks();
}
it('keeps confirmed consent usable without reading a paused profile projection',
  consentDoesNotRefreshPausedProfiles);
