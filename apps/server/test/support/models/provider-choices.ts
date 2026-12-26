/** @file Check the choices, stream positions and receipts used in provider settings tests. */

import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';

import { messageJsonSchema } from '@opencrane/protocol-json';
import { providerChatBindingsSchema } from '@opencrane/protocol-models-chat-default';
import { providerBindingPositionsSchema } from '@opencrane/protocol-models-chat-default/setup';
import { modelBindingSchema } from '@opencrane/protocol-models-providers/model-usage';
import { providerChangeReceiptSchema } from '@opencrane/protocol-models-providers/registry';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

const position = providerBindingPositionsSchema.shape.rows.element.shape.position;
const selection = modelBindingSchema.extend({ position });
const status = z.string();
const routines = z.object({ status, position: z.int() });
const bindings = providerChatBindingsSchema.extend({
  rows: z.array(selection),
  ordinaryCallsAvailable: z.boolean(),
  routines,
});
const saved = providerChangeReceiptSchema.extend(appendReceiptSchema.shape);
const receipt = saved.catchall(messageJsonSchema);

/** Read the selected models with the positions that guard an administrator's next change. */
export function readBindings(response: LightMyRequestResponse)
{
  return bindings.parse(response.json());
}

/** Keep all fields so a repeated command must return exactly the original receipt. */
export function readProviderReceipt(response: LightMyRequestResponse)
{
  return receipt.parse(response.json());
}
