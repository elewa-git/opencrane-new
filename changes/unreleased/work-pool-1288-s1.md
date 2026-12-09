Background jobs keep fetching and finishing work through their own small database
pool while reactions wait for outside services. Startup stops if queue settings
cannot be loaded. Each handler runs one job at a time, and ordinary database pools
allow two connections so all installed services fit the shared database limit.
Worker and access-service updates stop their old processes before replacements start.
Local and packaged installs use the same settings and keep the existing one-second
connection timeout.
