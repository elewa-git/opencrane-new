/** @file Check installer inputs and retain the full Helm values needed to render upgrades. */
import { z } from 'zod';

import { PackageMode } from '../package/model-settings.types.ts';

const text = z.string();
const names = z.record(text, text);
const flag = z.boolean();
const extension = z.json();
const provider = z.object({
  mode: z.enum(PackageMode),
  qualification: flag.exactOptional(),
  chatGptLinkSecret: text.exactOptional(),
});

/** Require the reviewed chart version, image roles and Secret references together. */
export const packageReview = z.object({
  chartVersion: text,
  images: names,
  requiredSecrets: z.array(text),
});

const unused = '';
const publicAddress = z.strictObject({
  enabled: flag,
  host: text.default(unused),
  tlsSecret: text.default(unused),
});
const exposure = z.strictObject({
  ingress: flag,
  loadBalancer: flag,
  funnel: flag,
  public: publicAddress.exactOptional(),
});
const postgres = z.strictObject({
  mode: text,
  // Standalone Postgres has no operator or operator-managed credential references.
  operatorContract: text.default(unused),
  superuserSecret: text.default(unused),
  applicationSecret: text.default(unused),
});
const cluster = z.object({ enabled: flag });
const restore = z.object({ enabled: flag, backupId: text });

/** Read only the fields the installer uses after the package preflight has checked policy. */
export const packageSettings = z.object({
  images: names,
  secrets: names,
  exposure: exposure.exactOptional(),
  postgres: postgres.exactOptional(),
  natsCluster: cluster.exactOptional(),
  pilotRestore: restore.exactOptional(),
  models: provider.exactOptional(),
});

// Later Helm renders must receive all original settings, including those used only by the chart.
const enabled = z.object({ enabled: flag.exactOptional() });
const savedFlag = enabled.catchall(extension);
const previousExposure = z.object({ public: savedFlag.exactOptional() });
const savedExposure = previousExposure.catchall(extension);
const scanner = z.object({ approvedSha: text });
const savedScanner = scanner.catchall(extension);
const savedProvider = provider.catchall(extension);
const secretNames = z.object({
  scanner: text.exactOptional(),
  runtime: text.exactOptional(),
  runtimeFiles: text.exactOptional(),
});
const savedSecrets = secretNames.catchall(text);
const runtimeSettings = z.record(text, extension);
const savedRuntimeSettings = runtimeSettings.nullable();
const settings = z.object({
  keyCheckFingerprint: text.exactOptional(),
  keyCheckRevision: text.exactOptional(),
  personalApprovalFingerprint: text.exactOptional(),
  personalApprovalRevision: text.exactOptional(),
  chartVersion: text.exactOptional(),
  exposure: savedExposure.exactOptional(),
  pilotRestore: savedFlag.exactOptional(),
  images: names.exactOptional(),
  secrets: savedSecrets.exactOptional(),
  runtimeSettings: savedRuntimeSettings.exactOptional(),
  scanner: savedScanner.exactOptional(),
  models: savedProvider.exactOptional(),
});

/** Validate settings for the current or rollback revision without dropping other chart fields. */
export const installedSettings = settings.catchall(extension);
