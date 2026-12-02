import { TestBed } from '@angular/core/testing';
import { personalToolChoiceSchema } from '@opencrane/protocol';
import { ToolPermissions } from './tool-permissions';

async function savesAndReloads() {
  let mode: 'ask' | 'block' | null = null;
  let sequence = 0;
  function respond(_url: RequestInfo | URL, options?: RequestInit) {
    if (options?.method === 'POST') {
      if (typeof options.body !== 'string') {
        throw new Error('Expected a JSON command');
      }
      const command = personalToolChoiceSchema.parse(JSON.parse(options.body));
      expect(command.expectedSequence).toBe(sequence);
      mode = command.mode;
      sequence += 1;
      const receipt = { status: 'appended', sequence };
      const response = new Response(JSON.stringify(receipt));
      return Promise.resolve(response);
    }
    const rows = [{ toolName: 'search', mode, sequence }];
    const page = { rows };
    const response = new Response(JSON.stringify(page));
    return Promise.resolve(response);
  }
  const fetchChoices = vi.spyOn(globalThis, 'fetch');
  fetchChoices.mockImplementation(respond);
  function open() {
    const fixture = TestBed.createComponent(ToolPermissions);
    fixture.componentRef.setInput('serverId', 'calendar');
    fixture.detectChanges();
    const element: unknown = fixture.nativeElement;
    if (!(element instanceof HTMLElement)) {
      throw new Error('Missing tool choices');
    }
    return { fixture, element };
  }
  let view = open();
  function loaded() {
    view.fixture.detectChanges();
    expect(view.element.textContent).toContain('Organisation default');
  }
  await vi.waitFor(loaded);
  for (const choice of ['Block', 'Ask']) {
    const buttons = view.element.querySelectorAll('button');
    const button = choice === 'Block' ? buttons[1] : buttons[0];
    button!.click();
    function saved() {
      view.fixture.detectChanges();
      expect(view.element.textContent).toContain(`${choice} saved.`);
      expect(button!.getAttribute('aria-pressed')).toBe('true');
      expect(button!.disabled).toBe(false);
    }
    await vi.waitFor(saved);
    view.fixture.destroy();
    view = open();
    function reloaded() {
      view.fixture.detectChanges();
      expect(view.element.textContent).toContain(`Current choice: ${choice.toLowerCase()}`);
    }
    await vi.waitFor(reloaded);
  }
  expect(sequence).toBe(2);
  view.fixture.destroy();
}

function cleanup() {
  vi.restoreAllMocks();
  TestBed.resetTestingModule();
}
afterEach(cleanup);
it('saves Block and Ask and shows each choice after returning', savesAndReloads);
