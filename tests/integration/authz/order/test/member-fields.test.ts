import { event } from '@opencrane/nats-broker-fixture';
import { afterEach, expect, it, vi } from 'vitest';
import { objectId, TupleClient } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';

const silo = 'test';
const binding = {
  silo, apiUrl: 'http://127.0.0.1:1',
  storeId: '01JH38WX6Z0M4EPCX4CPPNB3V8', authorizationModelId: '01JH38WX6Z0M4EPCX4CPPNB3V9',
};
const subject = grantStream('model', 'model-one');
const fields = {
  resourceType: 'model', resourceId: 'model-one',
  granteeKind: 'member', granteeId: 'alice', grantedBy: 'admin',
};
const saved = event('saved-grant', subject, 'grant.given');
const grant = { ...saved, data: fields };

/** Use only the event and permission client in these checks. */
function query(): Promise<never>
{
  return Promise.reject(new Error('Unexpected permission database query'));
}

const database = { query };

/** Keep this test's permission receipts separate from other suites. */
function restoreClient()
{
  vi.restoreAllMocks();
}

afterEach(restoreClient);

/** Distinguish invalid events from valid grants on the wrong stream. */
async function rejectsInvalidGrant()
{
  const read = vi.spyOn(TupleClient.prototype, 'read').mockResolvedValue([]);
  const write = vi.spyOn(TupleClient.prototype, 'write').mockResolvedValue(undefined);
  const { handler } = memberAuthorisation(binding);
  const invalid = { ...grant, data: { ...fields, granteeId: 17 } };
  await expect(handler.handle(invalid, database)).rejects.toThrow('Invalid authorisation event or silo');
  expect(read).not.toHaveBeenCalled();
  const wrongStream = { ...grant, subject: 'grant-other' };
  await expect(handler.handle(wrongStream, database)).rejects.toThrow('Grant subject mismatch');
  expect(read).toHaveBeenCalledOnce();
  expect(write).not.toHaveBeenCalled();
}

/** Use exactly the recorded silo, model and person when applying this grant. */
async function appliesGrantOnce()
{
  const read = vi.spyOn(TupleClient.prototype, 'read').mockResolvedValue([]);
  const write = vi.spyOn(TupleClient.prototype, 'write').mockResolvedValue(undefined);
  const { handler } = memberAuthorisation(binding);
  const receipt = {
    relation: 'applied', user: objectId('silo', silo),
    object: objectId('projection_event', silo, grant.id),
  };
  const allowed = {
    relation: 'use', user: objectId('person', silo, 'alice'),
    object: objectId('resource', silo, 'model', 'model-one'),
  };
  await handler.handle(grant, database);
  expect(read).toHaveBeenNthCalledWith(1, receipt);
  expect(write).toHaveBeenCalledWith([receipt, allowed], []);
  read.mockResolvedValueOnce([receipt]);
  await handler.handle(grant, database);
  expect(write).toHaveBeenCalledOnce();
}

it('rejects a malformed grantee or the wrong stream without writing a receipt', rejectsInvalidGrant);
it('applies one permission and treats the saved receipt as final', appliesGrantOnce);
