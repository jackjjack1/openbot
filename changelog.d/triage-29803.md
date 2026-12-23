### Fixed

- An agent can now post a progress update or a notice into a channel from its own chat or a routine.
  The update shows as a message from the agent and starts no work. Before, OpenBot made it a new
  request, which could go back to the same agent and leave a stopped task in the channel. On a joined
  server, the server must also be on this version.
