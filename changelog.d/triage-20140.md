### Fixed

- Keep other agents on their own model when one agent has a short provider error or gets an empty
  answer. Before, each agent on the same account and model switched to its backup model for about 10
  minutes, with "Provider error" and no reason. A usage limit, a billing problem, a rate limit or a
  refused sign-in still moves all of them. On a joined server, the server must also be on the new version.
- Say in the chat that the model ended the turn with no answer when an agent switches to its backup
  model for that reason. Before, the chat said "Provider error".
