### Fixed

- A routine can start a new chat for its own agent again, for example each morning. Since 0.93.0,
  routines run in their own threads, and OpenBot refused the request with "You can start a new chat only
  from your own chat". Now the new chat starts after the routine ends and its report is in the chat.
  "Agent starts new chats" must be on for the agent. On a joined server, the server must also be on the
  new version.
