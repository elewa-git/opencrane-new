/** Limit the grant store to its private directory and registered audience. */
export interface CredentialClient {
  directory: string;
  clientId: string;
}
