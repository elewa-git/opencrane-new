import { expect, it, vi } from 'vitest';
import { McpInstanceRefused } from '@opencrane/tools-catalogue/instances/refusal';
import { z } from 'zod';
import * as membership from '../../../src/members/guard.ts';
import { buildServer } from '../../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const explanation = '/api/org/integrations/calendar/access/explanation';
const instance = '/api/my/tools/calendar/profiles/main/instance';

/** Only an actual refusal can disclose a reason. A rejected object cannot supply one. */
async function hidesRejectedObjects()
{
  const service = buildServer(testAuthConfig());
  const lookup = vi.spyOn(membership, 'requireMember');
  const failure = { message: 'Wrong silo', statusCode: 403, reason: 'reference' };
  lookup.mockRejectedValue(failure);
  try
  {
    for (const url of [explanation, instance])
    {
      const response = await service.inject(url);
      expect(response.statusCode).toBe(503);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.json()).toEqual({ status: 'unavailable' });
    }
    expect(lookup).toHaveBeenCalledTimes(2);
  }
  finally
  {
    lookup.mockRestore();
    await service.close();
  }
}

it('hides a rejected object that resembles an access refusal', hidesRejectedObjects);

/** Preserve the different replies for a real wrong-silo error and a missing instance. */
async function reportsKnownFailures()
{
  const service = buildServer(testAuthConfig());
  const lookup = vi.spyOn(membership, 'requireMember');
  try
  {
    lookup.mockRejectedValueOnce(new Error('Wrong silo'));
    const forbidden = await service.inject(explanation);
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json()).toEqual({ status: 'refused' });

    const missing = new McpInstanceRefused('reference', 'Private instance details');
    lookup.mockRejectedValueOnce(missing);
    const absent = await service.inject(instance);
    expect(absent.statusCode).toBe(404);
    expect(absent.json()).toEqual({ status: 'unknown' });
  }
  finally
  {
    lookup.mockRestore();
    await service.close();
  }
}

it('keeps private visibility and missing instance errors distinct', reportsKnownFailures);

/** A constructed Zod error can have a different prototype from one thrown by parse. */
async function keepsValidationStatus()
{
  const service = buildServer(testAuthConfig());
  const lookup = vi.spyOn(membership, 'requireMember');
  const validation = new z.ZodError([]);
  lookup.mockRejectedValue(validation);
  try
  {
    for (const url of [explanation, instance])
    {
      const response = await service.inject(url);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ status: 'refused' });
    }
  }
  finally
  {
    lookup.mockRestore();
    await service.close();
  }
}

it('handles a constructed validation error as invalid input', keepsValidationStatus);
