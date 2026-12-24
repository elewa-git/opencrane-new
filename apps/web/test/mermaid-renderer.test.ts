import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

const policySchema = z.object({
  httpEquiv: z.literal('Content-Security-Policy'),
  content: z.string(),
});
const renderer = new URL('../public/mermaid-renderer.js', import.meta.url);
const script = readFileSync(renderer, 'utf8');
const code = 'graph LR\nStart --> End';

function startSandbox()
{
  const postMessage = vi.fn();
  const parent = { postMessage };
  const append = vi.fn();
  const initialize = vi.fn();
  const render = vi.fn(draw);
  const mermaid = { initialize, render };
  const document = { createElement, head: { append } };
  const window = { addEventListener, mermaid };
  let receive: ((event: Event) => void) | undefined;

  function createElement(tag: string)
  {
    expect(tag).toBe('meta');
    return {};
  }

  function draw(id: string, text: string)
  {
    expect(id).toBe('reply-diagram-2');
    expect(text).toBe(code);
    return Promise.resolve({ svg: '<svg/>' });
  }

  function addEventListener(name: string, listener: (event: Event) => void)
  {
    expect(name).toBe('message');
    expect(append).toHaveBeenCalledTimes(1);
    const policy = policySchema.parse(append.mock.calls[0]?.[0]);
    expect(policy.content).toContain("default-src 'none'");
    receive = listener;
  }

  function deliver<Data>(data: Data, sender = parent)
  {
    if (!receive)
      throw new Error('Diagram frame did not start');
    const event = new MessageEvent('message', { data });
    Object.defineProperty(event, 'source', { value: sender });
    receive(event);
  }

  runInNewContext(script, { window, document, parent });
  expect(postMessage).toHaveBeenCalledExactlyOnceWith('mermaid-ready', '*');
  postMessage.mockClear();
  return { deliver, render, postMessage };
}

async function drawsOnlyForParent()
{
  const frame = startSandbox();
  const anotherWindow = { postMessage: frame.postMessage };
  frame.deliver({ id: 2, code }, anotherWindow);
  frame.deliver(null);
  frame.deliver({ id: 0.5, code });
  frame.deliver({ id: '2', code });
  frame.deliver({ id: 2, code: 3 });
  frame.deliver({ id: 2 });
  expect(frame.render).not.toHaveBeenCalled();
  expect(frame.postMessage).not.toHaveBeenCalled();

  frame.deliver({ id: 2, code });
  await setImmediate();
  expect(frame.render).toHaveBeenCalledExactlyOnceWith('reply-diagram-2', code);
  expect(frame.postMessage).toHaveBeenCalledExactlyOnceWith({ id: 2, svg: '<svg/>' }, '*');
}

function refusesExternalResources()
{
  const frame = startSandbox();
  frame.deliver({ id: 5, code: '<img src="https://private.example">' });
  expect(frame.render).not.toHaveBeenCalled();
  expect(frame.postMessage).toHaveBeenCalledExactlyOnceWith({ id: 5 }, '*');
}

it('draws only a valid request from the parent after blocking network loads', drawsOnlyForParent);
it('returns only the request id on refusal', refusesExternalResources);
