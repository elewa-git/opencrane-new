# Signed page positions

A member can pick up where they left off when the view still matches.

## What it is responsible for

Keep each page tied to one description of a list. The caller checks access
and decides which two positions identify the last visible row.

## Main files

[The token reader](list-cursor.ts) checks a supplied position and signs the next one.

## How it connects

The [list readers](../README.robot.md#issuers) run on Server and supply the secret
and list identity. Each reader handles a changed view before returning rows.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).
