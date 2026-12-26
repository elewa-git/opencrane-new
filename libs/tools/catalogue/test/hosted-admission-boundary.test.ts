import { createRequire } from 'node:module';
import { assert, it } from 'vitest';
import * as models from '@opencrane/tools';
import * as policy from '@opencrane/models/tool-policy';

function keepsWriterPrivate()
{
  assert.notProperty(models, 'writeHostedAdmission');
}
it('does not export the hosted admission writer to server callers', keepsWriterPrivate);

function keepsCommandPrivate()
{
  assert.notProperty(policy, 'saveToolCommand');
}
it('keeps the raw tool writer out of the policy reader', keepsCommandPrivate);

const serverRequire = createRequire(new URL('../../../../apps/server/package.json', import.meta.url));
const privateImports = [
  '@opencrane/tools-catalogue/hosted-admission',
  '@opencrane/tools-catalogue/src/hosted/hosted-admission.ts',
  '@opencrane/tools-catalogue/image-scan-evidence',
  '@opencrane/tools-catalogue/src/hosted/image-scan-evidence.ts',
];
function refusesPrivateImport(specifier: string)
{
  function resolveFromServer()
  {
    return serverRequire.resolve(specifier);
  }
  assert.throws(resolveFromServer, 'Package subpath');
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
