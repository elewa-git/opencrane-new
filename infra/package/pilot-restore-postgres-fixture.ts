import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

const image = 'mirror.gcr.io/library/postgres:17.6-alpine';
const packageRolesLock = 'pilot_restore_tests';

export async function lockPackageTestRoles(connection: PoolClient) {
  await connection.query('SELECT pg_advisory_lock(hashtext($1))', [packageRolesLock]);
}

export async function unlockPackageTestRoles(connection: PoolClient) {
  await connection.query('SELECT pg_advisory_unlock(hashtext($1))', [packageRolesLock]);
}

export function postgresFixtureCommand(command: 'pg_dump' | 'psql', database: string,
  input?: Buffer): Promise<Buffer> {
  const address = new URL(process.env['PG_TEST_URL']!);
  const name = `pilot-restore-client-${randomUUID()}`;
  const args = ['run', '--rm', '--interactive', '--name', name, '--network=host', '--env', 'PGPASSWORD',
    image, command, '--host', address.hostname, '--port', address.port || '5432',
    '--username', decodeURIComponent(address.username), '--dbname', database, '--no-password'];
  if (command === 'pg_dump') {
    args.push('--create', '--no-owner', '--no-privileges');
  } else {
    args.push('--set=ON_ERROR_STOP=1');
  }
  const env = { ...process.env, PGPASSWORD: decodeURIComponent(address.password) };
  function execute(resolve: (output: Buffer) => void, reject: (reason: Error) => void) {
    function completed(cause: Error | null, stdout: Buffer) {
      if (cause) {
        reject(new Error('PostgreSQL fixture operation failed', { cause }));
      } else {
        resolve(stdout);
      }
    }
    const options = { env, encoding: 'buffer' as const,
      timeout: 30_000, maxBuffer: 16 * 1024 * 1024 };
    const child = execFile('docker', args, options, completed);
    function inputFailed(cause: Error) {
      child.kill('SIGTERM');
      reject(new Error('PostgreSQL fixture input failed', { cause }));
    }
    child.stdin?.on('error', inputFailed);
    child.stdin?.end(input);
  }
  return new Promise<Buffer>(execute);
}
