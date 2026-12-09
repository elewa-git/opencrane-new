Members whose model access was removed now see “You no longer have access to
this model. Ask an admin.” in chat. The gateway's refusal stays strict: no retry,
replacement model or provider call is added. Unreadable gateway refusals keep a
structured diagnostic with the parse error type and no response text.

The model-access browser journey checks that an admin can allow a model and a
member can receive a reply with it. It then removes access and checks the member's
refusal. It uses the existing screens at desktop and phone widths with the free provider.
