/** @file Check the fields shared by account activations, consent attempts and profile choices. */
import { z } from 'zod';

/** Distinguish an account controlled by a member from one shared by the company. */
export const ConnectionOwner = {
  /** The member supplies their own credential. */
  Personal: 'personal',
  /** A company custodian supplies the credential for the organisation. */
  Company: 'company',
} as const;

const text = z.string();
const integer = z.int();
const maximumScopeCount = 64;
const scope = text.regex(/^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/u);
const scopes = z.array(scope);

/** Check the lower-case digest used for endpoint, account and consent records. */
export const digestSchema = text.regex(/^[0-9a-f]{64}$/u);

/** Reject invalid scope tokens and bound the number saved for a provider account. */
export const scopesSchema = scopes.max(maximumScopeCount);

/** Allow zero only when a command expects the first entry in the stream. */
export const expectedSequenceSchema = integer.nonnegative();

/** Require an existing generation, revision or stream position. */
export const revisionSchema = integer.positive();

/** Require an expiry or append deadline after the Unix epoch. */
export const timestampSchema = integer.positive();
