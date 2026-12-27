# Hosted tool admission technical guide

## Contract

- Package path `libs/protocol/tools/hosted`
- Root import `@opencrane/protocol-tools-hosted`
- Source module [admission.ts](./src/admission.ts)
- Direct dependencies `@opencrane/events-tools-images` (`hostedImageCheckedSchema`) and `zod` (`z`)
- Export `hostedAdmissionSchema` constructed with `z.strictObject`

| Field | Rule | Source |
| --- | --- | --- |
| `...hostedImageCheckedSchema.shape` | Spread base fields from `hostedImageCheckedSchema` | `@opencrane/events-tools-images` |
| `queuedAt` | Required `z.iso.datetime()` string | `src/admission.ts` |
| `status` | Required enum `checking`, `rejected`, `unavailable`, `admitted`, `expired` | `src/admission.ts` |
| `checks` | Optional `hostedImageCheckedSchema.shape.checks` | `src/admission.ts` |

Strict object parsing rejects any key absent from the declared shape. Callers derive the TypeScript type via `z.infer<typeof hostedAdmissionSchema>` or `z.output<typeof hostedAdmissionSchema>`.

## Inputs and callers

- `apps/server/src/integrations/routes.ts` parses candidate admission objects with `hostedAdmissionSchema.parse(admission)` before sending a reply.
- `apps/ops/src/dispatcher/images/image-walk.ts` reads `hostedAdmissionSchema.shape.status.enum.checking` and infers `z.output<typeof hostedAdmissionSchema>`.
- `libs/tools/hosted/admission/src/hosted-admission.types.ts` imports the schema as a type and infers `z.infer<typeof hostedAdmissionSchema>`.
- `libs/tools/hosted/admission/src/hosted-admission.ts` reads `hostedAdmissionSchema.shape.status.enum`.
- `libs/tools/hosted/admission/src/hosted-image-reader.ts` reads `hostedAdmissionSchema.shape.status.enum.checking`.
- `libs/tools/hosted/capture/src/hosted-capture.ts` reads `hostedAdmissionSchema.shape.status.enum.admitted`.

## Limitations

- Validates individual admission record snapshots and enforces strict object keys.
- Cross-field rules between `status` and `checks`, as well as status transition ordering across time, sit outside this schema.
- `queuedAt` uses default `z.iso.datetime()` validation rules.
- This package contains no tests.

## Verification

Run the workspace typecheck from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/tools/hosted
```

Related guides live in [Human guide](./README.md) and [Source folder guide](./src/README.md).
