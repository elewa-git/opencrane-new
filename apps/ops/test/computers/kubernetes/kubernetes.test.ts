/** @file Verify which Computer Pods may receive a command, credential or template replacement. */

import { generateKeyPairSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { SandboxClient } from '../../../src/worker/sandbox.ts';
import { fakeKubectl } from '../../../../../tests/fixtures/computer/fake-kubectl.ts';

// Keep these wire examples separate from the Isolation client that interprets them.
const Resource = { Sandbox: 'Sandbox', Claim: 'SandboxClaim', Pod: 'Pod' } as const;
const Mode = { Suspended: 'Suspended', Running: 'Running' } as const;
const Condition = {
  Ready: 'Ready',
  True: 'True',
  False: 'False',
  Terminated: 'PodTerminated',
} as const;
const sandboxUid = 'sandbox';
const anotherUid = 'another-sandbox';
const computerName = 'computer';
const foreignName = 'other';
const missing = 'missing';
const emptyReply = '';
const existingPod = '{"kind":"Pod"}';
const refusedPatch = "echo 'ValidatingAdmissionPolicy test-computer-sandbox denied' >&2; exit 1";
const acceptedPatch = 'exit 0';
const testConfig = '/unused-test-kubeconfig';

// Vary one observation at a time when testing readiness and drift.
const PodObservation = {
  Starting: 'starting',
  Terminating: 'terminating',
  WrongOwner: 'wrong owner',
  Missing: missing,
  MalformedReadiness: 'invalid status',
} as const;

const PreviousMode = {
  Unconfirmed: 'never confirmed',
  Forgotten: 'forgotten',
  Suspended: Mode.Suspended,
} as const;

async function patchesChangedModes()
{
  const fixture = await fakeKubectl();
  try {
    const kube = new SandboxClient(testConfig, 'test');
    await kube.mode(computerName, Mode.Suspended);
    await kube.mode(computerName, Mode.Suspended);
    const suspendedCalls = await fixture.commands();
    const suspendedCallsCheck = expect(suspendedCalls);
    suspendedCallsCheck.toHaveLength(1);
    await kube.mode(computerName, Mode.Running);
    await kube.mode(computerName, Mode.Running);
    const allCalls = await fixture.commands();
    const runningCallsCheck = expect(allCalls);
    runningCallsCheck.toHaveLength(2);
    const restarted = new SandboxClient(testConfig, 'test');
    await restarted.mode(computerName, Mode.Running);
    const restartCalls = await fixture.commands();
    const restartCallsCheck = expect(restartCalls);
    restartCallsCheck.toHaveLength(3);
  } finally {
    await fixture.close();
  }
}

it('patches a computer only when its requested mode changes', patchesChangedModes);

async function retriesAfterUnknownPatch()
{
  const script = 'case "$*" in *Suspended*) exit 1 ;; esac';
  const fixture = await fakeKubectl(script);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    await kube.mode(computerName, Mode.Running);
    const failedPatchCheck = expect(kube.mode(computerName, Mode.Suspended));
    await failedPatchCheck.rejects.toThrow('kubectl failed');
    await kube.mode(computerName, Mode.Running);
    const allCalls = await fixture.commands();
    const retriedPatchCheck = expect(allCalls);
    retriedPatchCheck.toHaveLength(3);
  } finally {
    await fixture.close();
  }
}

it('reapplies the old mode after a changed patch has an unknown result', retriesAfterUnknownPatch);

// Keep every template field in the comparison, including the ones this fixture never changes.
const jsonField = z.json();
const volumesField = z.object({ volumes: z.array(jsonField) });
const podSettings = volumesField.catchall(jsonField);
const podFields = z.object({ spec: podSettings });
const checkedPod = podFields.catchall(jsonField);
const sandboxSpec = z.object({ podTemplate: checkedPod });
const sandboxTemplate = z.object({ spec: sandboxSpec });
const replacementFields = z.object({ spec: sandboxSpec.catchall(jsonField) });
const replacementRequest = replacementFields.catchall(jsonField);
const credentialRequest = z.strictObject({
  id: z.string(),
  value: z.string(),
  expiresAt: z.int(),
  verifier: z.record(z.string(), jsonField),
});

/** Read the inspected Pod and its volumes from the template supplied to this installation. */
async function checkedPodTemplate()
{
  const templatePath = new URL('../../../../computer/sandbox-template.json', import.meta.url);
  const content = await readFile(templatePath, 'utf8');
  const checked = sandboxTemplate.parse(JSON.parse(content));
  return checked.spec.podTemplate;
}

async function detectsClusterDrift(refused: boolean)
{
  const podTemplate = await checkedPodTemplate();
  const sandbox = { kind: Resource.Sandbox, metadata: { uid: sandboxUid }, spec: { podTemplate } };
  const bindings = JSON.stringify({ items: [sandbox, { kind: Resource.Claim }] });
  const script = `case "$*" in
    *'get pods'*) printf '%s' '{"items":[]}' ;;
    *'--dry-run=server'*) ${refused ? refusedPatch : acceptedPatch} ;;
    *) printf '%s' '${bindings}' ;;
  esac`;
  const fixture = await fakeKubectl(script);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    const state = await kube.state(computerName);
    const driftCheck = expect(state?.outdated);
    driftCheck.toBe(refused);
    const calls = await fixture.commands();
    const admissionRequestCheck = expect(calls.at(-1));
    admissionRequestCheck.toContain('--dry-run=server');
  } finally {
    await fixture.close();
  }
}

it.each([true, false])('uses cluster admission to decide drift (%s)', detectsClusterDrift);

type ReadinessObservation = {
  sandboxReady?: boolean;
  sandboxTerminating?: boolean;
  sandboxMode?: typeof Mode.Suspended | typeof missing;
  pod?: typeof PodObservation[keyof typeof PodObservation];
  missingBinding?: typeof Resource.Sandbox | typeof Resource.Claim;
};

type ReadinessExample = ReadinessObservation & {
  label: string;
  expected?: { ready: boolean; podUid?: string };
};

const readinessExamples: ReadinessExample[] = [
  { label: 'the named Pod and Sandbox are ready', expected: { ready: true, podUid: 'named-pod' } },
  { label: 'the Sandbox is starting', sandboxReady: false,
    expected: { ready: false, podUid: 'named-pod' } },
  { label: 'the named Pod is starting', pod: PodObservation.Starting,
    expected: { ready: false, podUid: 'named-pod' } },
  { label: 'the first Ready status is malformed', pod: PodObservation.MalformedReadiness,
    expected: { ready: false, podUid: 'named-pod' } },
  { label: 'the named Pod is terminating', pod: PodObservation.Terminating,
    expected: { ready: false, podUid: 'named-pod' } },
  { label: 'the named Pod belongs to another Sandbox', pod: PodObservation.WrongOwner,
    expected: { ready: false } },
  { label: 'only a differently named owned Pod exists', pod: PodObservation.Missing,
    expected: { ready: false } },
  { label: 'the Sandbox is missing', missingBinding: Resource.Sandbox },
  { label: 'the claim is missing', missingBinding: Resource.Claim },
];

const readinessGet = 'get sandbox/computer sandboxclaim/computer pod/computer --ignore-not-found -o json';

function observedReady(ready: boolean)
{
  const status = ready ? Condition.True : Condition.False;
  return { conditions: [{ type: Condition.Ready, status }] };
}

function namedComputerPod(pod: ReadinessObservation['pod'])
{
  const ownerUid = pod === PodObservation.WrongOwner ? anotherUid : sandboxUid;
  const metadata = { name: computerName, uid: 'named-pod', ownerReferences: [
    { kind: Resource.Sandbox, name: computerName, uid: ownerUid, controller: true },
  ] };
  if (pod === PodObservation.Terminating) {
    Object.assign(metadata, { deletionTimestamp: '2026-12-14T08:00:00Z' });
  }
  if (pod === PodObservation.MalformedReadiness)
  {
    const conditions = [
      { type: Condition.Ready, status: true },
      { type: Condition.Ready, status: Condition.True },
    ];
    return { kind: Resource.Pod, metadata, status: { conditions } };
  }
  return { kind: Resource.Pod, metadata, status: observedReady(pod !== PodObservation.Starting) };
}

async function readinessKubectl(example: ReadinessObservation)
{
  const metadata = { name: computerName, uid: sandboxUid };
  if (example.sandboxTerminating) {
    Object.assign(metadata, { deletionTimestamp: '2026-12-14T08:00:00Z' });
  }
  const operatingMode = example.sandboxMode ?? Mode.Running;
  const spec = operatingMode === missing ? {} : { operatingMode };
  const sandbox = { kind: Resource.Sandbox, metadata, spec,
    status: observedReady(example.sandboxReady !== false) };
  const claim = { kind: Resource.Claim, metadata: { name: computerName, uid: 'claim' } };
  const bindings: (typeof sandbox | typeof claim)[] = [];
  if (example.missingBinding !== Resource.Sandbox)
    bindings.push(sandbox);
  if (example.missingBinding !== Resource.Claim)
    bindings.push(claim);
  const named = namedComputerPod(example.pod);
  const namedPods = example.pod === PodObservation.Missing ? [] : [named];
  const other = namedComputerPod(undefined);
  other.metadata.name = 'other-pod';
  other.metadata.uid = 'other-pod';
  const namedResult = JSON.stringify({ items: [...bindings, ...namedPods] });
  const bindingResult = JSON.stringify({ items: bindings });
  const podList = JSON.stringify({ items: [other, ...namedPods] });
  const script = `case "$*" in
    *'${readinessGet}'*) printf '%s' '${namedResult}' ;;
    *'get sandbox/computer sandboxclaim/computer '*) printf '%s' '${bindingResult}' ;;
    *'get pods '*) printf '%s' '${podList}' ;;
    *'patch sandbox/computer '*) exit 0 ;;
    *) exit 1 ;;
  esac`;
  return fakeKubectl(script);
}

async function checksNamedPodReadiness(example: ReadinessExample)
{
  const fixture = await readinessKubectl(example);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    const state = await kube.state(computerName);
    const calls = await fixture.commands();
    const expected = example.expected;
    if (expected) {
      const readinessCheck = expect.soft(state?.ready);
      readinessCheck.toBe(expected.ready);
      const podUidCheck = expect.soft(state?.podUid);
      podUidCheck.toBe(expected.podUid);
      const driftCheck = expect.soft(state?.outdated);
      driftCheck.toBe(false);
      const callsCheck = expect.soft(calls);
      callsCheck.toHaveLength(2);
      const probeCheck = expect.soft(calls[1]);
      probeCheck.toContain('patch sandbox/computer --type=merge --dry-run=server');
    } else {
      const missingStateCheck = expect.soft(state);
      missingStateCheck.toBeUndefined();
      const callsCheck = expect.soft(calls);
      callsCheck.toHaveLength(1);
    }
    const readRequestCheck = expect(calls[0]);
    readRequestCheck.toContain(readinessGet);
  } finally {
    await fixture.close();
  }
}

it.each(readinessExamples)('reads readiness from the named Pod when $label', checksNamedPodReadiness);

type DriftProbeExample = ReadinessObservation & {
  label: string;
  savedPodUid?: string;
  previousMode?: typeof PreviousMode[keyof typeof PreviousMode];
  skipsProbe?: boolean;
};

const driftProbeExamples: DriftProbeExample[] = [
  { label: 'the same Pod is ready after a confirmed Running patch',
    savedPodUid: 'named-pod', skipsProbe: true },
  { label: 'there is no saved Pod UID' },
  { label: 'the Pod UID has changed', savedPodUid: 'previous-pod' },
  { label: 'no mode patch was confirmed', savedPodUid: 'named-pod', previousMode: PreviousMode.Unconfirmed },
  { label: 'the confirmed mode was forgotten', savedPodUid: 'named-pod',
    previousMode: PreviousMode.Forgotten },
  { label: 'the confirmed mode was Suspended', savedPodUid: 'named-pod', previousMode: Mode.Suspended },
  { label: 'the Sandbox is starting', savedPodUid: 'named-pod', sandboxReady: false },
  { label: 'the Pod is starting', savedPodUid: 'named-pod', pod: PodObservation.Starting },
  { label: 'the Sandbox is terminating', savedPodUid: 'named-pod', sandboxTerminating: true },
  { label: 'the Pod is terminating', savedPodUid: 'named-pod', pod: PodObservation.Terminating },
  { label: 'the Pod belongs to another Sandbox', savedPodUid: 'named-pod', pod: PodObservation.WrongOwner },
  { label: 'the named Pod is missing', savedPodUid: 'named-pod', pod: PodObservation.Missing },
  { label: 'the Sandbox specifies Suspended', savedPodUid: 'named-pod', sandboxMode: Mode.Suspended },
  { label: 'the Sandbox has no mode in its spec', savedPodUid: 'named-pod', sandboxMode: missing },
];

async function checksDriftProbe(example: DriftProbeExample)
{
  const fixture = await readinessKubectl(example);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    if (example.previousMode !== PreviousMode.Unconfirmed) {
      const requestedMode = example.previousMode === Mode.Suspended ? Mode.Suspended : Mode.Running;
      await kube.mode(computerName, requestedMode);
    }
    if (example.previousMode === PreviousMode.Forgotten)
      kube.forgetMode(computerName);
    const state = await kube.state(computerName, example.savedPodUid);
    const calls = await fixture.commands();
    if (example.skipsProbe) {
      const readyPodCheck = expect.soft(state);
      readyPodCheck.toMatchObject({ ready: true, podUid: 'named-pod' });
      const probeResultCheck = expect.soft(state);
      probeResultCheck.not.toHaveProperty('outdated');
      const commandsCheck = expect(calls.join('\n'));
      commandsCheck.not.toContain('--dry-run=server');
    } else {
      const driftCheck = expect.soft(state?.outdated);
      driftCheck.toBe(false);
      const probeCheck = expect(calls.at(-1));
      probeCheck.toContain('patch sandbox/computer --type=merge --dry-run=server');
    }
  } finally {
    await fixture.close();
  }
}

it.each(driftProbeExamples)('checks whether to run the drift probe when $label', checksDriftProbe);

// Each case changes one guard on the suspended Computer or its home volume.
const UpgradeGuard = {
  Matching: 'matching',
  Assistant: 'assistant',
  Computer: 'computer',
  Volume: 'volume',
  VolumeLabel: 'volume-label',
  MissingVolume: 'missing-volume',
  Running: 'running',
  StaleGeneration: 'stale-status',
  Pod: 'pod',
} as const;
type UpgradeGuard = typeof UpgradeGuard[keyof typeof UpgradeGuard];

async function upgradesOnlySuspendedComputer(guard: UpgradeGuard)
{
  const podTemplate = await checkedPodTemplate();
  const metadata = { labels: { app: 'computer', 'sandbox.users.io/assistant': 'assistant',
    'sandbox.users.io/computer': 'computer' } };
  Reflect.set(podTemplate, 'metadata', metadata);
  const operatingMode = guard === UpgradeGuard.Running ? Mode.Running : Mode.Suspended;
  const sandbox = { kind: Resource.Sandbox, metadata: { name: computerName, uid: sandboxUid,
    resourceVersion: '7', generation: 3 }, spec: { operatingMode, podTemplate },
    status: { conditions: [{ type: Mode.Suspended, status: Condition.True, reason: Condition.Terminated,
      observedGeneration: 3 }] } };
  const pvc = { metadata: { labels: { 'sandbox.users.io/computer': 'computer' },
    ownerReferences: [{ kind: Resource.Sandbox, name: computerName, uid: sandboxUid, controller: true }] } };
  if (guard === UpgradeGuard.Assistant)
    metadata.labels['sandbox.users.io/assistant'] = foreignName;
  if (guard === UpgradeGuard.Computer)
    metadata.labels['sandbox.users.io/computer'] = foreignName;
  if (guard === UpgradeGuard.Volume)
    pvc.metadata.ownerReferences[0]!.uid = foreignName;
  if (guard === UpgradeGuard.VolumeLabel)
    pvc.metadata.labels['sandbox.users.io/computer'] = foreignName;
  if (guard === UpgradeGuard.StaleGeneration)
    sandbox.status.conditions[0]!.observedGeneration = 2;
  const template = { spec: { podTemplate: await checkedPodTemplate() } };
  const volumeReply = guard === UpgradeGuard.MissingVolume ? emptyReply : JSON.stringify(pvc);
  const podReply = guard === UpgradeGuard.Pod ? existingPod : emptyReply;
  const script = `case "$*" in
    *'get sandbox/computer '*) printf '%s' '${JSON.stringify(sandbox)}' ;;
    *'get pvc/home-computer '*) printf '%s' '${volumeReply}' ;;
    *'get pod/computer '*) printf '%s' '${podReply}' ;;
    *'get sandboxtemplate/computer '*) printf '%s' '${JSON.stringify(template)}' ;;
  esac`;
  const fixture = await fakeKubectl(script);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    if (guard !== UpgradeGuard.Matching) {
      const refusalCheck = expect(kube.upgrade(computerName, 'assistant'));
      await refusalCheck.rejects.toThrow();
    } else {
      await kube.upgrade(computerName, 'assistant');
    }
    const calls = await fixture.commands();
    const changes = calls.filter(isUpdate);
    const writesCheck = expect(changes);
    writesCheck.toHaveLength(guard === UpgradeGuard.Matching ? 1 : 0);
    if (guard === UpgradeGuard.Matching) {
      const expectedTemplate = await checkedPodTemplate();
      Reflect.set(expectedTemplate, 'metadata', metadata);
      const home = { name: 'home', persistentVolumeClaim: { claimName: 'home-computer' } };
      expectedTemplate.spec.volumes[0] = home;
      const expected = structuredClone(sandbox);
      expected.spec.podTemplate = expectedTemplate;
      const replacementCheck = expect(await fixture.input(replacementRequest));
      replacementCheck.toEqual(expected);
    }
    const commandsCheck = expect(calls.join('\n'));
    commandsCheck.not.toMatch(/patch pvc|delete sandbox/u);
  } finally {
    await fixture.close();
  }
}
function isUpdate(command: string): boolean
{
  return command.includes('replace -f -');
}
const guards = Object.values(UpgradeGuard);
it.each(guards)('updates only a suspended computer with its own home (%s)',
  upgradesOnlySuspendedComputer);

async function bindsOnlySameNameClaim(otherName: boolean)
{
  const claim = {
    metadata: { uid: 'claim', labels: { 'sandbox.users.io/assistant': 'assistant' } },
    status: { sandbox: { name: otherName ? foreignName : computerName } },
  };
  const sandbox = { metadata: { uid: sandboxUid, ownerReferences: [{ controller: true,
    uid: 'claim' }] } };
  const script = `case "$*" in
    *'get sandboxclaim/computer '*) printf '%s' '${JSON.stringify(claim)}' ;;
    *'get sandbox/computer '*|*'get sandbox/other '*) printf '%s' '${JSON.stringify(sandbox)}' ;;
    *'get pvc/home-other '*) printf '%s' '{"metadata":{"uid":"home"}}' ;;
    *'get pvc/home-computer '*)
      counter="$(dirname "$0")/pvc-read"
      if [ -f "$counter" ]; then printf '%s' '{"metadata":{"uid":"home"}}';
      else touch "$counter"; fi ;;
  esac`;
  const fixture = await fakeKubectl(script);
  try {
    const kube = new SandboxClient(testConfig, 'test');
    const started = performance.now();
    if (otherName) {
      const refusalCheck = expect(kube.claim(computerName, 'assistant'));
      await refusalCheck.rejects.toThrow(/different Sandbox name/u);
    } else {
      const claimCheck = expect(kube.claim(computerName, 'assistant'));
      await claimCheck.resolves.toBe('sandbox');
      const elapsedCheck = expect(performance.now() - started);
      elapsedCheck.toBeGreaterThanOrEqual(100);
    }
    const commands = await fixture.commands();
    const requestsCheck = expect(commands.join('\n'));
    requestsCheck.not.toMatch(/delete|replace|sandbox\/other/u);
  } finally {
    await fixture.close();
  }
}
it.each([true, false])('keeps the claim name and waits between reads (different: %s)',
  bindsOnlySameNameClaim);

async function deliversThroughAuthenticatedExec()
{
  const fixture = await fakeKubectl();
  const token = { id: 'fixture-id', value: 'fixture-value', expiresAt: Date.now() + 60_000 };
  const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const verifier = keys.publicKey.export({ format: 'jwk' });
  try {
    const kube = new SandboxClient(testConfig, 'test');
    await kube.credentials(computerName, token, verifier);
    await kube.credentials(computerName, token, verifier, true);
    const credentialCheck = expect(await fixture.input(credentialRequest));
    credentialCheck.toEqual({ ...token, verifier });
    const commands = await fixture.commands();
    const deliveriesCheck = expect(commands);
    deliveriesCheck.toHaveLength(2);
    for (const command of commands) {
      const execCheck = expect(command);
      execCheck.toContain('exec -i computer -c computer -- /usr/bin/env -u NODE_OPTIONS');
      const runtimeCheck = expect(command);
      runtimeCheck.toContain('/usr/local/bin/node --disable-sigusr1');
      const installerCheck = expect(command);
      installerCheck.toContain('/app/src/install-credential.ts');
      const secretCheck = expect(command);
      secretCheck.not.toContain(token.value);
      const destinationCheck = expect(command);
      destinationCheck.not.toContain('/proxy/credentials');
    }
  } finally {
    await fixture.close();
  }
}
it('delivers and rotates credentials through authenticated Pod exec',
  deliversThroughAuthenticatedExec);

const malformedBindings = [
  { label: 'a null list', reply: 'null' },
  { label: 'an object in place of items', reply: '{"items":{}}' },
  { label: 'a missing list', reply: '{}' },
];

/** Refuse an incomplete list before probing admission or delivering a credential. */
async function rejectsInvalidBindings(example: typeof malformedBindings[number])
{
  const script = `printf '%s' '${example.reply}'`;
  const fixture = await fakeKubectl(script);
  try
  {
    const client = new SandboxClient(testConfig, 'test');
    const state = client.state(computerName);
    await expect(state).rejects.toThrow('Invalid Kubernetes bindings response');
    const commands = await fixture.commands();
    expect(commands).toHaveLength(1);
  }
  finally
  {
    await fixture.close();
  }
}

it.each(malformedBindings)('refuses bindings with $label', rejectsInvalidBindings);

/** A wrong claim name must never fall back to the requested computer. */
async function rejectsNonTextClaimName()
{
  const labels = { 'sandbox.users.io/assistant': 'assistant' };
  const reply = JSON.stringify({ metadata: { labels }, status: { sandbox: { name: 3 } } });
  const script = `printf '%s' '${reply}'`;
  const fixture = await fakeKubectl(script);
  try
  {
    const client = new SandboxClient(testConfig, 'test');
    const claimed = client.claim(computerName, 'assistant');
    await expect(claimed).rejects.toThrow('Computer claim has a different Sandbox name');
    const commands = await fixture.commands();
    expect(commands).toHaveLength(2);
  }
  finally
  {
    await fixture.close();
  }
}

it('refuses a non-text Sandbox name before binding a claim', rejectsNonTextClaimName);
