// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
import type { IncomingMessage, ClientRequest } from 'node:http';
import type { RequestOptions } from 'node:https';

/** Use the caller's resolver, HTTPS connection and time limit for one remote service. */
export interface RemoteNetwork {
  resolve?: (hostname: string) => Promise<{ address: string; family: number }[]>;
  request?: (url: URL, options: RequestOptions,
    callback: (response: IncomingMessage) => void) => ClientRequest;
  deadlineMs?: number;
}
