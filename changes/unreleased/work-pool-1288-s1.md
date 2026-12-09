Background jobs can keep fetching and finishing work while other reactions wait
for outside services. Each queue runs two workers by default to reduce empty polling.
The dispatcher sizes its database pool for all enabled reaction workers, with spare
connections for queue operations. Local and packaged
installs use the same calculation and keep the existing one-second connection timeout.
