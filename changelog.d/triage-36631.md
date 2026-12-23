### Fixed

- A Grok agent now gets the tools of an app back when the app did not start correctly in its chat. Choose
  Test connection in Marketplace, Apps, or ask the agent to test the app: when the test passes, the next
  message has the tools. Before, the test passed, but the agent said "Tool not found" until you turned the
  app off and on.
- OpenBot now tells you when a Grok agent could not read the tools of an app at the start of a chat. Before,
  it showed no message.
