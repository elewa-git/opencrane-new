/** @file Limit the personal verification agent to one identity request without credentials. */

/** Carry only the tool selected in the authorised review, without caller-supplied arguments. */
export interface IdentityRequest
{
  /** Use the exact name in the reviewed catalogue. */
  readonly name: string;

  /** Keep the identity lookup independent of member input. */
  readonly arguments: Record<string, never>;
}

/** Bind the authorised connection inside Gateway and return its verified account identifier. */
export type IdentityGateway = (request: IdentityRequest) => Promise<string>;
