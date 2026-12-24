/** @file Describe discovery requests, rejected tools and the evidence accepted for review. */
import type { z } from 'zod';

import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

/** These MCP methods can read a catalogue. Neither can run a tool. */
export const InventoryMethod = {
  /** Ask which protocol versions and tools the server supports. */
  Discover: 'server/discover',
  /** Fetch the first page or continue from an earlier reply. */
  List: 'tools/list',
} as const;

/** Keep the method names that the remote server expects on the wire. */
export type InventoryMethod = typeof InventoryMethod[keyof typeof InventoryMethod];

/** Return one discovery result or page as JSON with its original numbers. */
export type InventoryCall = (
  method: InventoryMethod,
  cursor?: string,
) => Promise<string>;

/** These errors stop discovery. The caller cannot publish a partial catalogue. */
export const InventoryFailure = {
  /** The server cannot supply the requested protocol or list. */
  Protocol: 'protocol_refused',
  /** Do not send an oversized list request to an external server. */
  RequestSize: 'request_limit',
  /** The server supplied more data than the catalogue can store. */
  Size: 'inventory_limit',
  /** Two accepted tools have the same name. */
  Duplicate: 'duplicate_tools',
  /** The next page would repeat a cursor or exceed the page limit. */
  Pagination: 'pagination_limit',
} as const;

/**
 * Store these reasons with the rejected tool's revision.
 * Rejecting one definition leaves the others available for review.
 */
export const ToolRefusal = {
  /** The tool needs a safe name before a caller can select it. */
  Name: 'invalid_tool_name',
  /** The display title is malformed. */
  Title: 'invalid_tool_title',
  /** The description cannot be shown as supplied. */
  Description: 'invalid_tool_description',
  /** The tool's behaviour hints are malformed. */
  Annotations: 'invalid_tool_annotations',
  /** The supplied icons do not meet the display rules. */
  Icons: 'invalid_tool_icons',
  /** The extra fields do not follow the MCP naming rules. */
  Metadata: 'invalid_tool_metadata',
  /** The input schema cannot describe a valid request. */
  Input: 'invalid_input_schema',
  /** The output schema cannot describe a valid reply. */
  Output: 'invalid_output_schema',
  /** No individual field explains the refusal. */
  Declaration: 'invalid_tool_declaration',
  /** The declared cost must be exactly zero cents. */
  Cost: 'invalid_tool_cost',
  /** The tool did not supply all the required review details. */
  Review: 'invalid_tool_review',
  /** The requested HTTP header has an invalid name. */
  HeaderName: 'invalid_header_name',
  /** The header must come from a reachable input property. */
  HeaderPath: 'unreachable_header',
  /** Only supported scalar inputs can supply a header value. */
  HeaderValue: 'invalid_header_type',
  /** Two properties would supply the same HTTP header. */
  DuplicateHeader: 'duplicate_header_name',
} as const;

/** These JSON Schema types describe the input object and values allowed in headers. */
export const InputKind = {
  /** A call supplies one object containing named arguments. */
  Object: 'object',
  /** Text can supply a header directly. */
  String: 'string',
  /** Whole numbers have a single text representation. */
  Integer: 'integer',
  /** A true or false flag can supply a header. */
  Boolean: 'boolean',
} as const;

/** Retain only the refusal codes understood by the catalogue reader. */
export type ToolRefusal = typeof ToolRefusal[keyof typeof ToolRefusal];

/** Keep the submitted revision and reason even when the name itself is invalid. */
export type RejectedTool = {
  /** Include a name only when it passed the MCP name check. */
  name?: string;
  /** Identify the original definition, including any rejected fields. */
  revision: string;
  /** Explain the refusal without exposing the submitted value. */
  reason: ToolRefusal;
};

/** Use the saved review fields after validation, including the decision about extra approval. */
type Catalogue = z.output<typeof mcpServerDiscoveredDataSchema>;
type CatalogueTool = NonNullable<Catalogue['tools']>[number];

/** A declaration describes the tool. It does not mean that an admin approved it. */
export type ToolDeclarations = {
  /** Omission differs from an explicit promise to charge zero cents. */
  costCents?: number;
  /** Keep the required approval details exactly as the service supplied them. */
  review?: NonNullable<CatalogueTool['review']>;
};

/** Include every field the administrator needs to review a newly discovered tool. */
export type AcceptedTool = ToolDeclarations & {
  /** Identify the tool in this server's list. */
  name: string;
  /** Bind the review to the exact submitted definition. */
  revision: string;
  /** A new discovery still needs a separate administrator review. */
  reviewed: boolean;
  /** Record whether the server claims the tool only reads data. */
  readOnly: boolean;
  /** Record whether the server warns about destructive actions. */
  destructive: boolean;
  /** Retain number tokens and the original fields in sorted order. */
  definition: string;
};
