/** @file Verify ownership of a personal tool Pod before allowing Kubernetes to stop it. */
import assert from 'node:assert/strict';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { getEventDefinition } from '@opencrane/events/event-lookup';
import { mcpInstanceStartSchema } from '@opencrane/events-tools-instances';
import { McpKubernetes } from '@opencrane/isolation/workloads/mcp-kubernetes';
import type { McpInstanceState } from '@opencrane/projections/mcp-instances';

import { fakeKubectl } from '../../../../tests/fixtures/computer/fake-kubectl.ts';
import { kubectl } from '../../src/worker/mcp-kubectl.ts';

const definition = getEventDefinition('mcp.instance_start_requested');
const start = mcpInstanceStartSchema.parse(definition?.example);
const state: McpInstanceState = { start, sequence: 1, phase: 'stopping', podUid: 'saved-pod' };
const prefix = start.instanceId.slice(0, 32);
const name = `mcp-${prefix}-${start.runGeneration}`;
const controller = {
  apiVersion: 'apps/v1',
  kind: 'StatefulSet',
  controller: true,
  name,
  uid: 'original-workload',
};

const examples = [
  { label: 'a matching controller after an empty entry', owners: [null, controller], patch: true },
  {
    label: 'a malformed flag before the real controller',
    owners: [{ ...controller, controller: 'true', uid: 'new' }, controller],
    patch: true,
  },
  {
    label: 'a malformed UID on the first matching controller',
    owners: [{ ...controller, uid: 1 }, controller],
    patch: false,
  },
  {
    label: 'a missing UID on the first matching controller',
    owners: [{ ...controller, uid: undefined }, controller],
    patch: false,
  },
  { label: 'a controller outside an array', owners: controller, patch: false },
  { label: 'a replacement with the same name', owners: [{ ...controller, uid: 'new' }], patch: false },
  { label: 'a different controller flag', owners: [{ ...controller, controller: false }], patch: false },
];

/** Keep the saved run fixed so only Pod ownership can change the decision. */
function _workload()
{
  const labels = {
    'opencrane.ai/mcp-instance': prefix,
    'opencrane.ai/mcp-run': String(start.runGeneration),
  };
  const annotations = {
    'opencrane.ai/mcp-instance': start.instanceId,
    'opencrane.ai/mcp-spec': start.workloadSpecDigest,
  };
  const metadata = { name, uid: controller.uid, resourceVersion: '2', labels, annotations };
  return { apiVersion: 'apps/v1', kind: 'StatefulSet', metadata, spec: { replicas: 1 } };
}

/** Stop a recorded run only if the Pod belongs to the original StatefulSet. */
async function _checkController(test: typeof examples[number])
{
  const metadata = {
    name: `${name}-0`,
    uid: state.podUid,
    resourceVersion: '3',
    ownerReferences: test.owners,
  };
  const pod = { kind: 'Pod', metadata };
  const workload = _workload();
  const commands: string[][] = [];

  /** Return the original objects once, then report their absence after the patch. */
  function _run(args: string[])
  {
    commands.push(args);
    const items = commands.length === 1 ? [workload, pod] : [];
    const response = JSON.stringify({ items });
    return Promise.resolve(response);
  }

  const client = new McpKubernetes('test', _run);
  const stop = client.stop(state, 'stop');
  if (test.patch)
  {
    await stop;
    expect(commands).toHaveLength(3);
    expect(commands[1]).toContain('patch');
    expect(commands[2]).toContain('get');
  }
  else
  {
    await expect(stop).rejects.toThrow('MCP workload identity mismatch');
    expect(commands).toHaveLength(1);
  }
  expect(commands[0]).toContain('get');
}

it.each(examples)('checks the saved MCP Pod with $label', _checkController);

async function sendsInputWithoutArguments()
{
  const fixture = await fakeKubectl('echo "  accepted  "');
  try
  {
    const args = ['--namespace', 'example', 'replace', '-f', '-'];
    const payload = { id: 'private-input' };
    const result = await kubectl(args, JSON.stringify(payload));
    assert.equal(result, 'accepted');
    assert.deepEqual(await fixture.commands(), [args.join(' ')]);
    const schema = z.strictObject({ id: z.string() });
    assert.deepEqual(await fixture.input(schema), payload);
  }
  finally
  {
    await fixture.close();
  }
}

it('sends tool workload input on stdin and trims the reply', sendsInputWithoutArguments);

async function withholdsDiagnostics()
{
  const fixture = await fakeKubectl('echo "private details" >&2; exit 1');
  try
  {
    const request = kubectl(['--namespace', 'example', 'get', 'pods']);
    await assert.rejects(request, /^Error: MCP Kubernetes operation failed$/u);
  }
  finally
  {
    await fixture.close();
  }
}

it('withholds raw tool workload command failures from callers', withholdsDiagnostics);
