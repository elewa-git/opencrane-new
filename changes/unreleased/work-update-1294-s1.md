Packaged in-place updates now give server, model, worker and backup containers the
same generated runtime defaults as fresh installs, including the internal Memory
address. Updates refuse before publishing images or changing the installation if
the saved release's scanner approval has less than an hour left for rollback. The
message explains why scanner-only refresh cannot renew that approval and asks an
operator to plan recovery from a verified backup into a fresh installation.
