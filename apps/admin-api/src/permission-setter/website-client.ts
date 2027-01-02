/** @file Bind Admin API website writes to one authenticated Gateway for this installation. */
import { configuredWebsiteClient } from '@opencrane/computers-website-permissions/configuration';
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import type { WebsiteConnection } from '@opencrane/computers-website-permissions/transport.types';
import { websitePermissionRequest } from '@opencrane/protocol-computers-destinations/approval';

import { startCheckedAdminApi } from './listener.ts';
import type { AdminSettings } from './listener.types.ts';

/** Validate the Gateway identity before opening Admin API. A failed check cannot fall back. */
export async function startWebsiteAdminApi(settings: AdminSettings, gateway: WebsiteConnection)
{
  websitePermissionRequest.shape.silo.parse(settings.permissions.silo);
  const check = configuredWebsiteClient(gateway, WebsiteService.Gateway);
  return startCheckedAdminApi(settings, check);
}
