# Public tool listings

## Request and page limits

[Server](../../../apps/server/src/integrations/registry-search.ts) checks the search
term and contacts the official registry with a five-second limit. It imports
`pageSize`, `readPage` and `matchingRows` from `@opencrane/tools-registry`.
The [page reader](src/registry-search.ts) accepts an HTTP 200 JSON reply
of at most 1 MiB with up to 100 entries. A malformed or oversized page
returns a search failure. A valid page can return an empty list.
`messageJsonSchema` from [Protocol](../../protocol/json/README.md)
checks each entry before the reader checks the listing and its addresses.
The [installation contract](../../protocol/tools/installation/README.robot.md)
owns the field lengths and the result limit for both the reader and Web.

## Listing checks

Only active, latest listings with a usable Streamable HTTP address are
shown. Ignore a listing with more than 100 remote entries. Ignore an
invalid address without discarding other addresses in the listing.
Keep the first 20 distinct HTTPS addresses in the order supplied.
Search never contacts those addresses. Registration checks DNS separately.

Run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/tools/catalogue/registry-search.test.ts`
to exercise the limits and access checks with local responses.
