### Fixed

- A message that a local script or an integration sends to an agent no longer closes the agent's open question
  card. The card stays open until you answer it, also after the 10 minutes that the agent waits, and a late
  answer still reaches the agent. When the agent runs on a server, the server must also be on the new version.
- `openbot-cli run --wait` no longer stops with exit code 3 for a question that the agent does not wait for any
  more. Local scripts see such a question with `detached: true` in the `pending` response.
