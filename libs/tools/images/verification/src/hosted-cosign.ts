/** @file Verify the publisher signature offline with the checked copy of Cosign. */
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { sha256Hex } from '@opencrane/events/digest';
import { HostedImageVerdict } from '@opencrane/events/hosted-image';

import type { Verification } from './publisher.types.ts';

const maximumCosignBytes = 160 * 1024 * 1024;
const maximumLogBytes = 64 * 1024;
const verificationTimeoutMs = 10_000;
const unavailable = 'Verifier unavailable';
const rejectedSignatureExit = 1;
const cleanup = { recursive: true, force: true };
const execute = promisify(execFile);
const pinnedCosignDigest = '064954c5d8c7e3b28188eee5b1727b31c411550bc5fefd41aa672d3c761d103a';

/** Copy the expected Cosign release before running it in a private directory. */
async function pinnedBinary(source: string, directory: string)
{
  const sourceFile = await stat(source);
  if (!sourceFile.isFile() || sourceFile.size > maximumCosignBytes)
  {
    throw new Error(unavailable);
  }
  const binary = join(directory, 'cosign');
  // Run the checked copy so a replaced operator file cannot change the verifier.
  await copyFile(source, binary);
  const checkedFile = await stat(binary);
  if (!checkedFile.isFile() || checkedFile.size !== sourceFile.size)
  {
    throw new Error(unavailable);
  }
  const bytes = await readFile(binary);
  const digest = sha256Hex(bytes);
  if (digest !== pinnedCosignDigest)
    throw new Error(unavailable);
  return binary;
}

/** Distinguish a rejected signature from a tool that could not run. */
function signatureWasRejected(error: Error): boolean
{
  if (!('code' in error) || error.code !== rejectedSignatureExit ||
    !('stderr' in error) || typeof error.stderr !== 'string')
    {
    return false;
  }
  // Recognise only Cosign's complete signature rejection messages. File and other
  // process errors also exit 1, so treat every unknown message as unavailable.
  const output = error.stderr.trimEnd();
  const lines = output.split('\n');
  const finalLine = lines.at(-1);
  const prefix = 'error during command execution: ';
  const rejections = [
    prefix + 'invalid signature when validating ASN.1 encoded signature',
    prefix + 'invalid signature when validating IEEE_P1363 encoded signature',
    prefix + 'ecdsa: Invalid IEEE_P1363 encoded bytes',
    prefix + 'crypto/rsa: verification error',
    prefix + 'failed to verify signature',
  ];
  return finalLine !== undefined && rejections.includes(finalLine);
}

/** Check the supplied signature against the operator’s publisher key. */
export async function verifyPublisherSignature(binary: string, publicKey: string,
  payload: string, signature: string): Promise<Verification['verdict']>
  {
  let directory: string | undefined;
  try
  {
    const prefix = join(tmpdir(), 'hosted-signature-');
    directory = await mkdtemp(prefix);
    const checkedBinary = await pinnedBinary(binary, directory);
    const keyPath = join(directory, 'publisher.pem');
    const payloadPath = join(directory, 'payload');
    const signaturePath = join(directory, 'signature');
    const privateFile = { mode: 0o600 };
    await writeFile(keyPath, publicKey, privateFile);
    await writeFile(payloadPath, payload, privateFile);
    await writeFile(signaturePath, signature, privateFile);
    // Supply local key material to stop Cosign 2.6.1 starting its TUF client.
    // Skip transparency logs, but still verify the signature with the operator key.
    const argumentsList = ['verify-blob', '--key', keyPath, '--signature', signaturePath,
      '--offline', '--insecure-ignore-tlog', payloadPath];
    const options = {
      timeout: verificationTimeoutMs,
      maxBuffer: maximumLogBytes,
      env: { HOME: directory, PATH: '/usr/bin:/bin', SIGSTORE_REKOR_PUBLIC_KEY: keyPath },
    };
    await execute(checkedBinary, argumentsList, options);
    return HostedImageVerdict.Pass;
  }
  catch (error)
  {
    // Keep process output private: return only the fixed verdict.
    if (error instanceof Error && signatureWasRejected(error))
    {
      return HostedImageVerdict.Fail;
    }
    return HostedImageVerdict.Unavailable;
  }
  finally
  {
    if (directory)
    {
      await rm(directory, cleanup);
    }
  }
}
