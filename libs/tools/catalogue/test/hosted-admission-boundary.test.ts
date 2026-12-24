import { createRequire } from 'node:module';
import { assert, expect, it } from 'vitest';
import * as models from '@opencrane/tools';

function keepsWriterPrivate() {
  expect(models).not.toHaveProperty('writeHostedAdmission');
}
it('does not export the hosted admission writer to server callers', keepsWriterPrivate);

const serverRequire = createRequire(new URL('../../../../apps/server/package.json', import.meta.url));
const privateImports = [
  '@opencrane/tools-catalogue/hosted-admission',
  '@opencrane/tools-catalogue/src/hosted/hosted-admission.ts',
  '@opencrane/tools-catalogue/image-scan-evidence',
  '@opencrane/tools-catalogue/src/hosted/image-scan-evidence.ts',
];
function refusesPrivateImport(specifier: string) {
  function resolveFromServer() {
    return serverRequire.resolve(specifier);
  }
  expect(resolveFromServer).toThrow('Package subpath');
}
it.each(privateImports)('refuses the server package import %s', refusesPrivateImport);

async function exposesOnlyImageReads()
{
  const reader = await import('@opencrane/tools-catalogue/hosted-image-reader');
  const operations = Object.keys(reader);
  operations.sort();
  const expected = ['foldHostedAdmission', 'readHostedAdmission', 'readHostedImageScanAttempt'];
  assert.deepEqual(operations, expected);
}
it('offers only decisions and scan attempts through the public image reader', exposesOnlyImageReads);
