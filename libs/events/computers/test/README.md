# Recognising Computer state changes

The [lifecycle tests](lifecycle.test.ts) check which recorded events can
change the Computer used by an assistant. They pass independent examples
to the [lifecycle check](../src/lifecycle.ts). They need no database or
running Computer.

## How to run or test it

From the repository root, run the checks with Vitest.

```sh
nice -n 10 npx vitest run libs/events/computers/test
```
