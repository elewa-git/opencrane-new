import { readFile } from 'node:fs/promises';
import { assert, describe, it } from 'vitest';

const dockerfiles = [
  new URL('../../Dockerfile', import.meta.url),
  new URL('../upload-base.Dockerfile', import.meta.url),
];

async function readDockerfile(dockerfileUrl: URL): Promise<string>
{
  return readFile(dockerfileUrl, 'utf8');
}

async function checksDownloadBounds()
{
  const pending = dockerfiles.map(readDockerfile);
  const dockerfileContents = await Promise.all(pending);

  for (const dockerfile of dockerfileContents) {
    const timeouts = dockerfile.match(/timeout -v -k 10s \S+ apt-get/g) ?? [];
    assert.isAbove(timeouts.length, 0);
    assert.isTrue(timeouts.every(hasTwentyFiveMinuteTimeout));
    assert.include(dockerfile, "'Acquire::http::Timeout \"30\";'");
    assert.include(dockerfile, "'Acquire::https::Timeout \"30\";'");
    assert.include(dockerfile, "'Acquire::Retries \"5\";'");
  }
}

function checksAptTimeouts()
{
  it('allows cold downloads while bounding a stalled apt command', checksDownloadBounds);
}
describe('computer image apt timeouts', checksAptTimeouts);

function hasTwentyFiveMinuteTimeout(command: string): boolean
{
  return command.endsWith(' 25m apt-get');
}
