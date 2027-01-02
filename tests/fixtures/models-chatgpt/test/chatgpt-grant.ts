import { EncryptJWT, jwtDecrypt } from 'jose';

/** Check the private consent id in a test file without returning either token. */
export async function inspectTestConsent(encrypted: string, encryptionKey: string) {
  const key = Buffer.from(encryptionKey, 'base64');
  const { payload, protectedHeader } = await jwtDecrypt(encrypted, key);
  const grant = payload['credential'];
  if (!grant || typeof grant !== 'object' || !('consentId' in grant) ||
      typeof grant.consentId !== 'string' || !grant.consentId) {
    throw new Error('Missing consent id in the encrypted test grant');
  }
  const { consentId, ...previous } = grant;

  /** Recreate the earlier encrypted format with the same owner and provider fields. */
  function previousFormat() {
    const claims = { ...payload, credential: previous };
    const token = new EncryptJWT(claims);
    token.setProtectedHeader(protectedHeader);
    return token.encrypt(key);
  }
  return { consentId, previousFormat };
}
