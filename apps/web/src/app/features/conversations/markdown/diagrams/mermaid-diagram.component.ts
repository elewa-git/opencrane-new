/** @file Offer the source of a diagram until the browser finishes drawing it. */

import {
  ChangeDetectionStrategy, Component, inject, InjectionToken, input,
  type OnDestroy,
} from '@angular/core';
import { writeClipboardText } from '../../../../core/clipboard';
import { ReplyClipboardStore } from '../../../../../../state/conversations/markdown/reply-clipboard.store';
import { DiagramStore } from '../../../../../../state/conversations/markdown/diagram.store';
import type { RenderMermaid } from '../../../../../../state/conversations/markdown/reply-display.types';
import { untilAborted } from '../../../../../../state/conversations/markdown/cancellation/until-aborted';

/** Load the renderer on demand and stop waiting when the reply disappears. */
async function loadAndRender(code: string, signal?: AbortSignal): Promise<{ svg: string }>
{
  const loading = import('./mermaid-renderer');
  const { renderMermaid } = await untilAborted(loading, signal);
  signal?.throwIfAborted();
  return renderMermaid(code, signal);
}

/** Supply the lazy diagram renderer through Angular injection. */
function rendererFactory(): RenderMermaid
{
  return loadAndRender;
}

const rendererOptions = { providedIn: 'root' as const, factory: rendererFactory };
/** Load the browser renderer only after a complete diagram has arrived. */
export const MERMAID_RENDERER = new InjectionToken<RenderMermaid>('Mermaid renderer', rendererOptions);

/** Display a rendered diagram or keep the original text available to copy. */
@Component({
  selector: 'oc-mermaid-diagram',
  templateUrl: './mermaid-diagram.component.html',
  styleUrl: './mermaid-diagram.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MermaidDiagramComponent implements OnDestroy
{
  protected readonly clipboard = new ReplyClipboardStore(writeClipboardText);
  /** Supply the original drawing instructions from the reply. */
  readonly code = input.required<string>();
  /** Wait for the closing code fence before asking for a drawing. */
  readonly closed = input.required<boolean>();
  /** Stop work if a private reply disappears during a render. */
  readonly volatile = input(false);
  protected readonly diagram = new DiagramStore(
    this.code, this.closed, this.volatile, inject(MERMAID_RENDERER), this.clipboard,
  );

  /** Stop waiting for outstanding copies when the component is destroyed. */
  ngOnDestroy(): void
  {
    this.clipboard.destroy();
  }
}
