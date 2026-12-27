# Company tool accounts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool credentials](../README.md) › Company tool accounts

**Preparing a shared company account for approved tool use**

An administrator supplies a company account for an installed tool → **Saved account, opt-in and provider evidence is checked** → The caller uses the checked facts in its own access decision

A shared account can affect work across the company. Checking its owner, installation and
current settings prevents a personal or outdated account from being selected in its place.

## Where it fits

The Server routine preflight and the Models company release code use this package to check a
company account. They receive verified account facts and saved positions for their own release
decisions.

### Business logic

```mermaid
flowchart TD
  decision{"Do the provider settings still match?"} -->|Yes| accepted["Return the checked account facts"]
  decision -->|No| other["Refuse the stale selection"]
```

- Saving a company key requires current administrator access and a matching installation
- A company opt-in counts only for the installation it was recorded against

[Company account evidence](src/README.md) · [Technical guide](README.robot.md)
