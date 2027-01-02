import { setTimeout as delay } from 'node:timers/promises';
import {
  assertComputerLabels,
  assertHomeOwnership,
} from '@opencrane/isolation-workloads-kubernetes/ownership';
import { isFullySuspended } from '@opencrane/isolation-workloads-kubernetes/readiness';
import { ownedKubectl } from './packaged.ts';
import type { PackageOwner } from './packaged.types.ts';

type NamedVolume = { name: string };
type ComputerPod = {
  containers: Array<{ name: string; image: string; volumeMounts?: NamedVolume[] }>;
  volumes?: NamedVolume[];
};

type Computer = {
  metadata: { name: string; uid: string; resourceVersion: string };
  spec: { operatingMode?: string; podTemplate: { metadata: { labels: Record<string, string> };
    spec: ComputerPod } };
};
export type SavedComputer = { name: string; uid: string; image: string; mode: string };

async function readComputer(owner: PackageOwner, saved: SavedComputer) {
  const text = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'sandbox', saved.name,
    '-o', 'json']);
  const computer = JSON.parse(text) as Computer;
  if (computer.metadata.uid !== saved.uid) {
    throw new Error('The computer identity changed');
  }
  return computer;
}

export async function recordComputers(owner: PackageOwner): Promise<SavedComputer[]> {
  const text = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'sandboxes', '-o', 'json']);
  const list = JSON.parse(text) as { items: Computer[] };
  const result: SavedComputer[] = [];
  for (const computer of list.items) {
    const { name, uid } = computer.metadata;
    const labels = computer.spec.podTemplate.metadata.labels;
    assertComputerLabels(computer, name, labels['sandbox.users.io/assistant'] ?? '');
    const mode = computer.spec.operatingMode ?? 'Running';
    const container = computer.spec.podTemplate.spec.containers[0];
    if (!container || container.name !== 'computer' || !['Running', 'Suspended'].includes(mode)) {
      throw new Error('The computer has an unsupported container or operating mode');
    }
    const saved = { name, uid, image: container.image, mode };
    result.push(saved);
  }
  return result;
}

export async function refreshComputers(owner: PackageOwner, saved: SavedComputer[]) {
  const computers = await recordComputers(owner);
  const currentByName = new Map<string, SavedComputer>();
  for (const computer of computers) {
    currentByName.set(computer.name, computer);
  }
  // Keep the saved identities and images, but record idling during the image build.
  for (const computer of saved) {
    const current = currentByName.get(computer.name);
    if (!current || current.uid !== computer.uid) {
      throw new Error('The computer identity changed');
    }
    computer.mode = current.mode;
    currentByName.delete(computer.name);
  }
  // Include computers created while the old release was still serving members.
  for (const computer of currentByName.values()) {
    saved.push(computer);
  }
}

async function patchComputer(owner: PackageOwner, saved: SavedComputer, patch: object) {
  const computer = await readComputer(owner, saved);
  const metadata = { uid: saved.uid, resourceVersion: computer.metadata.resourceVersion };
  const replacement = { metadata, spec: patch };
  const contents = JSON.stringify(replacement);
  await ownedKubectl(owner, ['-n', owner.namespace, 'patch', 'sandbox', saved.name,
    '--type=merge', '-p', contents]);
}

async function suspendedComputer(owner: PackageOwner, saved: SavedComputer) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const computer = await readComputer(owner, saved);
    const pod = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'pod', saved.name,
      '--ignore-not-found', '-o', 'name']);
    if (isFullySuspended(computer) && !pod) {
      return computer;
    }
    await delay(500);
  }
  throw new Error('The computer did not stop before its image update');
}

function updatedVolumeEntries(current: NamedVolume[], template: NamedVolume[]) {
  const result: NamedVolume[] = [];
  for (const entry of current) {
    if (entry.name === 'home') {
      result.push(entry);
    }
  }
  // Keep each member's home; the template only supplies shared, disposable volumes.
  for (const entry of template) {
    if (entry.name !== 'home') {
      result.push(structuredClone(entry));
    }
  }
  return result;
}

function updateComputerVolumes(current: ComputerPod, template: ComputerPod) {
  current.volumes = updatedVolumeEntries(current.volumes ?? [], template.volumes ?? []);
  for (const container of current.containers) {
    function matchingContainer(candidate: ComputerPod['containers'][number]) {
      return candidate.name === container.name;
    }
    const replacement = template.containers.find(matchingContainer);
    if (!replacement) {
      throw new Error('The current template is missing a computer container');
    }
    container.volumeMounts = updatedVolumeEntries(
      container.volumeMounts ?? [], replacement.volumeMounts ?? []);
  }
}

async function readComputerPodTemplate(owner: PackageOwner): Promise<ComputerPod> {
  const text = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'sandboxtemplate',
    'computer', '-o', 'json']);
  const template = JSON.parse(text) as { spec: { podTemplate: { spec: ComputerPod } } };
  return template.spec.podTemplate.spec;
}

export async function replaceComputerTemplates(owner: PackageOwner, saved: SavedComputer[],
  image?: string) {
  // Stop the watcher so it cannot resume a computer halfway through its replacement.
  await ownedKubectl(owner, ['-n', owner.namespace, 'scale', 'deployment/worker-computers',
    '--replicas=0']);
  await ownedKubectl(owner, ['-n', owner.namespace, 'wait', '--for=delete', 'pod',
    '-l', 'app=worker-computers', '--timeout=60s'], 70_000);
  const template = await readComputerPodTemplate(owner);
  for (const computer of saved) {
    const paused = { operatingMode: 'Suspended' };
    await patchComputer(owner, computer, paused);
    const stopped = await suspendedComputer(owner, computer);
    const pvc = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'pvc',
      `home-${computer.name}`, '-o', 'json']);
    assertHomeOwnership(JSON.parse(pvc), stopped, computer.name);
    const podTemplate = structuredClone(stopped.spec.podTemplate);
    updateComputerVolumes(podTemplate.spec, template);
    podTemplate.spec.containers[0]!.image = image ?? computer.image;
    const replacement = { podTemplate };
    await patchComputer(owner, computer, replacement);
  }
  // Let the restarted worker choose Running or Suspended from the saved lifecycle events.
}

export async function checkComputerImages(owner: PackageOwner, saved: SavedComputer[],
  image?: string) {
  for (const computer of saved) {
    const current = await readComputer(owner, computer);
    if (current.spec.podTemplate.spec.containers[0]?.image !== (image ?? computer.image)) {
      throw new Error('The computer image differs from the recorded update');
    }
    if (computer.mode === 'Running' || current.spec.operatingMode === 'Running') {
      // Wait for the worker to resume the Sandbox before looking for its replacement Pod.
      await ownedKubectl(owner, ['-n', owner.namespace, 'wait', '--for=condition=Ready',
        `sandbox/${computer.name}`, '--timeout=120s'], 130_000);
      await ownedKubectl(owner, ['-n', owner.namespace, 'wait', '--for=condition=Ready',
        `pod/${computer.name}`, '--timeout=120s'], 130_000);
      const actual = await ownedKubectl(owner, ['-n', owner.namespace, 'get', 'pod', computer.name,
        '-o', 'jsonpath={.status.containerStatuses[0].imageID}']);
      const expected = (image ?? computer.image).split('@')[1];
      if (!expected || !actual.endsWith(expected)) {
        throw new Error('The running computer image differs');
      }
    }
  }
}
