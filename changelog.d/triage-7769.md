### Fixed

- A custom agent chat works again after you change the agent's model. Before, when the agent could
  not open its earlier session, for example because its old model was removed, each message failed
  with "Could not restore model". The agent now starts a new session and gets the chat history.
