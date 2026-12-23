### Fixed

- An agent chat no longer shows "database is locked" when a routine is due while the OpenBot database is
  busy for a short time. The routine starts some seconds later. If the database stays busy for about a
  minute, one message says so in plain words. For agents on a server, the server must also be on this
  version.
- A routine run is no longer lost when the database becomes busy just before the run goes to the agent or
  the channel.
- A message that cannot be sent because the OpenBot database is busy now says this in plain words.
