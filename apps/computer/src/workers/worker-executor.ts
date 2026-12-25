/** @file Keep disabled worker operations out of the ordinary executor input stream. */

import { Transform, type TransformCallback } from 'node:stream';
import { ExecutorMethod } from '../executor/requests.types.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { workerDisabled, type WorkerRefusal } from './worker-executor.types.ts';
import { workerRequest } from './requests/worker-request.ts';

const maxFrameBytes = 1_048_576;
const lineFeed = 10;
const invalidFrame = 'executor_frame_refused';
const npmProgram = 'npm';
const cleanInstall = 'ci';
const regularInstall = 'install';
const gitProgram = 'git';
const cloneRepository = 'clone';

/** Withhold registrations while worker execution is disabled. */
function noRegistration()
{
  return undefined;
}

/** Return a fixed refusal tied to the original request. */
function refuseWorker(request: JsonObject, reply: (value: WorkerRefusal) => void)
{
  const id = request['id'];
  if (typeof id !== 'string' && (typeof id !== 'number' || !Number.isSafeInteger(id)))
    throw new Error(invalidFrame);

  const response = { id, error: workerDisabled };
  reply(response);
}

/** Recognise package installation and repository clone requests. */
function isWorkerStart(request: JsonObject)
{
  if (request['method'] !== ExecutorMethod.Start)
    return false;
  const params = jsonObject(request['params']);
  const argv = params['argv'];
  if (!Array.isArray(argv) || typeof argv[0] !== 'string')
    return false;
  const path = argv[0].split('/');
  const executable = path.at(-1);
  return (executable === npmProgram && (argv[1] === cleanInstall || argv[1] === regularInstall)) ||
    (executable === gitProgram && argv[1] === cloneRepository);
}

// Inspect exec-server input only. The native code-mode host keeps its own protocol.
/** Filter executor frames while allowing ordinary commands to continue. */
export function workerExecutor(reply: (value: WorkerRefusal) => void,
  observe?: (request: JsonObject) => void)
{
  let pending = Buffer.alloc(0);
  /** Forward ordinary frames and answer worker starts with the fixed refusal. */
  function forward(this: Transform, frame: Buffer)
  {
    const text = frame.toString('utf8');
    const request = jsonObject(JSON.parse(text));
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
    callback: TransformCallback)
  {
    try {
      pending = Buffer.concat([pending, chunk]);
      let newline = pending.indexOf(lineFeed);
      while (newline !== -1) {
        if (newline >= maxFrameBytes)
          throw new Error(invalidFrame);
        const frame = pending.subarray(0, newline + 1);
        forward.call(this, frame);
        pending = pending.subarray(newline + 1);
        newline = pending.indexOf(lineFeed);
      }
      // Ordinary uploads use base64 chunks larger than 64 KiB. Worker frames have
      // their separate 64 KiB limit; keep the ordinary transport large enough.
      if (pending.length > maxFrameBytes)
        throw new Error(invalidFrame);
      callback();
    } catch (cause) {
      callback(new Error(invalidFrame, { cause }));
    }
  }
  /** Refuse a stream that ends in the middle of a request. */
  function flush(callback: TransformCallback)
  {
    if (pending.length) {
      callback(new Error(invalidFrame));
      return;
    }
    callback();
  }
  const options = { transform, flush };
  return new Transform(options);
}
