import { sha256HexOfJson } from '@opencrane/events-digest';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { z } from 'zod';
import { deferredToolCall } from './stage-b-model.ts';

export type MemoryModelInput = { prompt: string; input: string; output: string };
const identity = z.object({ silo: z.string(), requester: z.string() });
const block = z.object({ identity });
const fact = z.object({ memoryId: z.string(), revision: z.number(), text: z.string() });
const recall = z.object({ scopeId: z.string(), recallProof: z.string(), facts: z.array(fact) });
const saved = z.object({ outcome: z.literal('saved') });

/** Route the scripted browser prompts through the offered tools and display their results. */
export function memoryToolReply(input: MemoryModelInput) {
  const invoice = input.prompt === 'Please use Recall to find INV-12.';
  const walking = input.prompt === 'Please use Recall to find my saved walking destination.';
  const reading = invoice || walking;
  const prefix = 'Please use Remember to save this personal fact: ';
  const writing = input.prompt.startsWith(prefix);
  if (!reading && !writing) {
    return undefined;
  }
  const marker = 'Initial personal memory follows as JSON data:\n';
  const start = input.input.lastIndexOf(marker);
  const end = input.input.indexOf('\n\nNew message:\n', start);
  const encoded = input.input.slice(start + marker.length, end);
  const decoded: unknown = JSON.parse(encoded);
  const initial = block.parse(decoded);
  const owner = initial.identity;
  const scopeId = memoryScopeId(owner.silo, 'person', owner.requester);
  const recalled = findResult(input.output, recall);
  if (writing && findResult(input.output, saved)) {
    return { text: 'Saved your personal fact.' };
  }
  if (!recalled) {
    if (input.output.trim()) {
      return { text: 'Recall did not return personal facts.' };
    }
    const args = invoice ? { scopeId, query: 'INV-12', limit: 1 } : { scopeId };
    return { call: deferredToolCall('recall', 'call_memory_recall', args) };
  }
  if (reading) {
    const texts = recalled.facts.map(factText);
    return { text: texts.join('\n') || 'Recall found no personal facts.' };
  }
  if (input.output.includes('__remember')) {
    return { text: 'Remember did not confirm a saved fact.' };
  }
  const recalledScope = recalled.scopeId;
  function reference(loaded: z.infer<typeof fact>) {
    return { scopeId: recalledScope, memoryId: loaded.memoryId, revision: loaded.revision };
  }
  const dependsOn = recalled.facts.map(reference);
  const digest = sha256HexOfJson(input.input);
  const shortDigest = digest.slice(0, 16);
  const commandId = `journey-${shortDigest}`;
  const args = { scopeId, commandId, text: input.prompt.slice(prefix.length),
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn,
    recallProof: recalled.recallProof };
  return { call: deferredToolCall('remember', 'call_memory_remember', args) };
}

function factText(loaded: z.infer<typeof fact>) {
  return loaded.text;
}

function findResult<Shape>(value: unknown, schema: z.ZodType<Shape>): Shape | undefined {
  const parsed = schema.safeParse(value);
  if (parsed.success) {
    return parsed.data;
  }
  if (typeof value === 'string') {
    // Tool output can wrap one JSON value in a text block with a diagnostic prefix.
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] !== '{' && value[index] !== '[') {
        continue;
      }
      try {
        const decoded: unknown = JSON.parse(value.slice(index));
        const found = findResult(decoded, schema);
        if (found) {
          return found;
        }
      } catch {
        // Continue past text that is not a complete JSON value.
      }
    }
    return undefined;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  for (const child of Object.values(value)) {
    const found = findResult(child, schema);
    if (found) {
      return found;
    }
  }
  return undefined;
}
