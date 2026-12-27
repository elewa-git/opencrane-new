/** @file Bind remote catalogue work to its private network and the installed Approver. */
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import type { CheckCataloguePage } from '@opencrane/tools-catalogue-approval/reference.types';

/** Require the same permission check regardless of how Gateway reaches the registered host. */
export interface CatalogueAccess
{
  /** Ask the installation’s Approver about the current page before opening a connection. */
  readonly approve: CheckCataloguePage;
  /** Use only the network settings supplied by the installation. */
  readonly network: RemoteNetwork;
}
