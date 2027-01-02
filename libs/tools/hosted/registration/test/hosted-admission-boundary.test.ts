import { createRequire } from 'node:module';
import { assert, it } from 'vitest';
import * as imageReader from '@opencrane/tools-hosted-admission/reader';
import * as policy from '@opencrane/tools-review/policy';

function keepsWriterPrivate()
{
  assert.notProperty(imageReader, 'writeHostedAdmission');
}
it('does not export the hosted admission writer to server callers', keepsWriterPrivate);

function keepsCommandPrivate()
{
  assert.notProperty(policy, 'saveToolCommand');
}
it('keeps the raw tool writer out of the policy reader', keepsCommandPrivate);

const serverRequire = createRequire(new URL('../../../../../apps/server/package.json', import.meta.url));

/** Require the caller to choose a public operation before loading a tool package. */
function rejectsAggregate(specifier: string)
{
  function loadFromServer()
  {
    return serverRequire.resolve(specifier);
  }

  assert.throws(loadFromServer, /Cannot find module|No "exports" main defined/u);
}

const aggregates = [
  '@opencrane/tools',
  '@opencrane/tools-accounts',
  '@opencrane/tools-hosted-admission',
];
it.each(aggregates)('requires a specific tools module instead of %s', rejectsAggregate);

const privateImports = [
  '@opencrane/tools-catalogue/image-admission-writer',
  '@opencrane/tools-images-malware/walk',
  '@opencrane/tools-catalogue/hosted-admission',
  '@opencrane/tools-catalogue/src/hosted/hosted-admission.ts',
  '@opencrane/tools-hosted-admission/hosted-admission',
  '@opencrane/tools-hosted-admission/src/hosted-admission.ts',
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

function exposesOnlyImageReads()
{
  const operations = Object.keys(imageReader);
  operations.sort();
  const expected = ['foldHostedAdmission', 'readHostedAdmission', 'readHostedImageScanAttempt'];
  assert.deepEqual(operations, expected);
}
it('offers only decisions and scan attempts through the public image reader', exposesOnlyImageReads);
