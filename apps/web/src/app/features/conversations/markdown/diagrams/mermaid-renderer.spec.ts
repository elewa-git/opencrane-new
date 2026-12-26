import { z } from 'zod';
import { renderMermaid } from './mermaid-renderer';

const source = 'graph LR\nStart --> End';
const ready = 'mermaid-ready';
const requestSchema = z.strictObject({ id: z.int().positive(), code: z.string() });

function deliver<Data>(sender: Window, data: Data, origin = 'null')
{
  const message = new MessageEvent('message', { source: sender, data, origin });
  window.dispatchEvent(message);
}

function withholdReply()
{
  // The test supplies replies only after checking the request.
}

function beginDiagram()
{
  const controller = new AbortController();
  const result = renderMermaid(source, controller.signal);
  const frame = document.querySelector('iframe.oc-mermaid-renderer');
  if (!(frame instanceof HTMLIFrameElement) || !frame.contentWindow)
    throw new Error('Missing diagram frame');
  const sender = frame.contentWindow;
  const post = vi.spyOn(sender, 'postMessage').mockImplementation(withholdReply);
  return { frame, sender, controller, post, result };
}

async function waitForDrawing(diagram: ReturnType<typeof beginDiagram>)
{
  deliver(diagram.sender, ready);
  await Promise.resolve();
  const request = requestSchema.parse(diagram.post.mock.calls[0]?.[0]);
  expect(request.code).toBe(source);
  expect(diagram.post).toHaveBeenCalledExactlyOnceWith(request, '*');
  return request.id;
}

async function requiresTheRightWindowAndDiagram()
{
  const diagram = beginDiagram();
  expect(diagram.frame.getAttribute('sandbox')).toBe('allow-scripts');
  deliver(window, ready);
  deliver(window, ready, location.origin);
  deliver(diagram.sender, { status: ready });
  await Promise.resolve();
  expect(diagram.post).not.toHaveBeenCalled();

  const id = await waitForDrawing(diagram);
  deliver(window, { id, svg: 'another frame' });
  deliver(window, { id, svg: 'same site' }, location.origin);
  deliver(diagram.sender, null);
  deliver(diagram.sender, { id: String(id), svg: 'invalid id' });
  deliver(diagram.sender, { id: id + 1, svg: 'another diagram' });
  deliver(diagram.sender, { id, svg: '<svg/>' });
  await expect(diagram.result).resolves.toEqual({ svg: '<svg/>' });
  expect(diagram.frame.isConnected).toBe(false);
}

async function checksFieldsOnArrayReplies()
{
  const diagram = beginDiagram();
  const id = await waitForDrawing(diagram);
  const reply = Object.assign([], { id, svg: '<svg/>' });
  deliver(diagram.sender, reply);
  await expect(diagram.result).resolves.toEqual({ svg: '<svg/>' });
  expect(diagram.frame.isConnected).toBe(false);
}

async function rejectsMissingDrawing()
{
  const diagram = beginDiagram();
  const id = await waitForDrawing(diagram);
  deliver(diagram.sender, { id });
  await expect(diagram.result).rejects.toThrow('Diagram could not be drawn');
  expect(diagram.frame.isConnected).toBe(false);
}

async function rejectsMalformedDrawing()
{
  const diagram = beginDiagram();
  const id = await waitForDrawing(diagram);
  deliver(diagram.sender, { id, svg: 0 });
  deliver(diagram.sender, { id, svg: 'late' });
  await expect(diagram.result).rejects.toThrow('Diagram could not be drawn');
  expect(diagram.frame.isConnected).toBe(false);
}

async function cancelsDuringStart()
{
  const diagram = beginDiagram();
  diagram.controller.abort();
  deliver(diagram.sender, ready);
  await expect(diagram.result).rejects.toThrow('Diagram rendering cancelled');
  expect(diagram.post).not.toHaveBeenCalled();
  expect(diagram.frame.isConnected).toBe(false);
}

async function cancelsPendingDrawing()
{
  const diagram = beginDiagram();
  const id = await waitForDrawing(diagram);
  diagram.controller.abort();
  deliver(diagram.sender, { id, svg: 'late' });
  await expect(diagram.result).rejects.toThrow('Diagram rendering cancelled');
  expect(diagram.frame.isConnected).toBe(false);
}

it('trusts only the opaque frame and the matching diagram', requiresTheRightWindowAndDiagram);
it('checks the same fields on an array carrying a diagram id', checksFieldsOnArrayReplies);
it('refuses a matching reply without an image', rejectsMissingDrawing);
it('refuses malformed images before a late reply can replace them', rejectsMalformedDrawing);
it('drops the private frame if cancelled during startup', cancelsDuringStart);
it('drops late private drawings after cancellation', cancelsPendingDrawing);
