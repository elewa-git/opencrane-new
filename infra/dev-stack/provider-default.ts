import { setTimeout as delay } from 'node:timers/promises';

import { ProviderBindingKind } from '@opencrane/protocol-models-chat-default/setup';
import { type ProviderBindingPositions } from '@opencrane/protocol-models-chat-default/setup.types';

/** Only the silo default can supply the previous position for a change to that default. */
function _isDefault(row: ProviderBindingPositions['rows'][number]): boolean
{
  return row.kind === ProviderBindingKind.silo_default;
}

/** Wait for the worker to save the first choice before attempting the owner's selection. */
export async function waitForSeededDefault<Bindings extends ProviderBindingPositions>(
  read: () => Promise<Bindings | undefined>,
)
{
  // Give the background worker the same time as a fresh secondary service start.
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline)
  {
    const bindings = await read();
    const previous = bindings?.rows.find(_isDefault);
    if (bindings && previous)
      return { bindings, previous };
    await delay(100);
  }
  throw new Error('Provider setup default: timeout');
}
