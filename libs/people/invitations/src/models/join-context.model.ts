/** @file Describe the checked sign-in used to accept an invitation. */

/** Carry the identity checked by the server. Never fill these fields from the request body. */
export interface JoinContext {
  /** Identify the silo being joined. */
  silo: string;
  /** Name the sign-in service that checked the person. */
  issuer: string;
  /** Give that service's own id for the person. */
  sub: string;
  /** Give the time of the last actual sign-in, in Unix seconds. */
  authTime: number;
  /** Give the address from the sign-in service, if it supplied one. */
  email?: string | undefined;
  /** Show whether the sign-in service has verified that address. */
  emailVerified?: boolean | undefined;
}
