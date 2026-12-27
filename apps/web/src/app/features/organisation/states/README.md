# Status examples

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [Organisation navigation](../README.md) › Status examples

**Checking the website's design**

Open the examples page → **Compare each status message** → Repeat the check on a phone

People need to tell whether an action was saved, is pending or remains uncertain. This page
puts examples of each side by side so designers can check the wording and next action.

## What it is responsible for

Show the wording and next action for each example without submitting a
request. Make the differences visible even when a person cannot see colour.

## Main files

The [examples](state-specimen.component.ts) supply dates and references.
The [template](state-specimen.component.html) places each message beside its
meaning and the [styles](state-specimen.component.css) arrange them on a phone.

## How it connects

The examples use the same status messages and loading indicators as the other screens.

The [page selector](../../../navigation/app-page.component.ts) opens this view.
[Status messages](../../../elements/status/README.md) and
[loading indicators](../../../elements/status/loaders/README.md)
are the same controls used on the other screens.

### Business logic

- The examples submit no requests and stay out of the organisation menu.
- Differences must be clear without relying on colour.

<details>
<summary>Technical details</summary>

The address `/org/states` shows examples of saved, pending and uncertain
actions for design checks. It stays out of the organisation menu.

</details>

## How to run or test it

Run the [status tests](../../../elements/status/README.md#how-to-run-or-test-it).
For the visual check, open `/org/states` on a wide screen and a phone.
Check that the indicators stay still with reduced motion enabled.
