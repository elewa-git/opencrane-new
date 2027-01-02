/** @file Check whether a remote tool server declared its revision requirement. */
import { revisionContract } from '@opencrane/events-tools-revisions';

const unavailable = 'Remote MCP revision unavailable';

/** Refuse missing or ambiguous declarations without exposing the remote reply. */
export function requireRemoteRevision(saved: string | undefined): void
{
  try
  {
    if (revisionContract(saved) !== undefined)
    {
      return;
    }
  }
  catch (cause)
  {
    throw new Error(unavailable, { cause });
  }
  throw new Error(unavailable);
}
