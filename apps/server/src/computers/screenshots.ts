/** @file Check viewing permission before saving a desktop screenshot as a file. */
import { fileUploadedDataSchema, fileRejectedDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { viewRequestHeader, viewRequestMarker } from '@opencrane/protocol-computers-viewing/values';
import { sameOrigin } from '../members/guard.ts';
import { chatHistory } from '@opencrane/conversations-writes';
import { FileRefusal, FileRefusalKind } from '@opencrane/files/refusals';
import { findPreviousUpload, uploadIdentity } from '@opencrane/files-submission/upload';
import { uploadFile } from '../files/inspection/upload.ts';
import type { FileOptions } from '../files/routes.types.ts';
import { viewAccess, ViewAccessRefused } from '@opencrane/computers-viewing/access';
import { sameViewComputer } from '@opencrane/computers-viewing/computer';
import type { LiveViewOptions } from '@opencrane/computers-viewing/options';
import { captureDesktop } from '@opencrane/computers-rfb/capture';

type Result = { status: 'appended' | 'infected' | 'conflict'; fileId: string;
  sequence?: number; error?: string };
type Capture = Awaited<ReturnType<typeof authoriseCapture>>;

const statuses = { appended: 201, infected: 422, conflict: 409 };

/** Offer screenshot capture through the same file checks as a member upload. */
export function registerScreenshots(app: FastifyInstance, config: AuthConfig,
  files?: FileOptions, view?: LiveViewOptions) {
  const pending = new Map<string, Promise<Result>>();
  /** Check the caller before returning a previous result or capturing a new image. */
  async function screenshot(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    if (!sessionFor(request, config, new Date())) {
      return reply.code(401).send({ status: 'refused', error: 'Sign in to capture a screenshot.' });
    }
    if (!files || !view) {
      return reply.code(503).send({ status: 'unavailable', error: 'Screenshot unavailable.' });
    }
    try {
      const capture = await authoriseCapture(config, files, view, request);
      const { conversationId, fileId } = capture;
      const rows = await chatHistory(files.store, files.silo, conversationId);
      const previous = findPreviousUpload(rows, fileId);
      if (!previous && !pending.has(fileId) && pending.size >= 4) {
        return reply.code(503).send({ status: 'unavailable', error: 'Screenshot busy. Retry shortly.' });
      }
      const result = previous
        ? savedScreenshot(previous, fileId)
        : await currentCapture(pending, files, view, capture);
      // Check the current session even when returning a saved file or sharing a capture.
      await capture.checkAccess();
      return reply.code(statuses[result.status]).send(result);
    } catch (error) {
      return captureFailure(request, reply, error);
    }
  }
  app.post('/api/conversations/:conversationId/screenshots', { bodyLimit: 1024 }, screenshot);
}

/** Accept a repeated file identifier only for a previous screenshot. */
function savedScreenshot(previous: StoredEvent, fileId: string): Result {
  const sequence = previous.sequence;
  const event = previous.event;
  if (event.type === FileEventType.Uploaded &&
      fileUploadedDataSchema.parse(event.data).screenshot) {
    return { status: 'appended', fileId, sequence };
  }
  if (event.type === FileEventType.Rejected &&
      fileRejectedDataSchema.parse(event.data).screenshot) {
    return { status: 'infected', fileId, sequence, error: 'File rejected: malware detected' };
  }
  throw new FileRefusal(FileRefusalKind.ReusedId);
}

/** Let concurrent requests for the same file share the running capture. */
function currentCapture(pending: Map<string, Promise<Result>>, files: FileOptions,
  view: LiveViewOptions, capture: Capture) {
  const { fileId } = capture;
  const previous = pending.get(fileId);
  if (previous) return previous;
  /** Release the in-flight request on success or failure so another attempt can start. */
  async function save() {
    try {
      return await captureFile(files, view, capture);
    } finally {
      pending.delete(fileId);
    }
  }
  const work = save();
  pending.set(fileId, work);
  return work;
}

/** Report loss of viewing permission as a file refusal and preserve the cause. */
async function captureComputer(view: LiveViewOptions, memberId: string, conversationId: string) {
  try {
    return await viewAccess(view, memberId, conversationId);
  } catch (error) {
    if (error instanceof ViewAccessRefused) {
      throw new FileRefusal(FileRefusalKind.Conversation, { cause: error });
    }
    throw error;
  }
}

/** Verify the session and bind the request to an authorised desktop and file store. */
async function authoriseCapture(config: AuthConfig, files: FileOptions, view: LiveViewOptions,
  request: FastifyRequest) {
  const session = sessionFor(request, config, new Date());
  if (!session || !isOrganisationSession(config, session) || !sameOrigin(request, config) ||
      request.headers[viewRequestHeader] !== viewRequestMarker) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  // Check that desktop access and file storage refer to the same silo and event log.
  if (files.silo !== view.silo || files.store !== view.store || files.binding.silo !== files.silo) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  const { conversationId } = z.object({ conversationId: recordIdSchema }).parse(request.params);
  const key = recordIdSchema.parse(request.headers['idempotency-key']);
  z.undefined().parse(request.body);
  const resolved = await files.feed.memberId(files.silo, config.issuerUrl, session.sub);
  if (!resolved) throw new FileRefusal(FileRefusalKind.Conversation);
  const memberId = resolved;
  const computer = await captureComputer(view, memberId, conversationId);
  /** Reject a closed session or a different computer before saving private pixels. */
  async function checkAccess() {
    if (!sessionFor(request, config, new Date())) {
      throw new FileRefusal(FileRefusalKind.Conversation);
    }
    const current = await captureComputer(view, memberId, conversationId);
    if (!sameViewComputer(current, computer)) {
      throw new FileRefusal(FileRefusalKind.Conversation);
    }
  }
  const uploadKey = `screenshot-${key}`;
  const fileId = uploadIdentity(files.silo, conversationId, memberId, uploadKey);
  return { computer, memberId, conversationId, fileId, uploadKey, checkAccess };
}

/** Recheck access around the capture and submit the image for inspection. */
async function captureFile(files: FileOptions, view: LiveViewOptions,
  capture: Capture): Promise<Result> {
  const { computer, memberId, conversationId, fileId, uploadKey, checkAccess } = capture;
  await checkAccess();
  const desktop = await view.open(computer);
  const { bytes, capturedAt, width, height } = await captureDesktop(desktop);
  await checkAccess();
  const details = { computerId: computer.computerId, generation: computer.generation,
    capturedAt, width, height };
  const input = { key: uploadKey, name: `Screenshot-${fileId.slice(0, 12)}.png`,
    bytes, screenshot: details, checkAccess };
  const upload = await uploadFile(files, memberId, conversationId, input);
  const result: Result = { status: upload.status, fileId };
  if ('sequence' in upload) {
    result.sequence = upload.sequence;
  }
  if ('error' in upload) {
    result.error = upload.error;
  }
  return result;
}

/** Keep diagnostic details in the log and return a safe refusal to Web. */
function captureFailure(request: FastifyRequest, reply: FastifyReply, error: unknown) {
  const access = error instanceof FileRefusal && error.kind === FileRefusalKind.Conversation;
  const reason = access ? 'access_changed' : 'capture_failed';
  request.log.warn({ operation: 'screenshot.capture', reason, err: error }, 'Screenshot refused');
  if (access) {
    return reply.code(403).send({ status: 'refused', reason,
      error: 'You need access to this chat to take a screenshot.' });
  }
  if (error instanceof FileRefusal) {
    return reply.code(error.statusCode).send({ status: 'refused', error: error.message });
  }
  const status = error instanceof z.ZodError ? 400 : 503;
  return reply.code(status).send({ status: 'refused', error: 'Screenshot could not be saved. Retry.' });
}
