### Fixed

- Offer the reasoning efforts that a custom endpoint lists for its models. A model with Efforts on
  Default showed Low, Medium and High, so a new agent could start on an effort that the
  endpoint refuses, and Max was not available. OpenBot now reads the efforts from the endpoint when it
  starts and when you save the endpoint. Efforts that you selected yourself do not change. On a joined
  server, the server must also be on the new version.
- Show how to correct the Efforts setting when a custom endpoint refuses the `thinking_effort` of a
  model. Before, the chat said that the provider failed and to try again later.
