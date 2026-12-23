### Fixed

- End a Kiro CLI turn when a step stays open with no progress for 30 minutes. Before, a command that
  never returned, such as one that starts a local web server on Windows, kept the chat on "working"
  until you stopped it, and the agent's next messages waited. Now the chat names the step that showed
  no progress, and the next message starts. A step that sends output, a Kiro subagent at work, and a
  card that waits for your answer still keep the turn open. On a joined server, the server must also
  be on this version.
