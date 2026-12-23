### Fixed

- When an agent program that several agents share, such as OpenCode, stopped in the middle of an answer
  in an agent's own chat, the rest of the answer was often lost. Now the agent continues its answer one
  time by itself. If the agent had only done tool steps, the chat still asks you to send the message
  again. On a joined server, the server must also be on this version.
