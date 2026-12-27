/** @file Renew storage leases and bound the time and memory used by MinIO requests. */

import { AsyncLocalStorage } from 'node:async_hooks';
import { request as httpRequest, IncomingMessage, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { urlToHttpOptions } from 'node:url';

import { Client } from 'minio/dist/esm/minio.mjs';
import { CredentialProvider } from 'minio/dist/esm/CredentialProvider.mjs';
import { Credentials } from 'minio/dist/esm/Credentials.mjs';

import { readStorageLease } from '@opencrane/auth/storage-lease';
import { FileDependency, FileUnavailable } from '@opencrane/files/refusals';

const defaultTimeoutMs = 60_000;
const maximumHeaderBytes = 16 * 1024;
const maximumBufferedBytes = 64 * 1024;
const rootPath = '/';
const objectVersion = 'versionId';
const secureProtocol = 'https:';
const defaultPorts = new Map([
  ['http:', 80],
  [secureProtocol, 443],
]);

type ResponseCallback = (response: IncomingMessage) => void;

/** Read Node's byte or text chunks and keep the original response metadata for MinIO. */
type StorageResponse = NodeJS.ReadableStream & Pick<IncomingMessage,
  'statusCode' | 'headers' | 'rawHeaders' | 'socket' | 'destroy'>;

interface RequestBounds {
  /** Cancel every request in this operation, including the region lookup. */
  signal: AbortSignal;
  /** Limit the time spent on each request even if the caller stays connected. */
  timeoutMs: number;
}

/** Keep cancellation and response limits in force below the storage client. */
function storageTransport(useSSL: boolean, context: AsyncLocalStorage<RequestBounds>)
{
  let nativeRequest = httpRequest;
  if (useSSL) {
    nativeRequest = httpsRequest;
  }

  function request(options: RequestOptions | string | URL, callback?: ResponseCallback):
    ReturnType<typeof httpRequest>;
  function request(url: string | URL, options: RequestOptions, callback?: ResponseCallback):
    ReturnType<typeof httpRequest>;
  /** Carry the caller’s time and cancellation limits through each HTTP request. */
  function request(
    input: RequestOptions | string | URL,
    optionsOrCallback?: RequestOptions | ResponseCallback,
    callback?: ResponseCallback,
  )
  {
    let requestOptions: RequestOptions;
    if (typeof input === 'string' || input instanceof URL) {
      const url = new URL(input);
      requestOptions = urlToHttpOptions(url);
    } else {
      requestOptions = input;
    }
    let onResponse = callback;
    if (typeof optionsOrCallback === 'function') {
      onResponse = optionsOrCallback;
    } else if (optionsOrCallback) {
      requestOptions = { ...requestOptions, ...optionsOrCallback };
    }

    const bounds = context.getStore();
    const timeoutMs = bounds?.timeoutMs ?? defaultTimeoutMs;
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (bounds)
      signals.push(bounds.signal);
    const signal = AbortSignal.any(signals);
    requestOptions = {
      ...requestOptions, signal, timeout: timeoutMs, maxHeaderSize: maximumHeaderBytes,
    };

    /** Report a failed transfer even after the socket closes. */
    function fail()
    {
      outgoing.destroy();
      // Report body failures even if consuming the response already closed the socket.
      outgoing.emit('error', new FileUnavailable(FileDependency.ObjectStore));
    }
    /** Handle outages and unexpected bodies before the storage client reads them. */
    function handleResponse(response: IncomingMessage)
    {
      if (response.statusCode === 503) {
        // Mark the outage before MinIO's retry wrapper loses the HTTP status.
        response.destroy();
        fail();
        return;
      }
      if (!isObjectResponse(requestOptions, response.statusCode)) {
        // Bound every body the SDK may collect, including unexpected successful statuses.
        const buffered = boundedResponse(response, onResponse);
        void buffered.catch(fail);
        return;
      }
      onResponse?.(response);
    }
    const outgoing = nativeRequest(requestOptions, handleResponse);
    outgoing.on('timeout', fail);
    return outgoing;
  }
  return { request };
}

/** Stream only the bytes of a successful object download. */
function isObjectResponse(options: RequestOptions, status: number | undefined)
{
  if (options.method !== 'GET')
    return false;
  const path = new URL(options.path ?? rootPath, 'http://storage.invalid');
  if (!/^\/[^/]+\/.+/.test(path.pathname))
    return false;
  for (const key of path.searchParams.keys()) {
    if (key !== objectVersion)
      return false;
  }
  if (status === 200)
    return true;
  // Accept partial bytes only when the SDK requested a range; otherwise it parses an error.
  return status === 206 && options.headers !== undefined && 'range' in options.headers;
}

/** Limit the response size before allowing the client to collect the body. */
async function boundedResponse(response: StorageResponse, callback?: ResponseCallback)
{
  const chunks: Buffer[] = [];
  let count = 0;
  try {
    for await (const chunk of response) {
      if (!Buffer.isBuffer(chunk))
        throw new FileUnavailable(FileDependency.ObjectStore);
      count += chunk.length;
      if (count > maximumBufferedBytes)
        throw new FileUnavailable(FileDependency.ObjectStore);
      chunks.push(chunk);
    }
    // Give the SDK a completed, bounded response with the original status and headers.
    const saved = new IncomingMessage(response.socket);
    saved.complete = true;
    saved.statusCode = response.statusCode;
    saved.headers = response.headers;
    saved.rawHeaders = response.rawHeaders;
    saved.push(Buffer.concat(chunks));
    saved.push(null);
    callback?.(saved);
  } finally {
    response.destroy();
  }
}

/** Only a short-lived, bucket-scoped lease reaches the server; each request reads its rotation. */
export function storageClient(url: string, leaseFile: string)
{
  const endpoint = new URL(url);
  const defaultPort = defaultPorts.get(endpoint.protocol);
  if (defaultPort === undefined || endpoint.username || endpoint.password ||
      endpoint.pathname !== rootPath) {
    throw new Error('Invalid storage endpoint');
  }
  const emptyCredentials = { accessKey: '', secretKey: '' };
  const credentialsProvider = new CredentialProvider(emptyCredentials);
  /** Read the current storage lease so the client can use a replacement immediately. */
  async function readCredentials()
  {
    const lease = await readStorageLease(leaseFile);
    return new Credentials(lease);
  }
  credentialsProvider.getCredentials = readCredentials;
  const useSSL = endpoint.protocol === secureProtocol;
  const context = new AsyncLocalStorage<RequestBounds>();
  const transport = storageTransport(useSSL, context);
  const options = {
    endPoint: endpoint.hostname,
    port: Number(endpoint.port || defaultPort),
    useSSL,
    transport,
    retryOptions: { disableRetry: true },
    credentialsProvider,
  };
  const client = new Client(options);
  /** Keep the caller’s limits attached to this operation across asynchronous calls. */
  function withBounds<Value>(bounds: RequestBounds, operation: () => Promise<Value>)
  {
    bounds.signal.throwIfAborted();
    return context.run(bounds, operation);
  }
  /** Apply cancellation to the whole download, including the initial region lookup. */
  function getObjectBounded(bucket: string, address: string, bounds: RequestBounds)
  {
    bounds.signal.throwIfAborted();
    /** Start the download inside the caller’s request context. */
    function download()
    {
      return client.getObject(bucket, address);
    }
    // Carry one capture's cancellation through region lookup and the object request.
    return context.run(bounds, download);
  }
  return Object.assign(client, { getObjectBounded, withBounds, endpoint: endpoint.origin });
}
