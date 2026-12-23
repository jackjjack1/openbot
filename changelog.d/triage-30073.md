### Fixed

- An OpenCode agent can now run a command for longer than 30 minutes, such as a long backup in a routine.
  Before, OpenBot ended the turn and said that the step showed no progress, also when the command
  printed its status. If a command hangs, click Stop. When the agent runs on a server, the server must
  also be on the new version.
