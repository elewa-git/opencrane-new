/** @file Keep browser settings and personal data out of private website permission messages. */
import { assert, it } from 'vitest';

import {
  checkedWebsiteReply, checkedWebsiteRequest, websitePermissionReply, websitePermissionRequest,
} from '../src/approval.ts';

const operationName = 'egress.domains_set';
const request = {
  nonce: '3417c480-9987-4fb3-ab04-8587282a4452',
  silo: 'example',
  memberId: 'alice',
  operation: operationName,
  changeDigest: '1'.repeat(64),
};
const member: [string, number] = ['member-alice', 2];
const owner: [string, number] = ['ownership-example', 1];
const response = { request, allowed: true as const, positions: [member, owner] };

function limitedFields()
{
  assert.deepEqual(checkedWebsiteRequest(request), request);
  const extra = { ...request, domains: ['example.com'] };
  assert.isFalse(websitePermissionRequest.safeParse(extra).success);
  const otherGrant = 'grant.given';
  const other = { ...request, operation: otherGrant };
  assert.isFalse(websitePermissionRequest.safeParse(other).success);
  const incomplete = { ...response, positions: [owner] };
  assert.isFalse(websitePermissionReply.safeParse(incomplete).success);
  const unexpected = { ...response, allowed: false };
  assert.isFalse(websitePermissionReply.safeParse(unexpected).success);
  const refusal = { request, allowed: false } as const;
  assert.deepEqual(checkedWebsiteReply(request, refusal), refusal);
}

it('requires the website operation and two positions only on approval', limitedFields);

function boundAnswer()
{
  assert.deepEqual(checkedWebsiteReply(request, response), response);
  const other = [
    { ...request, memberId: 'bob' },
    { ...request, silo: 'another' },
    { ...request, changeDigest: '2'.repeat(64) },
    { ...request, nonce: '2fc03b3d-c2f3-4c81-a6a8-e866946ef5aa' },
  ];
  for (const substitute of other)
  {
    function substitutedAnswer()
    {
      return checkedWebsiteReply(substitute, response);
    }
    assert.throws(substitutedAnswer);
  }
}

it('binds approval to the original silo, member, change and attempt', boundAnswer);
