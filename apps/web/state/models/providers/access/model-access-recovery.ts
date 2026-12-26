/** @file Keep enough information in this browser tab to check an unfinished model grant. */

import { recoverySchema, type Pending, type Recovery } from './model-access.types';

const storagePrefix = 'model-access:';

/** Recover a checked reference for this model and discard unreadable entries. */
export function readStoredCommand(modelId: string): Recovery | undefined
{
  try
  {
    const value = sessionStorage.getItem(storagePrefix + modelId);
    if (value === null)
      return undefined;
    const parsed = recoverySchema.safeParse(JSON.parse(value));
    if (parsed.success && parsed.data.modelId === modelId)
      return parsed.data;
  }
  catch
  {
    // Discard unreadable entries without exposing their contents.
  }
  removeStoredCommand(modelId);
  return undefined;
}
/** Save just the references needed to follow an uncertain change after reload. */
export function storeCommand(pending: Pending): void
{
  const reference: Recovery = { modelId: pending.modelId, commandId: pending.commandId,
    operation: pending.operation };
  try
  {
    sessionStorage.setItem(storagePrefix + pending.modelId, JSON.stringify(reference));
  }
  catch
  {
    // Keep the in-memory command when the browser blocks storage.
    return;
  }
}
/** Forget the saved change for this model without disturbing other checks. */
export function removeStoredCommand(modelId: string): void
{
  try
  {
    sessionStorage.removeItem(storagePrefix + modelId);
  }
  catch
  {
    // Allow status checks to finish when storage is unavailable.
    return;
  }
}
/** Remove all saved model changes on access loss and leave other session data alone. */
export function clearStoredCommands(): void
{
  try
  {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1)
    {
      const key = sessionStorage.key(index);
      if (key?.startsWith(storagePrefix))
        sessionStorage.removeItem(key);
    }
  }
  catch
  {
    // Clear visible details even when the browser blocks storage.
    return;
  }
}
