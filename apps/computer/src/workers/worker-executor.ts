/** @file Keep disabled worker operations out of the ordinary executor input stream. */

import { Transform, type TransformCallback } from 'node:stream';
import { record } from '../codex/http.ts';
import { workerRequest } from './requests/worker-request.ts';

/** Withhold registrations while worker execution is disabled. */
function noRegistration() { return undefined; }
/** Return a fixed refusal tied to the original request. */
function refuseWorker(request: Record<string, unknown>, reply: (value: unknown) => void) {
  const id = request['id'];
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) throw new Error();
  reply({ id, error: { code: -32000, message: 'worker_execution_disabled' } });
}
/** Recognise package installation and repository clone requests. */
function isWorkerStart(request: Record<string, unknown>) {
  if (request['method'] !== 'process/start') return false;
  const argv = record(request['params'])['argv'];
  if (!Array.isArray(argv) || typeof argv[0] !== 'string') return false;
  const path = argv[0].split('/');
  const executable = path.at(-1);
  return (executable === 'npm' && (argv[1] === 'ci' || argv[1] === 'install')) ||
    (executable === 'git' && argv[1] === 'clone');
}

// Inspect exec-server input only. The native code-mode host keeps its own protocol.
/** Filter executor frames while allowing ordinary commands to continue. */
export function workerExecutor(reply: (value: unknown) => void,
  observe?: (request: Record<string, unknown>) => void) {
  let pending = Buffer.alloc(0);
  /** Forward ordinary frames and answer worker starts with the fixed refusal. */
  function forward(this: Transform, frame: Buffer) {
    const request = record(JSON.parse(frame.toString('utf8')));
    if (!isWorkerStart(request)) {
      observe?.(request);
      this.push(frame);
      return;
    }
    try {
      workerRequest(frame, noRegistration, undefined);
    } catch {
      // Return the same fixed refusal for invalid and unregistered operations.
      refuseWorker(request, reply);
      return;
    }
    refuseWorker(request, reply);
  }
  /** Collect bounded input until a complete request is available. */
  function transform(this: Transform, chunk: Buffer, _encoding: BufferEncoding,
    callback: TransformCallback) {
    try {
      pending = Buffer.concat([pending, chunk]);
      let newline = pending.indexOf(10);
      while (newline !== -1) {
        if (newline >= 1_048_576) throw new Error();
        const frame = pending.subarray(0, newline + 1);
        forward.call(this, frame);
        pending = pending.subarray(newline + 1);
        newline = pending.indexOf(10);
      }
      // Ordinary uploads use base64 chunks larger than 64 KiB. Worker frames have
      // their separate 64 KiB limit; keep the ordinary transport large enough.
      if (pending.length > 1_048_576) throw new Error();
      callback();
    } catch {
      callback(new Error('executor_frame_refused'));
    }
  }
  /** Refuse a stream that ends in the middle of a request. */
  function flush(callback: TransformCallback) {
    if (pending.length) callback(new Error('executor_frame_refused'));
    else callback();
  }
  return new Transform({ transform, flush });
}
