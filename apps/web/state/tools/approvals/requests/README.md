# Reading and sending approval decisions

An approval applies to one action in a conversation. The requester can also
save a personal rule when the card offers that option.

## What it is responsible for

Cancel old reads when the person leaves. Check the server receipt before
counting a decision as saved. Keep a personal rule tied to the version the
person reviewed.

## Main files

[Approval requests](approval-requests.ts) read the current cards and send
a decision once. [Read cancellation](approval-read-signal.ts) limits the wait
and stops periodic updates. [Tool choices](approval-tool-choice.ts) check
whether this card allows a lasting choice before sending it.

## How it connects

The [card store](../approval-cards.store.ts) supplies the conversation and
session token. [Server](../../../../../server/src/chat/README.md) checks
permission. The store decides how to recover if the reply is lost.

## How to run or test it

Run the [approval checks](../README.md#how-to-run-or-test-it).
A lost reply must leave the request locked until a status check resolves it.
