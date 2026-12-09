Background jobs keep fetching and finishing work through their own small database
pool while reactions wait for outside services. Reaction connections allow for all
enabled workers, with two workers per queue by default. Startup loads queue settings
before the pollers start. Local and packaged installs use the same settings and
keep the existing one-second connection timeout.
