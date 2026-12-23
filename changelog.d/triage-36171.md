### Fixed

- An agent on a lower backup model now goes back up to a higher one in its backup order when that model
  works again. Before, a short provider error or a usage limit on the first backup kept the agent on the
  lower backup until the limit of its own model ended, which could take days. For agents on a server, the
  server must also be on this version.
