/** @file Check model names for provider settings, assistant grants and chat requests. */
import { z } from 'zod';

const modelName = z.string();
const modelIdPattern = /^[\w.-]{1,200}$/u;

/** Allow dots in the model names selected on a provider connection. */
export const providerModelIdSchema = modelName.regex(modelIdPattern);
