/** @file Read only verified package records before selecting a cluster or changing a release. */
import { z } from 'zod';

const malformedRecord = 'Malformed package record';
const text = z.string();
const names = z.record(text, text);
const flag = z.boolean();
const acceptedHost = 'accepted-dev-box-366';
const hostOverride = z.literal(acceptedHost);
const emptyHeartbeat = '';
const hostCheck = z.object({ name: text, uid: text, failures: z.array(text) });
const hostPreflight = z.object({
  checkedAt: text,
  nodes: z.array(hostCheck),
  override: hostOverride.exactOptional(),
});

/** Check both the local slot and the namespace recorded when the package was prepared. */
export const packageOwner = z.object({
  worktree: text,
  slot: text,
  context: text,
  namespace: text,
  namespaceUid: text,
  release: text,
  // A receipt written before the first heartbeat still identifies its original owner.
  heartbeatAt: text.default(emptyHeartbeat),
  releaseSecretUid: text.exactOptional(),
  installId: text.exactOptional(),
  hostPreflight: hostPreflight.exactOptional(),
});

/** Match the namespace UID and both ownership annotations against this worktree. */
export const packageNamespace = z.object({
  metadata: z.object({ uid: text, annotations: names.exactOptional() }),
});

/** Confirm that the recorded target owns each node included in the cluster checks. */
export const clusterOwner = z.object({ id: text, nodes: names });

const condition = z.object({ type: text, status: text });
const conditions = z.array(condition);
const status = z.object({ conditions: conditions.exactOptional() });
const taints = z.array(z.object({ effect: text }));
const scheduling = z.object({
  unschedulable: flag.exactOptional(),
  taints: taints.exactOptional(),
});
const node = z.object({
  metadata: z.object({ name: text, uid: text, labels: names.exactOptional() }),
  spec: scheduling.exactOptional(),
  status: status.exactOptional(),
});

/** Check each node's identity and scheduling restrictions before counting eligible hosts. */
export const clusterNodes = z.object({ items: z.array(node) });

/** Require a string for every encoded Secret value, including fields inherited on upgrade. */
export const packageSecret = z.object({
  data: names.exactOptional(),
  immutable: flag.exactOptional(),
});

/** Check the release identity and its installation label before authorising removal. */
export const helmSecret = z.object({
  metadata: z.object({ uid: text, labels: names.exactOptional() }),
});

const service = z.object({ type: text.exactOptional(), clusterIP: text.exactOptional() });
const resource = z.object({ kind: text, spec: service.exactOptional() });

/** Inspect every live service, ingress and gateway for unwanted public routes. */
export const publicResources = z.object({ items: z.array(resource) });

/** Read the address of the private service used by Computers. */
export const gatewayService = z.object({ spec: service.exactOptional() });

/** Let a bootstrap Job with no status keep waiting for its first condition. */
export const bootstrapJob = z.object({ status: status.exactOptional() });

/** Require a numeric revision and state for every entry before choosing a rollback target. */
export const helmHistory = z.array(z.object({ revision: z.int(), status: text }));

/** Check the name of every release before allowing namespace deletion. */
export const helmReleases = z.array(z.object({ name: text }));

/**
 * Validate external JSON before a caller sees it. Do not pass parse errors or paths to
 * the operator because an invalid key or token can itself contain sensitive data.
 */
export function packageRecord<RecordType extends object>(source: string, schema: z.ZodType<RecordType>)
{
  try
  {
    const checked = schema.safeParse(JSON.parse(source));
    if (checked.success)
      return checked.data;
  }
  catch (cause)
  {
    if (!(cause instanceof SyntaxError))
      throw cause;
  }
  throw new Error(malformedRecord);
}
