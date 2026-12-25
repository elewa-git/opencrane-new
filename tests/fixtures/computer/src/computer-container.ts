/** @file Run the selected Computer image with the capabilities and mounts used by tests. */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { UploadComputerOptions } from './upload-computer.types.ts';

const execute = promisify(execFile);
const dockerTimeoutMs = 120_000;
/** Name the local test image used when the fixture receives no explicit image. */
export const defaultImage = 'ocn-upload-computer:test';
const commandSchema = z.array(z.string());
const privateMounts = ['/run', '/home/codex', '/home/desktop', '/home/private', '/home/tool', '/tmp'];
const workspaceUser = '1001';
const writeScript = 'import pathlib,sys; path=pathlib.Path(sys.argv[1]); ' +
  'path.parent.mkdir(parents=True,exist_ok=True); path.write_bytes(sys.argv[2].encode())';

/** Return the output of a local Docker command and propagate failures to the test. */
export async function docker(...args: string[])
{
  const options = { timeout: dockerTimeoutMs };
  const result = await execute('docker', args, options);
  return result.stdout.trim();
}

/** Give the Computer a private volume and add only the capabilities required by the silo. */
function computerRunArguments(disk: string, fixture: UploadComputerOptions)
{
  const args = [
    'run', '-d', '--name', `upload-computer-${randomUUID()}`, '-p', '127.0.0.1::8081',
    '--cap-drop=ALL', '--cap-add=SETUID', '--cap-add=SETGID',
    '--cap-add=CHOWN', '--cap-add=DAC_OVERRIDE', '-v', `${disk}:/home/agent`,
  ];
  const environment = fixture.environment ?? {};
  for (const [name, value] of Object.entries(environment))
    args.push('-e', `${name}=${value}`);

  if (fixture.protected) {
    args.push(
      '--read-only', '--memory=256m', '--memory-swap=256m',
      '--ulimit=core=0:0', '--cap-add=SYS_PTRACE',
    );
    for (const path of privateMounts)
      args.push('--tmpfs', path);
  } else if (!fixture.installedSource) {
    const source = resolve('apps/computer/src');
    args.push('-v', `${source}:/app/src:ro`);
  }
  return args;
}

/** Read the image command once and reuse it with a new container name after each restart. */
export async function computerLauncher(
  disk: string,
  gateway: string,
  nodeOptions: string,
  fixture: UploadComputerOptions,
)
{
  const dockerfile = await readFile('apps/computer/Dockerfile', 'utf8');
  const commandLine = /^CMD (.+)$/mu.exec(dockerfile)?.[1];
  if (!commandLine)
    throw new Error('Computer image command missing');
  const command = commandSchema.parse(JSON.parse(commandLine));

  /** Start the selected image and return its id before querying its assigned port. */
  function launch()
  {
    const args = computerRunArguments(disk, fixture);
    const image = fixture.image ?? process.env['COMPUTER_TEST_IMAGE'] ?? defaultImage;
    args.push(
      '-e', 'POD_UID=fixture',
      '-e', `GATEWAY=${gateway}`,
      '-e', `NODE_OPTIONS=${nodeOptions}`,
      image, ...command,
    );
    return docker(...args);
  }

  return launch;
}

/** Direct each command to the current container, including after a restart. */
export function computerCommands(currentId: () => string)
{
  /** Run the supplied check inside the current Computer. */
  function exec(...args: string[])
  {
    return docker('exec', currentId(), ...args);
  }

  /** Stop the Computer temporarily without disconnecting its home volume. */
  function pause()
  {
    return docker('pause', currentId());
  }

  /** Let the Computer keep working after a test pause. */
  function resume()
  {
    return docker('unpause', currentId());
  }

  /** Read the text saved by the application inside the test container. */
  function read(path: string)
  {
    return exec('cat', path);
  }

  /** Write a workspace file as the agent so the test sees the real ownership rules. */
  function write(path: string, text: string)
  {
    return docker(
      'exec', '-u', workspaceUser, currentId(), '/opt/python/bin/python', '-c',
      writeScript, path, text,
    );
  }

  /** Return the modification time in seconds so tests can detect a rewritten file. */
  function mtime(path: string)
  {
    return exec('stat', '-c', '%Y', path);
  }

  return { exec, pause, resume, read, write, mtime };
}
