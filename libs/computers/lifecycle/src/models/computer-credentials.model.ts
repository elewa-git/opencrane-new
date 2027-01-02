/** @file Describe how a computer's short-lived pass is issued and delivered. */
import type { IssuedToken, tokenIssuer } from '@opencrane/auth-tokens';

/** Sign the short-lived passes that let a computer connect to OpenCrane. */
export type Tokens = Awaited<ReturnType<typeof tokenIssuer>>;

/** Deliver a pass to the named computer. A rejection makes the watcher try again later. */
export type CredentialSink = (computerId: string, token: IssuedToken) => Promise<void>;
