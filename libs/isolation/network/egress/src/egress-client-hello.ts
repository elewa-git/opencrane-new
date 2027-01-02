/** @file Verify the requested host in the first TLS message before connecting upstream. */
import type { Socket } from 'node:net';

/** Keep malformed handshake bytes out of error reports. */
function refuse() {
  return new Error('egress_tls_refused');
}

class TlsFields {
  private offset = 0;
  private readonly bytes: Buffer;
  /** Limit reads to the current TLS field. */
  constructor(bytes: Buffer) {
    this.bytes = bytes;
  }
  /** Let the parser detect unexpected trailing bytes. */
  get remaining() {
    return this.bytes.length - this.offset;
  }
  /** Advance past one field or reject a truncated record. */
  take(size: number): Buffer {
    if (size > this.remaining) {
      throw refuse();
    }
    const field = this.bytes.subarray(this.offset, this.offset + size);
    this.offset += size;
    return field;
  }
  /** Read a TLS integer in network byte order. */
  number(width: number) {
    const field = this.take(width);
    return field.readUIntBE(0, width);
  }
  /** Read a length-prefixed field without crossing the enclosing record. */
  vector(width = 2) {
    const length = this.number(width);
    return this.take(length);
  }
}

/** Require one server name that matches the approved host exactly. */
function checkNames(bytes: Buffer, host: string) {
  const extension = new TlsFields(bytes);
  const names = new TlsFields(extension.vector());
  if (extension.remaining !== 0 || names.number(1) !== 0) {
    throw refuse();
  }
  const name = names.vector();
  if (names.remaining !== 0 || !name.equals(Buffer.from(host, 'ascii'))) {
    throw refuse();
  }
}

/** Reject repeated extensions and hidden or missing server names. */
function checkExtensions(bytes: Buffer, host: string) {
  const extensions = new TlsFields(bytes);
  const seen = new Set<number>();
  while (extensions.remaining > 0) {
    const type = extensions.number(2);
    const value = extensions.vector();
    // Refuse hidden names and duplicate extensions instead of choosing one interpretation.
    if (type === 0xfe0d || seen.has(type)) {
      throw refuse();
    }
    seen.add(type);
    if (type === 0) {
      checkNames(value, host);
    }
  }
  if (!seen.has(0)) {
    throw refuse();
  }
}

/** Validate the complete handshake before allowing a connection to the host. */
function checkHello(record: Buffer, host: string) {
  const handshake = new TlsFields(record);
  if (handshake.number(1) !== 1) {
    throw refuse();
  }
  const hello = new TlsFields(handshake.vector(3));
  if (handshake.remaining !== 0 || hello.number(2) !== 0x0303) {
    throw refuse();
  }
  hello.take(32);
  const session = hello.vector(1);
  const ciphers = hello.vector();
  const compression = hello.vector(1);
  if (session.length > 32 || ciphers.length === 0 || ciphers.length % 2 !== 0 ||
      !compression.equals(Buffer.from([0]))) {
    throw refuse();
  }
  checkExtensions(hello.vector(), host);
  if (hello.remaining !== 0) {
    throw refuse();
  }
}

/** Pause the socket after checking the first TLS record and return all buffered bytes. */
export function readEgressHello(socket: Socket, host: string, signal: AbortSignal) {
  /** Collect a handshake even when it arrives in several TCP packets. */
  function read(resolve: (bytes: Buffer) => void, reject: (error: Error) => void) {
    let bytes = Buffer.alloc(0);
    /** Stop consuming the socket as soon as the check finishes. */
    function cleanup() {
      socket.pause();
      socket.off('data', received);
      signal.removeEventListener('abort', failed);
    }
    /** Stop reading and reject an invalid or cancelled handshake. */
    function failed() {
      cleanup();
      reject(refuse());
    }
    /** Bound the buffered input and check the record as soon as it is complete. */
    function received(chunk: Buffer) {
      if (bytes.length + chunk.length > 16_384) {
        return failed();
      }
      bytes = Buffer.concat([bytes, chunk]);
      if (bytes.length < 5) {
        return;
      }
      const length = bytes.readUInt16BE(3);
      if (bytes[0] !== 22 || bytes[1] !== 3 || ![1, 2, 3].includes(bytes[2]!) ||
          length > 16_379) {
        return failed();
      }
      if (bytes.length < length + 5) {
        return;
      }
      try {
        checkHello(bytes.subarray(5, length + 5), host);
      } catch {
        return failed();
      }
      cleanup();
      resolve(bytes);
    }
    signal.addEventListener('abort', failed, { once: true });
    socket.on('data', received);
    if (signal.aborted) {
      failed();
    } else {
      socket.resume();
    }
  }
  return new Promise<Buffer>(read);
}
