/** @file Send the uploaded bytes to ClamAV and report the scanner verdict to Server tests. */

// Keep direct daemon checks in disposable test fixtures only.
// Adapted from OpenCrane 1 commit 10abd0ef6 (AGPL-3.0-or-later).
// See infra/clamav/upstream for the unchanged scanner and licence.
import { connect, type Socket } from 'node:net';
import { FileUnavailable, isDependencyOutage } from '@opencrane/files-submission/refusals';

const scanTimeoutMs = 60_000;
const maximumResponseLength = 4096;
const scanChunkBytes = 64 * 1024;
const lengthBytes = 4;
const cleanReply = 'stream: OK\0';
const invalidReply = 'Invalid scanner response';

/** Distinguish a completed scan from an unavailable or invalid daemon reply. */
export const ScanResult = {
  /** No signature matched the uploaded bytes. */
  Clean: 'clean',
  /** The scanner reported a matching signature. */
  Infected: 'infected',
} as const;

type ScanVerdict = typeof ScanResult[keyof typeof ScanResult];

/** Resolve only clean or infected replies and report a scanner outage on timeout. */
export function scanFile(host: string, port: number, bytes: Buffer): Promise<ScanVerdict>
{
  /** Start a separate socket and deadline for this file. */
  function startScan(resolve: (verdict: ScanVerdict) => void, reject: (error: Error) => void)
  {
    const connection = { host, port };
    const socket = connect(connection);
    let response = '';

    /** Close the socket with the same typed error used for a scanner outage. */
    function timeOutScan()
    {
      socket.destroy(new FileUnavailable('scanner'));
    }
    const timeout = setTimeout(timeOutScan, scanTimeoutMs);

    /** Stop the deadline when the socket closes. */
    function clearScanTimeout()
    {
      clearTimeout(timeout);
    }

    /** Keep the original network error as the cause of an unavailable scan. */
    function failScan(error: Error)
    {
      if (isDependencyOutage(error) && !(error instanceof FileUnavailable)) {
        const cause = { cause: error };
        reject(new FileUnavailable('scanner', cause));
        return;
      }
      reject(error);
    }

    /** Wait for the complete reply and reject truncated or invalid verdicts. */
    function readScanResponse(chunk: Buffer)
    {
      response += chunk.toString();
      if (response.length > maximumResponseLength) {
        socket.destroy(new Error(invalidReply));
        return;
      }
      if (!response.includes('\0')) {
        return;
      }
      socket.destroy();
      if (response === cleanReply) {
        resolve(ScanResult.Clean);
      } else if (/^stream: .+ FOUND\0$/u.test(response)) {
        resolve(ScanResult.Infected);
      } else {
        reject(new Error(invalidReply));
      }
    }

    /** Reject an incomplete reply if the daemon closes its end of the connection. */
    function finishScanResponse()
    {
      if (!response.includes('\0')) {
        reject(new Error('Scanner disconnected'));
      }
    }

    /** Send the file only after the scanner has accepted the connection. */
    function sendScanRequest()
    {
      writeScanRequest(socket, bytes);
    }

    socket.once('close', clearScanTimeout);
    socket.on('error', failScan);
    socket.on('data', readScanResponse);
    socket.on('end', finishScanResponse);
    socket.once('connect', sendScanRequest);
  }
  return new Promise(startScan);
}

/** Write each chunk length before its bytes and end with a zero length. */
function writeScanRequest(socket: Socket, bytes: Buffer)
{
  socket.write('zINSTREAM\0');
  // The HTTP limit bounds memory; clamd receives the complete body in fixed-size chunks.
  for (let offset = 0; offset < bytes.length; offset += scanChunkBytes) {
    const chunk = bytes.subarray(offset, offset + scanChunkBytes);
    const size = Buffer.alloc(lengthBytes);
    size.writeUInt32BE(chunk.length);
    socket.write(size);
    socket.write(chunk);
  }
  socket.write(Buffer.alloc(lengthBytes));
}
