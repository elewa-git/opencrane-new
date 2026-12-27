/** @file Prevent a Computer probe from inspecting the wrong Docker node or Kubernetes cluster. */
import { expect, test } from 'vitest';

import { qualificationNode } from './target.ts';

const isolated = 'k3d-ocn-computer-a12b34cd';

function acceptsLocalCluster()
{
  expect(qualificationNode('k3d-ocn')).toBe('k3d-ocn-server-0');
}

function acceptsExplicitTestCluster()
{
  expect(qualificationNode(isolated, isolated)).toBe('k3d-ocn-computer-a12b34cd-server-0');
}

function rejectsImplicitOrMismatchedContext()
{
  function implicitTarget()
  {
    qualificationNode(isolated);
  }

  function otherTarget()
  {
    qualificationNode('k3d-ocn', isolated);
  }

  expect(implicitTarget).toThrow();
  expect(otherTarget).toThrow();
}

function rejectsUnrelatedCluster()
{
  function selectProduction()
  {
    qualificationNode('production', 'production');
  }

  expect(selectProduction).toThrow();
}

test('defaults to the local devbox', acceptsLocalCluster);
test('selects the explicitly named temporary Computer node', acceptsExplicitTestCluster);
test('refuses a different or unrequested temporary cluster', rejectsImplicitOrMismatchedContext);
test('rejects an unrelated cluster even when the context matches', rejectsUnrelatedCluster);
