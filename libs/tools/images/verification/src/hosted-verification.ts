/** @file Check that the approved publisher signed this repository, digest and platform. */
import { createPublicKey } from 'node:crypto';

import { sha256Hex as hash, sha256HexOfJson } from '@opencrane/events-digest';
import type { RunImageTool } from '@opencrane/tools-images-contracts/scan';
import { HostedImageVerdict } from '@opencrane/events-tools-images';
import {
  blobPrefix, HostedImageRefusal, maximumDescriptorBytes,
  maximumImageBytes, maximumLayerBytes, maximumSignatureBytes, signatureResource,
} from '@opencrane/tools-images-contracts/settings';

import { verifyPublisherSignature } from './hosted-cosign.ts';
import type {
  PublisherEvidence, PublisherRequest, PublisherTrust, RegistryRead, Request, Verification,
} from './publisher.types.ts';
import {
  requestSchema, trustSchema, signatureSchema, claimsSchema, manifestSchema, configSchema,
} from './schemas.ts';

const publicKeyFormat = 'spki';
const readDeadlineMs = 1_000;
const verifierUnavailable = 'verifier_unavailable';
const registryUnavailable = 'registry_unavailable';

/** Identify the trusted publisher and the current version of its key. */
function trustEvidence(trust: PublisherTrust)
{
  const key = createPublicKey(trust.publicKey);
  const encoding = { type: publicKeyFormat, format: 'der' } as const;
  const encoded = key.export(encoding);
  const signerDigest = hash(encoded);
  const fields = [trust.version, trust.repository, signerDigest, trust.revoked];
  const trustDigest = sha256HexOfJson(fields);
  return { trustVersion: trust.version, signerDigest, trustDigest };
}

/** Check that the saved evidence still matches the image and publisher. */
export function currentHostedVerification(evidence: PublisherEvidence, rawRequest: PublisherRequest,
  rawTrust: Partial<PublisherTrust>): boolean
  {
  try
  {
    const request = requestSchema.parse(rawRequest);
    const trust = trustSchema.parse(rawTrust);
    const current = trustEvidence(trust);
    return !trust.revoked && trust.repository === request.repository &&
      evidence.imageDigest === request.imageDigest && evidence.platform === request.platform &&
      evidence.trustVersion === current.trustVersion && evidence.trustDigest === current.trustDigest &&
      evidence.signerDigest === current.signerDigest;
  }
  catch
  {
    return false;
  }
}

class RegistryUnavailable extends Error
{
}
class ImageRefused extends Error
{
}

/** Read one registry object within the time and size limits. */
async function readBytes(read: RegistryRead, request: Request, resource: string, maximum: number)
{
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Limit how long a registry read may keep the check open. */
  function deadline(_resolve: (value: never) => void, reject: (error: Error) => void)
  {
    /** Stop a pending read when its deadline passes. */
    function expire()
    {
      controller.abort();
      reject(new RegistryUnavailable());
    }
    timer = setTimeout(expire, readDeadlineMs);
  }
  let value: Uint8Array;
  try
  {
    const timeout = new Promise<never>(deadline);
    const reading = read(request.repository, resource, controller.signal);
    value = await Promise.race([reading, timeout]);
  }
  catch
  {
    throw new RegistryUnavailable();
  }
  finally
  {
    clearTimeout(timer);
  }
  if (value.byteLength > maximum)
  {
    throw new ImageRefused();
  }
  return Buffer.from(value);
}

/** Check each object against its expected digest and size. */
async function readHashed(read: RegistryRead, request: Request, resource: string,
  maximum: number, size?: number)
  {
  const value = await readBytes(read, request, resource, maximum);
  if (blobPrefix + hash(value) !== resource || (size !== undefined && value.length !== size))
  {
    throw new ImageRefused();
  }
  return value;
}

/** Verify the requested platform and each layer listed in the manifest. */
async function checkImage(read: RegistryRead, request: Request)
{
  const resource = blobPrefix + request.imageDigest;
  const manifestBytes = await readHashed(read, request, resource, maximumDescriptorBytes);
  const manifestText = manifestBytes.toString();
  const manifest = manifestSchema.parse(JSON.parse(manifestText));
  const configBytes = await readHashed(read, request, manifest.config.digest, maximumDescriptorBytes,
    manifest.config.size);
  const configText = configBytes.toString();
  const config = configSchema.parse(JSON.parse(configText));
  if (`${config.os}/${config.architecture}` !== request.platform)
  {
    throw new ImageRefused();
  }
  let total = manifestBytes.length + configBytes.length;
  for (const layer of manifest.layers)
  {
    total += layer.size;
    if (total > maximumImageBytes)
    {
      throw new ImageRefused();
    }
    await readHashed(read, request, layer.digest, maximumLayerBytes, layer.size);
  }
}

/** Require a trusted publisher and verified image before reporting success. */
export async function verifyHostedImage(
  rawRequest: PublisherRequest,
  rawTrust: Partial<PublisherTrust>,
  read: RegistryRead,
  binary: string,
  run: RunImageTool,
): Promise<Verification>
{
  let reasonCode: typeof HostedImageRefusal.Signature | typeof HostedImageRefusal.Image =
    HostedImageRefusal.Signature;
  try
  {
    const request = requestSchema.parse(rawRequest);
    // Trust comes from the operator, separately from the installer's request.
    const trust = trustSchema.parse(rawTrust);
    if (trust.revoked || trust.repository !== request.repository)
    {
      throw new ImageRefused();
    }
    const pinned = trustEvidence(trust);
    const signatureBytes = await readBytes(read, request, signatureResource, maximumSignatureBytes);
    const signatureText = signatureBytes.toString();
    const signed = signatureSchema.parse(JSON.parse(signatureText));
    const signature = await verifyPublisherSignature(binary, trust.publicKey,
      signed.payload, signed.signature, run);
    if (signature === HostedImageVerdict.Unavailable)
    {
      return { verdict: HostedImageVerdict.Unavailable, reasonCode: verifierUnavailable };
    }
    if (signature !== HostedImageVerdict.Pass)
    {
      throw new ImageRefused();
    }
    const claims = claimsSchema.parse(JSON.parse(signed.payload));
    if (claims.critical.identity['docker-reference'] !== request.repository ||
        claims.critical.image['docker-manifest-digest'] !== blobPrefix + request.imageDigest)
        {
      throw new ImageRefused();
    }
    reasonCode = HostedImageRefusal.Image;
    await checkImage(read, request);
    // Recheck operator state after slow reads so rotation during inspection cannot pass.
    const evidence = { imageDigest: request.imageDigest, platform: request.platform, ...pinned };
    if (!currentHostedVerification(evidence, request, rawTrust))
    {
      return { verdict: HostedImageVerdict.Fail, reasonCode: HostedImageRefusal.Signature };
    }
    return { verdict: HostedImageVerdict.Pass, evidence };
  }
  catch (error)
  {
    if (error instanceof RegistryUnavailable)
    {
      return { verdict: HostedImageVerdict.Unavailable, reasonCode: registryUnavailable };
    }
    return { verdict: HostedImageVerdict.Fail, reasonCode };
  }
}
