The computer view hides recognised secrets in terminal output before people see it.
Saved screenshots show the same masked output and a plain note. Session
secret values, provider keys, bearer tokens, JWTs and private-key blocks are hidden;
binary data and very long lines are replaced. Ordinary output stays readable.
The application package includes the terminal example used by the model stand-in.
Secrets split by control characters stay hidden, including private-key blocks.
New command environment values are checked before output arrives. Empty and short
values cannot damage the hidden notice, and overlapping secrets are hidden together.
Very large output chunks stay within the computer memory limit.
The assistant still reads the original command results, including long document text.
Completed commands keep their checked output even when updates arrive out of order.
Supervisor secrets stay out of the bridge environment. PGP private keys and private-key
markers split by terminal controls are hidden too.
