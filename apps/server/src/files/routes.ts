/** @file Authorise chat file requests before listing, uploading or streaming private content. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type {
  FastifyBodyParser,
  FastifyError,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from 'fastify';
import type { Client } from 'minio/dist/esm/minio.mjs';
import { z } from 'zod';
import type { AuthConfig } from '@opencrane/auth/config';
import type { ChatOptions } from '../chat/options.ts';
import { sessionFor } from '@opencrane/auth/request-session';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { requireMember } from '../members/guard.ts';
import { ownConversation } from '@opencrane/files-submission/commands';
import { DocumentRefusal, FileScanResult } from '@opencrane/events-files/names';
import { maximumFileBytes } from '@opencrane/events-files';
import { uploadFile } from './inspection/upload.ts';
import {
  FileDependency,
  FileRefusal,
  FileRefusalKind,
  FileUnavailable,
  isDependencyOutage,
  parseFileInput,
} from '@opencrane/files/refusals';
import type { FileOptions as SubmissionOptions } from '@opencrane/files-submission/options';
import { fileListApplying, findFileAtPath, visibleFiles } from '@opencrane/files-delivery';

export interface FileOptions extends Omit<ChatOptions, 'keys'>, SubmissionOptions {
  objects: Client;
}

const id = recordIdSchema;
const conversationParams = z.object({ conversationId: id });
const viewQuery = z.object({ path: z.string(), preview: z.string().optional() });
const filename = z.string().regex(/^[\w][\w .()-]{0,119}$/u);

/** Register the conversation file list, upload and download routes with Server. */
export function registerFileRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  options?: FileOptions,
) {
  async function viewHandler(request: FastifyRequest, reply: FastifyReply) {
    return handleFileView(options, config, request, reply);
  }
  app.get('/api/conversations/:conversationId/files/view', viewHandler);

  /** Limit the raw upload parser and its refusal responses to this group of file routes. */
  function fileRoutes(scope: FastifyInstance, _settings: unknown, done: () => void) {
    function authenticateUpload(
      request: FastifyRequest,
      _reply: FastifyReply,
      authenticated: HookHandlerDoneFunction,
    ) {
      if (!sessionFor(request, config, new Date())) {
        authenticated(new FileRefusal(FileRefusalKind.Unauthenticated));
        return;
      }
      authenticated();
    }
    async function fileHandler(request: FastifyRequest, reply: FastifyReply) {
      return handleFileRequest(options, config, request, reply);
    }
    scope.setErrorHandler(handleParserError);
    // One raw file per request bounds memory without multipart or presigned credentials.
    const parserOptions = { parseAs: 'buffer' as const, bodyLimit: maximumFileBytes };
    scope.addContentTypeParser('application/octet-stream', parserOptions, parseFileBody);
    const route = {
      method: ['GET', 'POST'] as ('GET' | 'POST')[],
      url: '/api/conversations/:conversationId/files',
      bodyLimit: maximumFileBytes,
      onRequest: authenticateUpload,
      handler: fileHandler,
    };
    scope.route(route);
    done();
  }
  void app.register(fileRoutes);
}

const parseFileBody: FastifyBodyParser<Buffer> = function parseFileBody(_request, body, done) {
  done(null, body);
};

function handleParserError(error: FastifyError, _request: FastifyRequest, reply: FastifyReply) {
  reply.header('cache-control', 'no-store');
  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    const cause = { cause: error };
    const refusal = new FileRefusal(FileRefusalKind.TooLarge, cause);
    return refuse(reply, refusal);
  }
  if (error instanceof FileRefusal) {
    return refuse(reply, error);
  }
  return reply.send(error);
}

async function handleFileView(
  options: FileOptions | undefined,
  config: AuthConfig,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  reply.header('cache-control', 'no-store');
  if (!options) {
    const response = { status: 'unavailable' };
    reply.code(503);
    return reply.send(response);
  }
  try {
    const context = await authorise(options, config, request, reply);
    const { memberId, conversationId, joinPosition, createdBy } = context;
    const query = viewQuery.safeParse(request.query);
    const { path, preview } = parseFileInput(query);
    const file = await findFileAtPath(options, conversationId, path, joinPosition);
    if (!file) {
      if (createdBy !== memberId) throw new FileRefusal(FileRefusalKind.Conversation);
      const response = { status: 'not_found' };
      reply.code(404);
      return reply.send(response);
    }
    if (!file.screenshot) {
      if (createdBy !== memberId) throw new FileRefusal(FileRefusalKind.Conversation);
    }
    let stream: Awaited<ReturnType<Client['getObject']>>;
    try {
      stream = await options.objects.getObject('files', file.objectKey);
    } catch (error) {
      if (error instanceof Error && isDependencyOutage(error)) {
        const cause = { cause: error };
        throw new FileUnavailable(FileDependency.ObjectStore, cause);
      }
      throw error;
    }
    let disposition = 'attachment';
    if (preview === 'true') {
      disposition = 'inline';
    }
    reply.header('Content-Type', file.mime);
    reply.header('Content-Length', file.size);
    reply.header('Cache-Control', 'private, no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    reply.header('Content-Disposition', `${disposition}; filename="${file.name}"`);
    return reply.send(stream);
  } catch (error) {
    return refuse(reply, error);
  }
}

async function handleFileRequest(
  options: FileOptions | undefined,
  config: AuthConfig,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  reply.header('cache-control', 'no-store');
  if (!options) {
    const response = { status: 'unavailable' };
    reply.code(503);
    return reply.send(response);
  }
  try {
    const context = await authorise(options, config, request, reply);
    const { memberId, conversationId, joinPosition, createdBy } = context;
    if (request.method === 'GET') {
      if (await fileListApplying(options, conversationId)) {
        const response = { status: 'applying' };
        return reply.code(425).send(response);
      }
      const rows = await visibleFiles(options, conversationId, memberId, joinPosition, createdBy);
      const response = { rows };
      return reply.send(response);
    }
    const name = parseUploadName(request.headers['x-file-name']);
    const header = id.safeParse(request.headers['idempotency-key']);
    const key = parseFileInput(header);
    if (!Buffer.isBuffer(request.body)) {
      throw new FileRefusal(FileRefusalKind.InvalidRequest);
    }
    const input = { key, name, bytes: request.body };
    const result = await uploadFile(options, memberId, conversationId, input);
    const status = uploadStatus(result.status);
    reply.code(status);
    return reply.send(result);
  } catch (error) {
    return refuse(reply, error);
  }
}

async function authorise(options: FileOptions, config: AuthConfig,
  request: FastifyRequest, reply: FastifyReply) {
  const parameters = conversationParams.safeParse(request.params);
  const { conversationId } = parseFileInput(parameters);
  const checks = { write: request.method === 'POST', conversationId };
  const context = await requireMember(request, reply, config, options, checks);
  const { memberId, access } = context;
  const { historyPosition: joinPosition, createdBy } = access;
  if (access.mode !== 'agent_session' || !createdBy) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  if (request.method === 'POST') {
    await ownConversation(options.store, options.silo, conversationId, memberId, false, true);
  }
  return { memberId, conversationId, joinPosition, createdBy };
}

type UploadStatus = Awaited<ReturnType<typeof uploadFile>>['status'];

/** Choose the HTTP status for a saved upload, scanner refusal or conflict. */
function uploadStatus(status: UploadStatus)
{
  switch (status) {
    case FileScanResult.Infected:
      return 422;
    case AppendStatus.Appended:
      return 201;
    case AppendStatus.Conflict:
      return 409;
  }
}

function refuse(reply: FastifyReply, error: unknown) {
  // Keep the file API's existing refusal messages.
  if (error instanceof MemberRefusal) {
    if (error.statusCode === 401) {
      const refusal = new FileRefusal(FileRefusalKind.Unauthenticated);
      return refuse(reply, refusal);
    }
    if (error.statusCode === 403) {
      const refusal = new FileRefusal(FileRefusalKind.Conversation);
      return refuse(reply, refusal);
    }
    return reply.code(error.statusCode).send({ status: error.status });
  }
  if (error instanceof FileRefusal) {
    const response = { status: 'refused', error: error.message,
      ...(error.reason ? { reason: error.reason } : {}) };
    if (error.reason) {
      const details = { reason: error.reason };
      reply.log.info(details, 'Upload refused');
    }
    reply.code(error.statusCode);
    return reply.send(response);
  }
  if (error instanceof FileUnavailable) {
    const response = { status: 'unavailable', error: error.message };
    reply.code(error.statusCode);
    return reply.send(response);
  }
  const response = { status: 'failed', error: 'Unexpected failure' };
  reply.code(500);
  return reply.send(response);
}

/** Reject an unsafe name before accepting the request as a conversation attachment. */
function parseUploadName(value: unknown) {
  const parsed = filename.safeParse(value);
  if (!parsed.success) {
    const details = { reason: DocumentRefusal.UnsafeName };
    throw new FileRefusal(FileRefusalKind.InvalidRequest, details);
  }
  return parsed.data;
}
