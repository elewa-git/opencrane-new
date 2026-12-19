import { createLogger } from '@opencrane/observability';
import { readFile } from 'node:fs/promises';
import { createScannerService } from '../clamav/service.mjs';
import { packagedScanner } from '../clamav/packaged.mjs';

const logger = createLogger('package-scanner');

/** Keep the verified scanner available for uploads until the package replaces it. */
async function main() {
  const settings = {
    manifestPath: '/run/scanner/signatures.json',
    releasePath: '/run/scanner/release.json',
    approvedSha: process.env.SCANNER_APPROVED_SHA,
    image: process.env.SCANNER_IMAGE,
    databaseDirectory: '/var/lib/clamav',
  };
  const scanner = await packagedScanner(settings);
  const trustBytes = await readFile('/run/scanner/trust.json', 'utf8');
  const trust = JSON.parse(trustBytes);
  const tls = {
    key: await readFile('/run/scanner/server.key'),
    cert: await readFile('/run/scanner/server.crt'),
  };
  const server = createScannerService({ scanner, tls, trust });
  /** Close active connections before the scanner leaves service. */
  function shutdown() {
    scanner.stop();
    server.closeAllConnections();
    server.close();
  }
  /** Report a bind error and release any scanner resources. */
  function listenFailed(cause) {
    failed(cause);
    shutdown();
  }
  server.once('error', listenFailed);
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  server.listen(8443, '0.0.0.0');
}

/** Preserve the cause of a startup failure in the service log. */
function failed(cause) {
  const err = new Error('Packaged scanner unavailable', { cause });
  logger.error({ err, reason: 'scanner_unavailable' }, 'Packaged scanner unavailable');
  process.exitCode = 1;
}

main().catch(failed);
