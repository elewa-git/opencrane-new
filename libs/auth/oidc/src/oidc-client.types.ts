/** @file Describe the verification details kept between redirecting and returning to Server. */

/** Match the provider's reply to the sign-in that began in this browser. */
export interface LoginVerification
{
  /** Reject a callback that belongs to a different request. */
  state: string;
  /** Check that the provider issued the identity token for this sign-in. */
  nonce: string;
  /** Prove possession of the original challenge when exchanging the code. */
  codeVerifier: string;
}

/** Keep the verification details on the server when redirecting the browser. */
export interface LoginRedirect extends LoginVerification
{
  /** Direct the browser to this absolute provider URL. */
  url: string;
}
