import { recordIdSchema } from '@opencrane/events';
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
import { fileUploadedDataSchema } from '@opencrane/events';
import type { AuthConfig } from '@opencrane/auth';
import { listFiles } from '@opencrane/projections';
import type { ChatOptions } from '../chat/routes.ts';
import { sessionFor } from '../members/routes.ts';
import { requireMember, MemberRefusal } from '../members/guard.ts';
import { ownConversation } from '@opencrane/files-submission/commands';
import { uploadFile, uploadLimit as limit } from '@opencrane/files-submission/upload';
import {
  FileRefusal,
  FileUnavailable,
  isDependencyOutage,
  parseFileInput,
} from '@opencrane/files';
import type { SubmissionOptions } from '@opencrane/files-submission';
import { fileListApplying, type FileListOptions } from '@opencrane/files/delivery';

export interface FileOptions extends Omit<ChatOptions, 'keys'>, SubmissionOptions {
  objects: Client;
}

const id = recordIdSchema;
const conversationParams = z.object({ conversationId: id });
const viewQuery = z.object({ path: z.string(), preview: z.string().optional() });
const filename = z.string().regex(/^[\w][\w .()-]{0,119}$/u);

export function registerFileRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  options?: FileOptions,
) {
  async function viewHandler(request: FastifyRequest, reply: FastifyReply) {
    return handleFileView(options, config, request, reply);
  }
  app.get('/api/conversations/:conversationId/files/view', viewHandler);

  function fileRoutes(scope: FastifyInstance, _settings: unknown, done: () => void) {
    function authenticateUpload(
      request: FastifyRequest,
      _reply: FastifyReply,
      authenticated: HookHandlerDoneFunction,
    ) {
      if (!sessionFor(request, config, new Date())) {
        authenticated(new FileRefusal('unauthenticated'));
        return;
      }
      authenticated();
    }
    async function fileHandler(request: FastifyRequest, reply: FastifyReply) {
      return handleFileRequest(options, config, request, reply);
    }
    scope.setErrorHandler(handleParserError);
    // One raw file per request bounds memory without multipart or presigned credentials.
    const parserOptions = { parseAs: 'buffer' as const, bodyLimit: limit };
    scope.addContentTypeParser('application/octet-stream', parserOptions, parseFileBody);
    const route = {
      method: ['GET', 'POST'] as ('GET' | 'POST')[],
      url: '/api/conversations/:conversationId/files',
      bodyLimit: limit,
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
    const refusal = new FileRefusal('file_too_large', cause);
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
    const { path, preview } = parseFileInput(viewQuery, request.query);
    const file = await findFileAtPath(options, conversationId, path, joinPosition);
    if (!file) {
      if (createdBy !== memberId) throw new FileRefusal('conversation_refused');
      const response = { status: 'not_found' };
      reply.code(404);
      return reply.send(response);
    }
    if (!file.screenshot) {
      if (createdBy !== memberId) throw new FileRefusal('conversation_refused');
    }
    let stream: Awaited<ReturnType<Client['getObject']>>;
    try {
      stream = await options.objects.getObject('files', file.objectKey);
    } catch (error) {
      if (isDependencyOutage(error)) {
        const cause = { cause: error };
        throw new FileUnavailable('object_store', cause);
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

/** Match the requested path to an upload saved in this chat since the caller joined. */
async function findFileAtPath(options: FileListOptions, conversationId: string, path: string,
  joinPosition: number) {
  const result = await options.db.query<{ position: string; data: unknown }>(
    `SELECT position, data FROM conversation_files WHERE silo = $1 AND conversation_id = $2
      AND position >= $3 ORDER BY position`, [options.silo, conversationId, joinPosition]);
  for (const row of result.rows) {
    const candidate = fileUploadedDataSchema.parse(row.data);
    if (path !== `uploads/${conversationId}/${candidate.fileId}/${candidate.name}`) continue;
    const saved = await options.store.readEvent(Number(row.position), performance.now() + 10_000);
    const file = fileUploadedDataSchema.parse(saved.event.data);
    if (saved.event.type !== 'file.uploaded' || saved.event.silo !== options.silo ||
        saved.event.subject !== `conversation-${conversationId}` ||
        file.conversationId !== conversationId || file.fileId !== candidate.fileId) {
      throw new FileRefusal('conversation_refused');
    }
    return file;
  }
  return undefined;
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
    const key = parseFileInput(id, request.headers['idempotency-key']);
    if (!Buffer.isBuffer(request.body)) {
      throw new FileRefusal('invalid_request');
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

/** Show other participants only screenshots and refuse an empty selection for them. */
async function visibleFiles(options: FileListOptions, conversationId: string, memberId: string,
  joinPosition: number, createdBy: string) {
  const rows = await listFiles(options.db, options.silo, conversationId, joinPosition);
  if (createdBy === memberId) return rows;
  function isScreenshot(file: (typeof rows)[number]) {
    return Boolean(file.screenshot);
  }
  const visible = rows.filter(isScreenshot);
  if (!visible.length) throw new FileRefusal('conversation_refused');
  return visible;
}

async function authorise(options: FileOptions, config: AuthConfig,
  request: FastifyRequest, reply: FastifyReply) {
  const { conversationId } = parseFileInput(conversationParams, request.params);
  const checks = { write: request.method === 'POST', conversationId };
  const context = await requireMember(request, reply, config, options, checks);
  const { memberId, access } = context;
  const { historyPosition: joinPosition, createdBy } = access;
  if (access.mode !== 'agent_session' || !createdBy) {
    throw new FileRefusal('conversation_refused');
  }
  if (request.method === 'POST') {
    await ownConversation(options.store, options.silo, conversationId, memberId, false, true);
  }
  return { memberId, conversationId, joinPosition, createdBy };
}

type UploadStatus = 'appended' | 'infected' | 'unavailable' | 'conflict';

function uploadStatus(status: UploadStatus) {
  switch (status) {
    case 'infected':
      return 422;
    case 'appended':
      return 201;
    case 'unavailable':
      return 503;
    case 'conflict':
      return 409;
  }
}

function refuse(reply: FastifyReply, error: unknown) {
  // Keep the file API's existing refusal messages.
  if (error instanceof MemberRefusal) {
    if (error.statusCode === 401) {
      const refusal = new FileRefusal('unauthenticated');
      return refuse(reply, refusal);
    }
    if (error.statusCode === 403) {
      const refusal = new FileRefusal('conversation_refused');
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

function parseUploadName(value: unknown) {
  const parsed = filename.safeParse(value);
  if (!parsed.success) {
    const details = { reason: 'unsafe_name' as const };
    throw new FileRefusal('invalid_request', details);
  }
  return parsed.data;
}
