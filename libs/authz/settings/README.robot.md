# OpenFGA binding

## Input

Call `permissions(env, setting)` from `@opencrane/authz-settings`. Supply a
reader that rejects missing, empty or padded values. The [parser](src/permissions.ts)
checks these keys before any service starts.

| Key | Accepted value |
| --- | --- |
| `OPENFGA_API_URL` | HTTP or HTTPS origin with no credentials, query, fragment or path beyond `/` |
| `OPENFGA_STORE_ID` | 26-character OpenFGA store identifier |
| `OPENFGA_MODEL_ID` | 26-character OpenFGA authorisation model identifier |
| `SILO_ID` | [Record identifier](../../events/fields/src/ids.ts) |

## Result

Return a [Binding](../main/src/client.ts) with `apiUrl`, `storeId`,
`authorizationModelId` and `silo`. The caller still has to check the model
is available. This package never creates or updates a store.
