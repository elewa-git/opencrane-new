import { constants } from 'node:fs';
import { access, readFile, readdir } from 'node:fs/promises';
import { expect, test, vi } from 'vitest';
import { publishComputerImage } from '../infra/package/publish-approved-images.mjs';
import { publishPackageImage } from '../infra/package/publish-package-image.mjs';

async function downloadsRetryAllErrors() {
  const scripts = await readdir('scripts');
  let downloadCount = 0;
  for (const script of scripts) {
    if (!/^fetch-.*\.sh$/.test(script)) continue;
    const source = await readFile(`scripts/${script}`, 'utf8');
    const commands = source.replace(/\\\n/g, ' ');
    const downloads = commands.matchAll(/\bcurl\b[^\n]*--retry\s+\d+[^\n]*/g);
    for (const [download] of downloads) {
      expect(download, script).toMatch(/--retry-all-errors\b/);
      expect(download, script).toMatch(/--retry-delay\s+5\b/);
      downloadCount += 1;
    }
  }
  expect(downloadCount).toBeGreaterThan(0);
}
test('tool downloads retry every curl error with a five-second delay', downloadsRetryAllErrors);

function mockPublisher() {
  return { publishPackageImage: vi.fn() };
}
vi.mock('../infra/package/publish-package-image.mjs', mockPublisher);

function publishesComputerThroughSharedHelper() {
  const manifestDigest = `sha256:${'b'.repeat(64)}`;
  const record = { archive: '/private/computer.tar', manifestDigest };
  const image = publishComputerImage(record);
  expect(image).toBe(`k3d-ocn-registry:5000/opencrane/computer@${manifestDigest}`);
  expect(publishPackageImage).toHaveBeenCalledWith(record.archive, image);
}
test('publishes a checked computer archive through the shared registry helper',
  publishesComputerThroughSharedHelper);

async function runnableLicenceDownloader() {
  const script = await readFile('infra/clamav/package.sh', 'utf8');
  const helper = 'scripts/fetch-hosted-syft.sh';
  const lines = script.split('\n');
  function callsDownloader(line) {
    return line.endsWith(helper);
  }
  const invocation = lines.find(callsDownloader);
  expect(invocation).toBeDefined();
  const program = invocation.split(' ')[0];
  if (program === helper) {
    await access(helper, constants.X_OK);
  } else {
    expect(program).toBe('sh');
    await access(helper, constants.R_OK);
  }
}
test('the packaging job can invoke its licence downloader with the checked file mode',
  runnableLicenceDownloader);

async function requiredRuntimeHelpersReachBuildContext() {
  const ignored = await readFile('.dockerignore', 'utf8');
  const entries = ignored.split('\n');
  const helpers = [
    'infra/clamav/database.mjs',
    'infra/package/object-credentials.mjs',
    'infra/package/object-lease-ready.mjs',
    'infra/package/pilot-storage.ts',
  ];
  for (const file of helpers) {
    expect(entries, `${file} must reach the image build`).toContain(`!${file}`);
  }
}
test('the packaged scanner and readiness helpers reach the application image build',
  requiredRuntimeHelpersReachBuildContext);
