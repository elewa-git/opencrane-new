/** @file Check read-only desktop views and distinguish a refusal from the end of a session. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

const unavailable = 'unavailable';
const integer = z.int();

/** Explain why a previously admitted desktop session ended. */
export const ViewStop = {
  /** The viewer disconnected. */
  Disconnected: 'disconnected',
  /** The member no longer has access to the conversation or Computer. */
  AccessChanged: 'access_changed',
  /** The session or its permission to deliver pictures expired. */
  Expired: 'expired',
  /** The viewer sent an unsupported protocol message. */
  Protocol: 'protocol',
  /** The viewer could not receive pictures within the delivery limits. */
  SlowViewer: 'slow_viewer',
  /** The connection to the Computer closed. */
  Upstream: 'upstream',
  /** The serving process is shutting down. */
  Shutdown: 'shutdown',
  /** The service could no longer confirm permission to show the desktop. */
  Unavailable: unavailable,
} as const;

/** Explain why the proxy refused a request before opening a desktop session. */
export const ViewRefusal = {
  /** The initial request failed the access check. */
  Admission: 'admission',
  /** The WebSocket upgrade could not redeem the ticket. */
  Upgrade: 'upgrade',
  /** The proxy had no room for another viewer. */
  Capacity: 'capacity',
  /** The service could not confirm the access required to admit the viewer. */
  Unavailable: unavailable,
} as const;

/** Bind a read-only desktop view to one member, Computer generation and expiry. */
export const computerViewDataSchema = z.strictObject({
  sessionId: id,
  conversationId: id,
  computerId: id,
  assistantId: id,
  memberId: id,
  generation: integer.positive(),
  expiresAt: z.iso.datetime({ offset: true }),
});

/** Check the reason a read-only session ended as well as its original lease. */
export const computerViewStoppedDataSchema = computerViewDataSchema.extend({
  reason: z.enum(Object.values(ViewStop)),
});

/** Record why the proxy refused a desktop view before providing access. */
export const computerViewRefusedDataSchema = z.strictObject({
  attemptId: id,
  reason: z.enum(Object.values(ViewRefusal)),
  conversationId: id.optional(),
});
