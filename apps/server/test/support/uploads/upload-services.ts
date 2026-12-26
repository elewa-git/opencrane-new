/** @file Start disposable storage and scanning services for Server file tests. */

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'minio';
import { AssumeRoleProvider } from 'minio/dist/esm/AssumeRoleProvider.mjs';
import { until } from '@opencrane/authz/testing';
import { storageClient } from '@opencrane/files-storage';
import { scanFile, ScanResult } from './clamd.ts';

const exec = promisify(execFile);
const minioImage = 'mirror.gcr.io/alpine/minio:RELEASE.2025-10-15T17-29-55Z@sha256:' +
  'f93b327d2d9a81ef9d9a966d2c7fbe3ea4d657d23ed412566c20d488e9f73332';
const scannerImage = 'opencrane-upload-clamav:1.5.2-no-unrar';
const loopback = '127.0.0.1';
const dockerTimeoutMs = 120_000;
const scannerStartupMs = 120_000;
const testUser = 'upload-test';
const testPassword = 'disposable-upload-test';
const leaseSeconds = 900;
const usableLeaseMs = 840_000;

/** Capture the container id or published port returned by the local Docker client. */
async function docker(...args: string[])
{
  const options = { timeout: dockerTimeoutMs };
  const result = await exec('docker', args, options);
  return result.stdout.trim();
}

/** Read the loopback port assigned to one service in this test. */
async function port(id: string, target: string)
{
  const address = await docker('port', id, target);
  const fields = address.split(':');
  return Number(fields[1]);
}

/** Give the storage client a short lease scoped to the two upload buckets. */
async function leaseStorage(endpoint: string, directory: string)
{
  const statement = {
    Effect: 'Allow',
    Action: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:ListBucket'],
    Resource: [
      'arn:aws:s3:::quarantine', 'arn:aws:s3:::quarantine/*',
      'arn:aws:s3:::files', 'arn:aws:s3:::files/*',
    ],
  };
  const policy = { Version: '2012-10-17', Statement: [statement] };
  const settings = {
    stsEndpoint: endpoint,
    accessKey: testUser,
    secretKey: testPassword,
    durationSeconds: leaseSeconds,
    policy: JSON.stringify(policy),
  };
  const provider = new AssumeRoleProvider(settings);
  const lease = await provider.getCredentials();
  const leaseFile = `${directory}/lease`;
  const savedLease = { ...lease, expiresAt: Date.now() + usableLeaseMs };
  const permissions = { mode: 0o600 };
  await writeFile(leaseFile, JSON.stringify(savedLease), permissions);
  return storageClient(endpoint, leaseFile);
}

/** Wait for both services to accept real requests before the first test upload. */
async function waitForServices(client: Client, scannerPort: number)
{
  /** Require storage to accept the test credentials before creating buckets. */
  async function storageReady()
  {
    try {
      await client.listBuckets();
      return true;
    } catch {
      return false;
    }
  }

  /** Wait for the daemon to finish loading signatures and return a clean scan. */
  async function scannerReady()
  {
    try {
      const bytes = Buffer.from('clean');
      const result = await scanFile(loopback, scannerPort, bytes);
      return result === ScanResult.Clean;
    } catch {
      return false;
    }
  }

  await until(storageReady);
  await until(scannerReady, scannerStartupMs);
}

/** Start both services and return their clients. The caller must close them after the test. */
export async function uploadServices()
{
  const containers: string[] = [];
  const directory = await mkdtemp(`${tmpdir()}/upload-lease-`);

  /** Remove only these containers and the file that contains this test's lease. */
  async function close()
  {
    for (const id of containers)
      await docker('rm', '-f', '-v', id);
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }

  try {
    const minio = await docker(
      'run', '-d', '--user', '0:0', '--name', `upload-minio-${randomUUID()}`,
      '-p', `${loopback}::9000`,
      '-e', `MINIO_ROOT_USER=${testUser}`,
      '-e', `MINIO_ROOT_PASSWORD=${testPassword}`,
      minioImage, 'server', '/data',
    );
    containers.push(minio);
    await docker('build', '-t', scannerImage, 'infra/clamav');
    const config = resolve('infra/clamav/clamd.conf');
    const clam = await docker(
      'run', '-d', '--name', `upload-clam-${randomUUID()}`, '-p', `${loopback}::3310`,
      '-v', `${config}:/etc/clamav/upload.conf:ro`, '--entrypoint', '/usr/sbin/clamd',
      scannerImage, '--config-file=/etc/clamav/upload.conf',
    );
    containers.push(clam);
    const minioPort = await port(minio, '9000/tcp');
    const settings = {
      endPoint: loopback,
      port: minioPort,
      useSSL: false,
      accessKey: testUser,
      secretKey: testPassword,
    };
    const client = new Client(settings);
    const clamPort = await port(clam, '3310/tcp');
    await waitForServices(client, clamPort);
    for (const bucket of ['quarantine', 'files'])
      await client.makeBucket(bucket);
    const objects = await leaseStorage(`http://${loopback}:${minioPort}`, directory);

    /** Scan once and let the upload route check the result when it admits the file. */
    async function scan(bytes: Buffer)
    {
      const verdict = await scanFile(loopback, clamPort, bytes);

      /** Keep this result tied to the bytes that the daemon examined. */
      function validate()
      {
        return verdict;
      }
      return validate;
    }

    return { client, objects, scan, close };
  } catch (error) {
    await close();
    throw error;
  }
}
