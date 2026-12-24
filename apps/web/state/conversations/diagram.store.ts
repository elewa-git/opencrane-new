import type { RenderMermaid } from './reply-display.types';
import { untilAborted } from './until-aborted';

/** Convert one encoded byte for the browser's base64 encoder. */
function byteToCharacter(byte: number): string {
  return String.fromCharCode(byte);
}

/** Present the drawing as image data and reject the renderer's text limit warning. */
export async function renderDiagram(
  code: string, render: RenderMermaid, signal: AbortSignal, volatile: boolean,
): Promise<string> {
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
