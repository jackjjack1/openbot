### Fixed

- When a local MCP server stops during a chat with a Claude agent and does not start again in time, the
  agent now connects to it again after the failed tool call. Before, each later call in that chat failed
  with "is not connected", also after the server worked again, and only a new chat gave the tools back.
