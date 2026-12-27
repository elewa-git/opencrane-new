/** @file Describe one private request to check an administrator's current website permission. */
import type { z } from 'zod';

import type { websitePermissionReply, websitePermissionRequest } from './approval.ts';

/** Identify the authenticated administrator and this exact command by its digest. */
export type WebsitePermissionRequest = z.infer<typeof websitePermissionRequest>;

/** Bind the answer to the request and, on success, to two saved stream positions. */
export type WebsitePermissionReply = z.infer<typeof websitePermissionReply>;

/** Stop the current check when its caller's original authority deadline expires. */
export type CheckWebsitePermission = (
  request: WebsitePermissionRequest, signal: AbortSignal,
) => Promise<WebsitePermissionReply>;
