# Routine registry checks

[Routine registry tests](README.md)

Pass saved examples through `@opencrane/events/parse` and compare the result with the schemas in
[@opencrane/events-routines-records](../../../libs/events/routines/records/README.robot.md).
The suite needs no running services. It covers the parser and the definitions together, so it
lives outside both packages. Its dependencies stay out of application images.

## Verification

```sh
nice -n 10 npx vitest run --maxWorkers=1 tests/events/routines/test
```
