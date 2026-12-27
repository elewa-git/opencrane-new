/** @file Turn permission answers into an allowed operation, a refusal or a service failure. */
import type { AuthorityPermission } from './models/authority-permissions.model.ts';

/** Report a confirmed loss or lack of access, as opposed to a check that could not finish. */
export class AuthorityRefused extends Error {}
/** Report that only the model is out of reach, so the caller can explain that precisely. */
export class ModelAccessRefused extends AuthorityRefused {}

/** Distinguish a confirmed denial from an unavailable permission check. */
function permissionDenied(permission: AuthorityPermission) {
  return permission.status === 'ok' && !permission.allowed;
}

/** Require an explicit grant from the permission service. */
export function permissionAllowed(permission: AuthorityPermission)
{
  return permission.status === 'ok' && permission.allowed;
}

/** Identify checks that could not reach a decision. */
function permissionUnavailable(permission: AuthorityPermission) {
  return permission.status === 'unavailable';
}

/** Keep a confirmed denial decisive if another permission check failed. */
export function requirePermissions(permissions: AuthorityPermission[], resourceType?: string) {
  // Name a model refusal only when membership, assistant and conversation access were confirmed.
  const generalPermissions = permissions.slice(0, 3);
  const resourcePermissions = permissions.slice(3);
  if (resourceType === 'model' && generalPermissions.every(permissionAllowed)
    && resourcePermissions.some(permissionDenied)) {
    throw new ModelAccessRefused('Current authority refused');
  }
  // Preserve a confirmed denial even when another permission check is unavailable.
  if (permissions.some(permissionDenied)) {
    throw new AuthorityRefused('Current authority refused');
  }
  if (permissions.some(permissionUnavailable)) {
    throw new Error('Current authority unavailable');
  }
}
