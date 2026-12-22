### Fixed

- When your Claude plan sign-in expired, agents on the default Claude account changed to your saved
  Anthropic API key without a warning, and the key's API credit paid for their work. Now these agents
  stop and ask you to sign in to Claude again. Agents that you set to the "API key" account continue.
  If your Claude sign-in expired before this update and your agents now run on the key, they stop after
  the update. To continue, open Server settings > Providers > Claude. Select "Sign in again" to use your
  plan, or select "Disconnect" in the ⋯ menu of the signed-out account to use the key. If OpenBot runs on a
  server, the server must also be on this version.
