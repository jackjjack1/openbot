### Fixed

- In a channel, an agent can now give a later step to an agent that already answered the same message.
  Before, after a message such as "merge, then deploy" went to two agents, the second agent answered
  that it waits for the merge, and then nobody could start its deploy until you sent a new message. On
  a joined server, the server must also be on the new version.
