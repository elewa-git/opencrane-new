/** @file Check model names for provider settings, assistant grants and chat requests. */
import { z } from 'zod';

/** Allow dots in the model names selected on a provider connection. */
export const providerModelIdSchema = z.string().regex(/^[\w.-]{1,200}$/u);
