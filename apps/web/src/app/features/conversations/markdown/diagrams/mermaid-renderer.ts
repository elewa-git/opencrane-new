/** @file Request a drawing in an isolated browser frame and stop on cancellation. */

const readyMessage = 'mermaid-ready';

let renderer: Promise<HTMLIFrameElement> | undefined;
let nextDiagramId = 0;
const renderTimeoutMs = 15_000;
const abortListenerOptions = { once: true };

class DiagramRenderTimeout extends Error
{
}

/** Load a sandboxed document only when a complete diagram needs it. */
function createRenderer(signal?: AbortSignal): Promise<HTMLIFrameElement>
{
  const frame = document.createElement('iframe');
  frame.title = 'Diagram renderer';
  frame.className = 'oc-mermaid-renderer';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.src = new URL('mermaid-renderer.html', document.baseURI).href;

  /** Wait for this frame to start, and remove it if startup fails or the caller cancels. */
  function waitForReady(
    resolve: (frame: HTMLIFrameElement) => void, reject: (reason: Error) => void,
  ): void
  {
    /** Remove both listeners and the timer before settling the request. */
    function stopWaiting(): void
    {
      clearTimeout(timer);
      window.removeEventListener('message', receiveReady);
      signal?.removeEventListener('abort', cancelled);
    }
    /** Stop waiting for a drawing when a private reply disappears. */
    function cancelled(): void
    {
      stopWaiting();
      frame.remove();
      reject(new Error('Diagram rendering cancelled'));
    }
    /** Release the caller when the frame stops responding. */
    function timedOut(): void
    {
      stopWaiting();
      frame.remove();
      reject(new Error('Diagram renderer did not start'));
    }
    const timer = setTimeout(timedOut, renderTimeoutMs);
    /** Accept the startup signal only from the newly created frame. */
    function receiveReady(event: Event): void
    {
      if (!('source' in event) || event.source !== frame.contentWindow)
        return;
      if (!('data' in event) || event.data !== readyMessage)
        return;
      stopWaiting();
      resolve(frame);
    }
    window.addEventListener('message', receiveReady);
    signal?.addEventListener('abort', cancelled, abortListenerOptions);
    document.body.append(frame);
  }
  return new Promise(waitForReady);
}

/** Reuse the ordinary renderer while its document is still attached to the page. */
async function sharedRenderer(): Promise<HTMLIFrameElement>
{
  for (let attempt = 0; attempt < 2; attempt += 1)
  {
    renderer ??= createRenderer();
    const pendingRenderer = renderer;
    try
    {
      const frame = await pendingRenderer;
      if (frame.isConnected)
      {
        return frame;
      }
    }
    catch (error)
    {
      if (renderer === pendingRenderer)
      {
        renderer = undefined;
      }
      if (attempt === 1)
      {
        throw error;
      }
      continue;
    }
    // Discard the cached promise when the hidden document has been removed.
    if (renderer === pendingRenderer)
    {
      renderer = undefined;
    }
  }
  throw new Error('Diagram renderer was removed');
}

/** Retry one timed-out shared drawing and keep private drawings in their own frame. */
export async function renderMermaid(code: string, signal?: AbortSignal): Promise<{ svg: string }>
{
  try
  {
    return await renderOnce(code, signal);
  }
  catch (error)
  {
    if (signal || !(error instanceof DiagramRenderTimeout))
    {
      throw error;
    }
    // Give a valid reply one fresh renderer when the old document stops answering.
    return renderOnce(code);
  }
}

/** Draw one request and remove its private document on every exit. */
async function renderOnce(code: string, signal?: AbortSignal): Promise<{ svg: string }>
{
  // Keep the library and its document absent until a complete diagram needs them.
  signal?.throwIfAborted();
  let frame: HTMLIFrameElement;
  if (signal)
  {
    // Destroy private library state with its document; leave ordinary diagrams alone.
    frame = await createRenderer(signal);
  }
  else
  {
    frame = await sharedRenderer();
  }
  nextDiagramId += 1;
  const id = nextDiagramId;

  /** Send one request and wait for a matching drawing, refusal or cancellation. */
  function waitForDiagram(
    resolve: (result: { svg: string }) => void, reject: (reason: Error) => void,
  ): void
  {
    /** Remove both listeners and the timer before settling the request. */
    function stopWaiting(): void
    {
      clearTimeout(timer);
      window.removeEventListener('message', receiveDiagram);
      signal?.removeEventListener('abort', cancelled);
    }
    /** Stop waiting for a drawing when a private reply disappears. */
    function cancelled(): void
    {
      stopWaiting();
      reject(new Error('Diagram rendering cancelled'));
    }
    /** Release the caller when the frame stops responding. */
    function timedOut(): void
    {
      stopWaiting();
      if (!signal && frame.isConnected)
      {
        frame.remove();
        renderer = undefined;
      }
      reject(new DiagramRenderTimeout('Diagram rendering timed out'));
    }
    const timer = setTimeout(timedOut, renderTimeoutMs);
    /** Ignore other senders and unrelated requests before settling this drawing. */
    function receiveDiagram(event: Event): void
    {
      if (!('source' in event) || event.source !== frame.contentWindow || !('data' in event))
        return;
      if (typeof event.data !== 'object' || event.data === null)
        return;
      if (!('id' in event.data) || event.data.id !== id)
        return;

      stopWaiting();
      if (!('svg' in event.data) || typeof event.data.svg !== 'string')
      {
        reject(new Error('Diagram could not be drawn'));
        return;
      }
      const diagram = { svg: event.data.svg };
      resolve(diagram);
    }
    window.addEventListener('message', receiveDiagram);
    signal?.addEventListener('abort', cancelled, abortListenerOptions);
    // Use a wildcard because sandboxed documents have an opaque origin. Check the window on reply.
    const request = { id, code };
    frame.contentWindow?.postMessage(request, '*');
  }
  try
  {
    signal?.throwIfAborted();
    return await new Promise(waitForDiagram);
  }
  finally
  {
    if (signal)
    {
      frame.remove();
    }
  }
}
