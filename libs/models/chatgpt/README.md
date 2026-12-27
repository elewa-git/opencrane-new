# Personal ChatGPT plans

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Personal ChatGPT plans

**Using a member's own ChatGPT plan in a private conversation**

A member chooses to connect a personal plan → **These libraries cover sign-in, plan offers and checked replies** → A private conversation can use the plan the member selected

Members can use a plan they already have without handing its tokens to the browser. Each choice
stays tied to one member and one message.

## Where it fits

Server uses the client side for account commands and chat, while Models uses the linking side
to act on them. Models also uses these libraries to handle signed account requests and stream
checked replies to the member's Computer. Results come back as connection status, a plan offer or a
completed reply. The personal plan still uses a simulated provider. The
[technical guide](README.robot.md) has complete examples.

## Packages

- [Personal plan account requests](account-routes/README.md)
- [Personal plan client](client/README.md)
- [Personal plan linking and replies](link/README.md)
- [Plan offers and usage](plan/README.md)
- [ChatGPT sign-in and renewal](sign-in/README.md)
- [Personal plan reply streaming](stand-in-replies/README.md)
