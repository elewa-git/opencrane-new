/** @file Authorise chat file requests before listing, uploading or streaming private content. */
import type {
  FastifyError,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
  RouteOptions,
} from 'fastify';
import type { Client } from 'minio/dist/esm/minio.mjs';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { maximumFileBytes } from '@opencrane/events-files';
import { DocumentRefusal, FileScanResult } from '@opencrane/events-files/names';
import {
  FileDependency,
  FileRefusal,
  FileRefusalKind,
  FileReplyStatus,
  FileUnavailable,
  isDependencyOutage,
  parseFileInput,
} from '@opencrane/files/refusals';
import { fileListApplying, findFileAtPath, visibleFiles } from '@opencrane/files-delivery';
import { ownConversation } from '@opencrane/files-submission/commands';
import { MemberRefusal } from '@opencrane/people/member-refusal';

import { requireMember } from '../members/guard.ts';
import { uploadFile } from './inspection/upload.ts';
import type { FileOptions } from './routes.types.ts';

const unexpectedFailure = 'Unexpected failure';
const bodyTooLarge = 'FST_ERR_CTP_BODY_TOO_LARGE';
const inlinePreview = 'true';
const id = recordIdSchema;
const conversationParams = z.object({ conversationId: id });
const viewQuery = z.object({ path: z.string(), preview: z.string().optional() });
const filename = z.string().regex(/^[\w][\w .()-]{0,119}$/u);

/** Register the conversation file list, upload and download routes with Server. */
export function registerFileRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  options?: FileOptions,
)
{
  /** Use the same access and failure checks before reading or changing chat files. */
  async function serveFile(
    request: FastifyRequest,
    reply: FastifyReply,
    handle: typeof handleFileView,
  )
  {
    reply.header('cache-control', 'no-store');
    if (!options) {
      const response = { status: FileReplyStatus.Unavailable };
      reply.code(503);
      return reply.send(response);
    }
    try {
      const context = await authorise(options, config, request, reply);
      return await handle(options, context, request, reply);
    } catch (error) {
      if (error instanceof Error) {
        return refuse(reply, error);
      }
      const failure = new Error(unexpectedFailure, { cause: error });
      return refuse(reply, failure);
    }
  }

  /** Check membership and file visibility before opening the storage stream. */
  function viewHandler(request: FastifyRequest, reply: FastifyReply)
  {
    return serveFile(request, reply, handleFileView);
  }
  app.get('/api/conversations/:conversationId/files/view', viewHandler);

  const limits = { bodyLimit: maximumFileBytes };

  /** Limit the raw upload parser and its refusal responses to this group of file routes. */
  function fileRoutes(scope: FastifyInstance, settings: typeof limits, done: () => void)
  {
    /** Refuse an expired session before Fastify allocates space for the body. */
    function authenticateUpload(
      request: FastifyRequest,
      _reply: FastifyReply,
      authenticated: HookHandlerDoneFunction,
    )
    {
      if (!sessionFor(request, config, new Date())) {
        authenticated(new FileRefusal(FileRefusalKind.Unauthenticated));
        return;
      }
      authenticated();
    }
    /** Use the same membership check for file lists and new uploads. */
    function fileHandler(request: FastifyRequest, reply: FastifyReply)
    {
      return serveFile(request, reply, handleFileRequest);
    }
    scope.setErrorHandler(handleParserError);
    // One raw file per request bounds memory without multipart or presigned credentials.
    const { bodyLimit } = settings;
    const parserOptions = { parseAs: 'buffer' as const, bodyLimit };
    scope.addContentTypeParser('application/octet-stream', parserOptions, parseFileBody);
    const route: RouteOptions = {
      method: ['GET', 'POST'],
      url: '/api/conversations/:conversationId/files',
      bodyLimit,
      onRequest: authenticateUpload,
      handler: fileHandler,
    };
    scope.route(route);
    done();
  }
  void app.register(fileRoutes, limits);
}

/** Keep the parser's bounded buffer intact so the scanner sees the exact uploaded bytes. */
function parseFileBody(
  _request: FastifyRequest,
  body: Buffer,
  done: (error: null, bytes: Buffer) => void,
)
{
  done(null, body);
}

/** Give an oversized body the same public response as an oversized file submission. */
function handleParserError(error: FastifyError, _request: FastifyRequest, reply: FastifyReply)
{
  reply.header('cache-control', 'no-store');
  if (error.code === bodyTooLarge) {
    const cause = { cause: error };
    const refusal = new FileRefusal(FileRefusalKind.TooLarge, cause);
    return refuse(reply, refusal);
  }
  if (error instanceof FileRefusal) {
    return refuse(reply, error);
  }
  return reply.send(error);
}

/** Keep a missing path private unless the requester created the conversation. */
async function handleFileView(
  options: FileOptions,
  context: Awaited<ReturnType<typeof authorise>>,
  request: FastifyRequest,
  reply: FastifyReply,
)
{
  const { memberId, conversationId, joinPosition, createdBy } = context;
  const query = viewQuery.safeParse(request.query);
  const { path, preview } = parseFileInput(query);
  const file = await findFileAtPath(options, conversationId, path, joinPosition);
  if (!file) {
    if (createdBy !== memberId) {
      throw new FileRefusal(FileRefusalKind.Conversation);
    }
    const response = { status: FileReplyStatus.NotFound };
    reply.code(404);
    return reply.send(response);
  }
  if (!file.screenshot && createdBy !== memberId) {
    throw new FileRefusal(FileRefusalKind.Conversation);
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
  if (preview === inlinePreview) {
    disposition = 'inline';
  }
  reply.header('Content-Type', file.mime);
  reply.header('Content-Length', file.size);
  reply.header('Cache-Control', 'private, no-store');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
  reply.header('Content-Disposition', `${disposition}; filename="${file.name}"`);
  return reply.send(stream);
}

/** Return a current list or submit the validated upload on behalf of this member. */
async function handleFileRequest(
  options: FileOptions,
  context: Awaited<ReturnType<typeof authorise>>,
  request: FastifyRequest,
  reply: FastifyReply,
)
{
  const { memberId, conversationId, joinPosition, createdBy } = context;
  if (request.method === 'GET') {
    if (await fileListApplying(options, conversationId)) {
      const response = { status: FileReplyStatus.Applying };
      reply.code(425);
      return reply.send(response);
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
}

/** Check the chat before reading a file and check upload rights before accepting a write. */
async function authorise(
  options: FileOptions,
  config: AuthConfig,
  request: FastifyRequest,
  reply: FastifyReply,
)
{
  const parameters = conversationParams.safeParse(request.params);
  const { conversationId } = parseFileInput(parameters);
  const checks = { write: request.method === 'POST', conversationId };
  const context = await requireMember(request, reply, config, options, checks);
  const { memberId, access } = context;
  const { historyPosition: joinPosition, createdBy } = access;
  if (access.mode !== ConversationMode.Assistant || !createdBy) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  if (request.method === 'POST') {
    const upload = { uploading: true };
    await ownConversation(options.store, options.silo, conversationId, memberId, upload);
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

/** Return the public file error without sending validation data or service details. */
function refuse(reply: FastifyReply, error: Error)
{
  if (error instanceof MemberRefusal) {
    if (error.statusCode === 401) {
      const refusal = new FileRefusal(FileRefusalKind.Unauthenticated, { cause: error });
      return refuse(reply, refusal);
    }
    if (error.statusCode === 403) {
      const refusal = new FileRefusal(FileRefusalKind.Conversation, { cause: error });
      return refuse(reply, refusal);
    }
    const response = { status: error.status };
    reply.code(error.statusCode);
    return reply.send(response);
  }
  if (error instanceof FileRefusal) {
    const response = {
      status: FileReplyStatus.Refused,
      error: error.message,
      ...(error.reason ? { reason: error.reason } : {}),
    };
    if (error.reason) {
      const details = { reason: error.reason };
      reply.log.info(details, 'Upload refused');
    }
    reply.code(error.statusCode);
    return reply.send(response);
  }
  if (error instanceof FileUnavailable) {
    const response = { status: FileReplyStatus.Unavailable, error: error.message };
    reply.code(error.statusCode);
    return reply.send(response);
  }
  const details = { status: FileReplyStatus.Failed, errorName: error.name };
  reply.log.error(details, 'File request failed');
  const response = { status: FileReplyStatus.Failed, error: unexpectedFailure };
  reply.code(500);
  return reply.send(response);
}

/** Reject an unsafe name before accepting the request as a conversation attachment. */
function parseUploadName(value: FastifyRequest['headers']['x-file-name'])
{
  const parsed = filename.safeParse(value);
  if (!parsed.success) {
    const details = { reason: DocumentRefusal.UnsafeName, cause: parsed.error };
    throw new FileRefusal(FileRefusalKind.InvalidRequest, details);
  }
  return parsed.data;
}
