/** @file Track the latest drawing and let Angular cancel it when the reply closes. */

import { effect, signal, type Signal } from '@angular/core';
import type { ReplyClipboardStore } from './reply-clipboard.store';
import type { RenderMermaid } from './reply-display.types';
import { untilAborted } from './cancellation/until-aborted';

/** Convert one encoded byte for the browser's base64 encoder. */
function byteToCharacter(byte: number): string
{
  return String.fromCharCode(byte);
}

/** Present the drawing as image data and reject the renderer's text limit warning. */
async function renderDiagram(
  code: string, render: RenderMermaid, signal: AbortSignal, volatile: boolean,
): Promise<string>
{
  let renderSignal: AbortSignal | undefined;
  if (volatile) {
    renderSignal = signal;
  }
  const drawing = render(code, renderSignal);
  const result = await untilAborted(drawing, signal);
  signal.throwIfAborted();
  // Join the warning's text spans without inserting untrusted SVG into the parent document.
  const text = result.svg.replace(/<\/?tspan\b[^>]*>/g, '');
  const joinedText = text.replace(/\s/g, '');
  if (joinedText.includes('Maximumtextsizeindiagramexceeded')) {
    throw new Error('Diagram exceeds the text limit');
  }
  const bytes = new TextEncoder().encode(result.svg);
  const characters = Array.from(bytes, byteToCharacter);
  const binary = characters.join('');
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/** Keep a larger diagram available as source without starting the renderer. */
const maximumDiagramLength = 50_000;

/** Show only the latest drawing for this diagram in the reply. */
export class DiagramStore
{
  private readonly code: Signal<string>;
  private readonly closed: Signal<boolean>;
  private readonly volatile: Signal<boolean>;
  private readonly render: RenderMermaid;
  private readonly clipboard: ReplyClipboardStore;
  private readonly image = signal<string | null>(null);
  private renderVersion = 0;

  /** Expose the checked image for the current block while it remains visible. */
  readonly imageUrl = this.image.asReadonly();

  /** Redraw on input changes and let Angular cancel the last drawing when the view closes. */
  constructor(
    code: Signal<string>, closed: Signal<boolean>, volatile: Signal<boolean>,
    render: RenderMermaid, clipboard: ReplyClipboardStore,
  )
  {
    this.code = code;
    this.closed = closed;
    this.volatile = volatile;
    this.render = render;
    this.clipboard = clipboard;
    effect(this.renderCurrentCode.bind(this));
  }

  /** Clear the previous image before scheduling a complete drawing. */
  private renderCurrentCode(onCleanup: (cleanup: () => void) => void): void
  {
    const code = this.code();
    const closed = this.closed();
    this.image.set(null);
    this.clipboard.clear();
    this.renderVersion += 1;
    const version = this.renderVersion;
    const controller = new AbortController();
    const volatile = this.volatile();
    const cancel = this.cancelRender.bind(this, controller);
    onCleanup(cancel);

    if (!closed || code.length > maximumDiagramLength)
      return;
    void this.showDiagram(code, version, controller.signal, volatile);
  }

  /** Stop waiting for a drawing once its inputs change. */
  private cancelRender(controller: AbortController): void
  {
    this.renderVersion += 1;
    controller.abort();
    this.image.set(null);
    this.clipboard.clear();
  }

  /** Keep the source visible if Mermaid cannot parse or draw this reply. */
  private async showDiagram(
    code: string, version: number, signal: AbortSignal, volatile: boolean,
  ): Promise<void>
  {
    try
    {
      const imageUrl = await renderDiagram(code, this.render, signal, volatile);
      if (version === this.renderVersion)
        this.image.set(imageUrl);
    }
    catch
    {
      if (version === this.renderVersion)
        this.image.set(null);
    }
  }
}
