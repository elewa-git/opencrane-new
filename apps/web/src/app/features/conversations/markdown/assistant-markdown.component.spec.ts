import { assert } from 'vitest';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { AssistantMarkdownComponent } from './assistant-markdown.component';
import { MERMAID_RENDERER } from './diagrams/mermaid-diagram.component';

function render(code: string) {
  if (code === 'this is not a diagram') {
    return Promise.reject(new Error('Invalid diagram'));
  }
  const result = { svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' };
  return Promise.resolve(result);
}

const renderMermaid = vi.fn(render);

function mount(text: string) {
  const fixture = TestBed.createComponent(AssistantMarkdownComponent);
  fixture.componentRef.setInput('text', text);
  fixture.componentRef.setInput('conversationId', 'chat');
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  return { fixture, root };
}

function opensPublishedWorkspaceLink() {
  const { fixture, root } = mount('[Open drawing](/workspace/artifacts/drawing.svg)');
  fixture.componentRef.setInput('availableFiles', ['uploads/chat/file/drawing.svg']);
  fixture.detectChanges();
  const opened = vi.fn();
  fixture.componentInstance.fileOpened.subscribe(opened);
  const button = root.querySelector<HTMLButtonElement>('button.workspace-file-link');
  expect(button?.textContent?.trim()).toBe('Open drawing');
  expect(root.textContent).not.toContain('/workspace/artifacts');
  button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  button?.click();
  expect(opened).toHaveBeenCalledWith('uploads/chat/file/drawing.svg');
}

it('opens a published workspace link without exposing its path', opensPublishedWorkspaceLink);

function showsUnavailableWorkspaceFile() {
  const { root } = mount('[Private plan](/workspace/artifacts/private.svg)');
  expect(root.textContent).toContain('private.svg');
  expect(root.textContent).toContain('not shared');
  expect(root.textContent).not.toContain('/workspace/artifacts');
  expect(root.querySelector('a, button')).toBeNull();
}

it('shows a plain note for a workspace file the viewer cannot open',
  showsUnavailableWorkspaceFile);

function hidesUnpublishedLocalFileLinks() {
  const destinations = ['../drawing.svg', '/tmp/drawing.svg', 'file:///tmp/drawing.svg'];
  for (const destination of destinations) {
    const { fixture, root } = mount(`[Open file](${destination})`);
    fixture.componentRef.setInput('availableFiles', ['uploads/chat/file/drawing.svg']);
    fixture.detectChanges();
    expect(root.textContent).toContain('drawing.svg');
    expect(root.textContent).toContain('not shared');
    expect(root.textContent).not.toContain(destination);
    expect(root.querySelector('a, button')).toBeNull();
  }
}

function rendersPublishedImagesThroughFileRoute() {
  for (const extension of ['png', 'jpg', 'jpeg', 'webp', 'gif']) {
    const name = `drawing.${extension}`;
    const { fixture, root } = mount(`![Architecture](/workspace/artifacts/${name})`);
    fixture.componentRef.setInput('availableFiles', [`published/${name}`]);
    fixture.detectChanges();
    const image = root.querySelector<HTMLImageElement>('img');
    expect(image?.alt).toBe('Architecture');
    expect(image?.getAttribute('src')).toBe(
      `/api/conversations/chat/files/view?path=published%2F${name}&preview=true`,
    );
    expect(root.textContent).not.toContain('!');
  }
}

it('renders published image formats inline through the checked file route',
  rendersPublishedImagesThroughFileRoute);

function handlesOtherImageSyntaxWithoutUnsafeImages() {
  const nonImage = mount('![Report](/workspace/artifacts/report.pdf)');
  nonImage.fixture.componentRef.setInput('availableFiles', ['published/report.pdf']);
  nonImage.fixture.detectChanges();
  expect(nonImage.root.querySelector('img')).toBeNull();
  expect(nonImage.root.querySelector('button.workspace-file-link')?.textContent?.trim())
    .toBe('Report');
  expect(nonImage.root.textContent).not.toContain('!');

  const unpublished = mount('![Sketch](/workspace/notes/sketch.png)');
  expect(unpublished.root.querySelector('img, a, button')).toBeNull();
  expect(unpublished.root.textContent).toContain('sketch.png');
  expect(unpublished.root.textContent).toContain('not shared');
  expect(unpublished.root.textContent).not.toContain('/workspace/notes');

  const encodedPath = mount('![Hidden](/workspace/notes%2Fsecret.png)');
  expect(encodedPath.root.textContent).toContain('secret.png');
  expect(encodedPath.root.textContent).not.toContain('notes/');

  const remote = mount('![Remote](https://example.test/remote.png)');
  expect(remote.root.querySelector('img, a')).toBeNull();
}

it('links published non-images and explains unpublished or remote image syntax',
  handlesOtherImageSyntaxWithoutUnsafeImages);

it('hides local file destinations that do not name a published file',
  hidesUnpublishedLocalFileLinks);

function replacesRawWorkspacePath() {
  const { fixture, root } = mount(
    '[/workspace/artifacts/drawing.svg](/workspace/artifacts/drawing.svg)',
  );
  fixture.componentRef.setInput('availableFiles', ['uploads/chat/file/drawing.svg']);
  fixture.detectChanges();
  expect(root.textContent).toContain('drawing.svg');
  expect(root.textContent).not.toContain('/workspace/artifacts/');
}

it('replaces a raw workspace path used as link text with the file name',
  replacesRawWorkspacePath);

afterEach(function restoreMocks() {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function rendersBlocks() {
  const { root } = mount('# Title\n\nParagraph\n\n3. Third\n4. Fourth\n\n- One\n- Two\n\n> Quote');
  expect(root.querySelector('h1')?.textContent).toBe('Title');
  expect(root.querySelector('p')?.textContent).toBe('Paragraph');
  expect(root.querySelector('ol')?.getAttribute('start')).toBe('3');
  expect(root.querySelectorAll('ol li')).toHaveLength(2);
  expect(root.querySelectorAll('ul li')).toHaveLength(2);
  expect(root.querySelector('blockquote')?.textContent).toBe('Quote');
  for (let level = 2; level <= 6; level++) {
    const heading = mount(`${'#'.repeat(level)} Heading`).root;
    expect(heading.querySelector(`h${level}`)?.textContent).toBe('Heading');
  }
}

function rendersInline() {
  const { root } = mount('`<code>` **bold** *italic* _also italic_ '
    + '[site](https://example.test/help) [mail](mailto:help@example.test)');
  expect(root.querySelector('code')?.textContent).toBe('<code>');
  expect(root.querySelector('strong')?.textContent).toBe('bold');
  expect(root.querySelectorAll('em')).toHaveLength(2);
  const links = root.querySelectorAll('a');
  expect(links).toHaveLength(2);
  expect(links[0]?.getAttribute('href')).toBe('https://example.test/help');
  expect(links[1]?.getAttribute('href')).toBe('mailto:help@example.test');
  for (const link of links) {
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
  }
}

function keepsHostileText() {
  const hostile = '<img src=x onerror=alert(1)> <script>alert(1)</script> '
    + '[bad](javascript:alert) [data](data:text/html,hello) [web](http://example.test) '
    + '[file](file:///example) [encoded](java&#x73;cript:alert)';
  const { root } = mount(hostile);
  expect(root.querySelector('img, script, a')).toBeNull();
  const expected = hostile.replace(
    '[file](file:///example)', 'example — not shared by the agent.');
  expect(root.textContent).toBe(expected);
}

function rendersMultilineBold() {
  const { root } = mount('**first\nsecond**');
  expect(root.querySelector('strong')?.textContent).toBe('first\nsecond');
  expect(root.textContent).toBe('first\nsecond');
}

async function copiesCode() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const code = '```html\n<img src=x>\n```';
  const { root, fixture } = mount(`\`\`\`\`text\n${code}\n\`\`\`\`\n\n\`\`\`mermaid\ngraph LR\n\`\`\``);
  expect(root.querySelector('pre code')?.textContent).toBe(code);
  expect(root.querySelectorAll('pre')).toHaveLength(2);
  expect(root.querySelector('img, iframe, svg')).toBeNull();
  root.querySelector('button')?.click();
  await fixture.whenStable();
  expect(writeText).toHaveBeenCalledWith(code);
  expect(root.textContent).toContain('Copied');
  vi.unstubAllGlobals();
}

async function handlesCopyRefusal() {
  const writeText = vi.fn().mockRejectedValue(new Error('Refused'));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const { root, fixture } = mount('```\nhello\n```');
  root.querySelector('button')?.click();
  await fixture.whenStable();
  expect(root.textContent).toContain('Could not copy. Try again.');
  expect(root.querySelector('button')?.disabled).toBe(false);
  vi.unstubAllGlobals();
}

async function keepsIndentedCodeMarkers() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  for (const indentation of ['    ', '\t', '   \t']) {
    const code = 'keep\n' + indentation + '```\n    [outside](https://example.test)';
    const { root, fixture } = mount('```text\n' + code + '\n```');
    expect(root.querySelectorAll('pre')).toHaveLength(1);
    expect(root.querySelector('pre code')?.textContent).toBe(code);
    expect(root.querySelector('a')).toBeNull();
    root.querySelector('button')?.click();
    await fixture.whenStable();
    expect(writeText).toHaveBeenLastCalledWith(code);
  }
}

function closesIndentedCodeBlocks() {
  for (const indentation of ['', ' ', '  ', '   ']) {
    for (const marker of ['```', '~~~']) {
      const text = marker + 'text\nkeep\n' + indentation + marker + ' \t\n\nAfter';
      const { root } = mount(text);
      expect(root.querySelectorAll('pre')).toHaveLength(1);
      expect(root.querySelector('pre code')?.textContent).toBe('keep');
      expect(root.querySelector('p')?.textContent).toBe('After');
    }
  }
}

function updatesStreamedReply() {
  const { root, fixture } = mount('```js\nconst value = 1;');
  expect(root.querySelector('code')?.textContent).toBe('const value = 1;');
  fixture.componentRef.setInput('text', '```js\nconst value = 1;\n```\n\n## Finished');
  fixture.detectChanges();
  expect(root.querySelector('h2')?.textContent).toBe('Finished');
}

async function keepsCopyFeedbackDuringStreaming() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const reply = '```text\nsame code\n```\n\n```text\nsame code\n```\n\nLater prose';
  const { root, fixture } = mount(reply);
  const codeBlocks = root.querySelectorAll('.code-block');
  const copiedBlock = codeBlocks[1];
  copiedBlock?.querySelector('button')?.click();
  await fixture.whenStable();
  expect(copiedBlock?.querySelector('[role=status]')?.textContent).toBe('Copied');
  fixture.componentRef.setInput('text', reply + ' continues.');
  fixture.detectChanges();
  expect(root.querySelectorAll('.code-block')[1]).toBe(copiedBlock);
  expect(copiedBlock?.querySelector('[role=status]')?.textContent).toBe('Copied');
  expect(codeBlocks[0]?.querySelector('[role=status]')).toBeNull();
  fixture.componentRef.setInput('text',
    '```text\nsame code\n```\n\n```text\nchanged code\n```\n\nLater prose continues.');
  fixture.detectChanges();
  expect(copiedBlock?.querySelector('[role=status]')).toBeNull();
  expect(writeText).toHaveBeenCalledWith('same code');
}

function keepsLongReplies() {
  const longText = 'Long reply\n'.repeat(20000) + '['.repeat(20000) + '*'.repeat(20000);
  const { root } = mount(longText);
  expect(root.textContent).toBe(longText);
  expect(root.querySelectorAll('p')).toHaveLength(1);
}

function keepsExistingElements() {
  const { root } = mount('Source [1]\n\n```a2ui\n{}\n```');
  expect(root.querySelector('.citation')?.textContent?.trim()).toBe('1');
  expect(root.querySelector('.a2ui header .agent-badge')?.textContent).toBe('Ag');
  expect(root.textContent).toContain('This interface is not available yet.');
}

async function rendersMermaidAsAnImage() {
  const { root } = mount('```mermaid\ngraph LR\nA[Start] --> B[Done]\n```');
  function imageAppears() {
    const image = root.querySelector<HTMLImageElement>('img[alt="Diagram"]');
    expect(image?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
  }
  await vi.waitFor(imageAppears);
  expect(root.querySelector('iframe, svg, script, a')).toBeNull();
}

async function showsSourceWhenMermaidFails() {
  const source = 'this is not a diagram';
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const { root, fixture } = mount('```mermaid\n' + source + '\n```');
  function sourceAppears() {
    expect(root.querySelector('pre code')?.textContent).toBe(source);
  }
  await vi.waitFor(sourceAppears);
  expect(root.querySelector('img')).toBeNull();
  root.querySelector('button')?.click();
  await fixture.whenStable();
  expect(writeText).toHaveBeenCalledWith(source);
  expect(root.querySelector('[role="status"]')?.textContent).toBe('Copied');
}

function keepsNestedMermaidFenceAsCode() {
  const source = '```mermaid\ngraph LR\nA --> B\n```';
  const { root } = mount('````text\n' + source + '\n````');
  expect(root.querySelector('pre code')?.textContent).toBe(source);
  expect(root.querySelector('img, oc-mermaid-diagram')).toBeNull();
}

it('renders headings, paragraphs, ordered and unordered lists and block quotes', rendersBlocks);

it('renders inline code, bold, italic and permitted links', rendersInline);

it('keeps bold formatting across a line break', rendersMultilineBold);

it('keeps HTML and unsafe links as text', keepsHostileText);

it('keeps nested fences, HTML and Mermaid inside code, with exact copying', copiesCode);

it('offers another try when copying is refused', handlesCopyRefusal);

it('keeps deeply indented code markers and following links inside copied code',
  keepsIndentedCodeMarkers);

it('allows up to three leading spaces and trailing whitespace on closing code markers',
  closesIndentedCodeBlocks);

it('renders unfinished streamed code and updates when the reply grows', updatesStreamedReply);

it('keeps copy feedback on the copied block while unchanged code precedes streamed prose',
  keepsCopyFeedbackDuringStreaming);

it('keeps very long replies and unmatched markers without truncation', keepsLongReplies);

it('keeps citations and the existing interactive placeholder outside code', keepsExistingElements);

it('renders a Mermaid block as an inert image', rendersMermaidAsAnImage);

async function redrawsMermaidAfterReplyChanges() {
  const source = '```mermaid\ngraph LR\nA --> B\n```';
  const { root, fixture } = mount(source);
  function imageAppears() {
    expect(root.querySelector('img[alt="Diagram"]')).not.toBeNull();
  }
  await vi.waitFor(imageAppears);
  fixture.componentRef.setInput('text', 'Another reply');
  fixture.detectChanges();
  expect(root.querySelector('img')).toBeNull();
  fixture.componentRef.setInput('text', source);
  fixture.detectChanges();
  await vi.waitFor(imageAppears);
  expect(renderMermaid).toHaveBeenCalledTimes(2);
}

async function drawsMermaidInTwoReplies() {
  const first = mount('```mermaid\ngraph LR\nFirst --> Done\n```');
  const second = mount('```mermaid\ngraph LR\nSecond --> Done\n```');
  function bothImagesAppear() {
    expect(first.root.querySelector('img[alt="Diagram"]')).not.toBeNull();
    expect(second.root.querySelector('img[alt="Diagram"]')).not.toBeNull();
  }
  await vi.waitFor(bothImagesAppear);
  expect(renderMermaid).toHaveBeenCalledTimes(2);
}

it('redraws a diagram when a finished reply is rendered again', redrawsMermaidAfterReplyChanges);
it('draws diagrams in two separate replies', drawsMermaidInTwoReplies);

it('shows the Mermaid source as code when rendering fails', showsSourceWhenMermaidFails);

it('keeps a nested Mermaid fence inside its outer code block', keepsNestedMermaidFenceAsCode);

async function settleDiagram(fixture: ComponentFixture<AssistantMarkdownComponent>) {
  function nextTask(resolve: (value: void) => void) {
    setTimeout(resolve, 0);
  }
  await new Promise<void>(nextTask);
  fixture.detectChanges();
  await fixture.whenStable();
}

function resetRenderer() {
  renderMermaid.mockReset();
  renderMermaid.mockImplementation(render);
  const provider = { provide: MERMAID_RENDERER, useValue: renderMermaid };
  const testingModule = { providers: [provider] };
  TestBed.configureTestingModule(testingModule);
}

beforeEach(resetRenderer);

async function waitsForClosedMermaidFence() {
  renderMermaid.mockClear();
  const { root, fixture } = mount('```mermaid\ngraph LR\nA --> B');
  const deltas = ['\nB --> C[', 'Done]', '\n``', '`'];
  let text = '```mermaid\ngraph LR\nA --> B';
  for (const delta of deltas) {
    await settleDiagram(fixture);
    expect(renderMermaid).not.toHaveBeenCalled();
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('pre code')).not.toBeNull();
    text += delta;
    fixture.componentRef.setInput('text', text);
    fixture.detectChanges();
  }
  function diagramAppears() {
    expect(root.querySelector('img')).not.toBeNull();
  }
  await vi.waitFor(diagramAppears);
  expect(renderMermaid).toHaveBeenCalledTimes(1);
}

async function refusesOversizedMermaid() {
  renderMermaid.mockClear();
  const writeText = vi.fn().mockResolvedValue(undefined);
  const clipboard = { clipboard: { writeText } };
  vi.stubGlobal('navigator', clipboard);
  const source = 'graph LR\nA["' + 'x'.repeat(51000) + '"]';
  const { root, fixture } = mount('```mermaid\n' + source + '\n```');
  await settleDiagram(fixture);
  expect(renderMermaid).not.toHaveBeenCalled();
  expect(root.querySelector('img')).toBeNull();
  expect(root.querySelector('pre code')?.textContent).toBe(source);
  root.querySelector('button')?.click();
  await settleDiagram(fixture);
  expect(writeText).toHaveBeenCalledWith(source);
  expect(root.querySelector('[role=status]')?.textContent).toBe('Copied');
}

async function refusesWarningImage() {
  const warningSvg = '<svg><text><tspan>Maximum text size in</tspan>'
    + '<tspan>diagram exceeded</tspan></text></svg>';
  const warning = { svg: warningSvg };
  renderMermaid.mockResolvedValueOnce(warning);
  const source = 'graph LR\nA --> B';
  const { root, fixture } = mount('```mermaid\n' + source + '\n```');
  await settleDiagram(fixture);
  expect(root.querySelector('img')).toBeNull();
  expect(root.querySelector('pre code')?.textContent).toBe(source);
  expect(root.querySelector('button')?.textContent).toBe('Copy code');
}

async function keepsNewestDiagram(lateFailure: boolean) {
  let resolveRender!: (result: { svg: string; diagramType: string }) => void;
  let rejectRender!: (reason: Error) => void;
  function holdRender(
    resolve: typeof resolveRender, reject: typeof rejectRender,
  ) {
    resolveRender = resolve;
    rejectRender = reject;
  }
  const pending = new Promise<{ svg: string; diagramType: string }>(holdRender);
  renderMermaid.mockReturnValueOnce(pending);
  const { root, fixture } = mount('```mermaid\ngraph LR\nOld --> Reply\n```');
  await settleDiagram(fixture);
  fixture.componentRef.setInput('text', '```mermaid\ngraph LR\nNew --> Reply\n```');
  fixture.detectChanges();
  function newDiagramAppears() {
    expect(root.querySelector('img')).not.toBeNull();
  }
  await vi.waitFor(newDiagramAppears);
  const currentSource = root.querySelector('img')?.getAttribute('src');
  if (lateFailure) {
    rejectRender(new Error('Old render failed'));
  } else {
    const oldResult = { svg: '<svg>Old reply</svg>', diagramType: 'flowchart' };
    resolveRender(oldResult);
  }
  await settleDiagram(fixture);
  expect(root.querySelector('img')?.getAttribute('src')).toBe(currentSource);
}

async function ignoresLateSuccess() {
  await keepsNewestDiagram(false);
}

async function ignoresLateFailure() {
  await keepsNewestDiagram(true);
}

async function handlesMermaidCopyRefusal() {
  const writeText = vi.fn().mockRejectedValue(new Error('Refused'));
  const clipboard = { clipboard: { writeText } };
  vi.stubGlobal('navigator', clipboard);
  const { root, fixture } = mount('```mermaid\nthis is not a diagram\n```');
  await settleDiagram(fixture);
  root.querySelector('button')?.click();
  await settleDiagram(fixture);
  expect(root.querySelector('[role=status]')?.textContent).toBe('Could not copy. Try again.');
  expect(root.querySelector('button')?.disabled).toBe(false);
}

it('waits for the closing fence through successive Mermaid deltas', waitsForClosedMermaidFence);
it('keeps oversized Mermaid source copyable without rendering', refusesOversizedMermaid);
it('keeps source when Mermaid resolves with a warning image', refusesWarningImage);
it('ignores an older successful render after a newer diagram', ignoresLateSuccess);
it('ignores an older failed render after a newer diagram', ignoresLateFailure);
it('offers another try when Mermaid source copying is refused', handlesMermaidCopyRefusal);

async function cancelsPrivateDiagramWhenRemoved(): Promise<void> {
  let finish!: (result: { svg: string }) => void;
  let cancellation: AbortSignal | undefined;
  function hold(resolve: typeof finish): void {
    finish = resolve;
  }
  const pending = new Promise<{ svg: string }>(hold);
  function draw(_code: string, signal?: AbortSignal): Promise<{ svg: string }> {
    cancellation = signal;
    return pending;
  }
  renderMermaid.mockImplementationOnce(draw);
  const fixture = TestBed.createComponent(AssistantMarkdownComponent);
  fixture.componentRef.setInput('volatile', true);
  fixture.componentRef.setInput('text', '```mermaid\ngraph LR\nPrivate --> Plan\n```');
  fixture.detectChanges();
  await settleDiagram(fixture);
  expect(cancellation?.aborted).toBe(false);
  fixture.componentRef.setInput('text', '');
  fixture.detectChanges();
  expect(cancellation?.aborted).toBe(true);
  const result = { svg: '<svg>Private plan</svg>' };
  finish(result);
  await settleDiagram(fixture);
  const root = fixtureElement(fixture);
  expect(root.querySelector('img, oc-mermaid-diagram, [role=status]')).toBeNull();
  expect(root.textContent).not.toContain('Private');
}
it('cancels a private diagram and ignores its completion after removal',
  cancelsPrivateDiagramWhenRemoved);

/** A browser can deny clipboard access before returning a promise. */
async function clipboardUnavailable(source: string): Promise<void>
{
  vi.stubGlobal('navigator', {});
  const { root, fixture } = mount(source);
  await settleDiagram(fixture);
  const button = root.querySelector('button');
  if (!button)
    throw new Error('Missing copy button');

  button.click();
  await settleDiagram(fixture);
  expect(root.querySelector('[role=status]')?.textContent).toBe('Could not copy. Try again.');
  expect(button.disabled).toBe(false);
}

it.each(['```js\nexample\n```', '```mermaid\nthis is not a diagram\n```'])(
  'offers another try when the browser has no clipboard for %s', clipboardUnavailable,
);

/** Keep private text out of the next diagram after an outstanding copy finishes. */
async function closePrivateDiagramDuringCopy(): Promise<void>
{
  let copied!: () => void;
  function holdCopy(resolve: () => void): void
  {
    copied = resolve;
  }
  const pending = new Promise<void>(holdCopy);
  const writeText = vi.fn<Clipboard['writeText']>();
  writeText.mockReturnValueOnce(pending);
  const clipboard = { writeText };
  vi.stubGlobal('navigator', { clipboard });

  const { fixture, root } = mount('```mermaid\nprivate source');
  fixture.componentRef.setInput('volatile', true);
  await settleDiagram(fixture);
  root.querySelector('button')?.click();
  expect(writeText).toHaveBeenCalledExactlyOnceWith('private source');
  fixture.componentRef.setInput('text', '');
  fixture.detectChanges();
  expect(root.querySelector('oc-mermaid-diagram')).toBeNull();
  fixture.componentRef.setInput('text', '```mermaid\nnew source');
  fixture.detectChanges();
  copied();
  await settleDiagram(fixture);
  expect(root.querySelector('pre code')?.textContent).toBe('new source');
  expect(root.querySelector('[role=status]')).toBeNull();
  expect(root.textContent).not.toContain('private source');
}

it('discards a delayed copy result when the private diagram leaves', closePrivateDiagramDuringCopy);

function focusPrivateReply()
{
  const { fixture, root } = mount('[Guide](https://example.test)');
  fixture.componentRef.setInput('volatile', true);
  fixture.detectChanges();
  const transcript = document.createElement('section');
  transcript.className = 'transcript';
  transcript.tabIndex = -1;
  transcript.append(root);
  document.body.append(transcript);
  const link = root.querySelector('a');
  assert.isNotNull(link);
  link.focus();
  assert.strictEqual(document.activeElement, link);
  return { fixture, transcript };
}

function restoreTranscriptFocus()
{
  const { fixture, transcript } = focusPrivateReply();
  try {
    fixture.destroy();
    assert.strictEqual(document.activeElement, transcript);
  } finally {
    transcript.remove();
  }
}

async function leaveFocusOnTheNextControl()
{
  const { fixture, transcript } = focusPrivateReply();
  const next = document.createElement('button');
  transcript.append(next);
  try {
    next.focus();
    await Promise.resolve();
    fixture.destroy();
    assert.strictEqual(document.activeElement, next);
  } finally {
    transcript.remove();
  }
}

it('returns focus to the transcript when a focused private reply closes', restoreTranscriptFocus);
it('keeps focus on a control outside the closing reply', leaveFocusOnTheNextControl);
