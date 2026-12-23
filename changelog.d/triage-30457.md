### Fixed

- On Windows, a Codex agent with Workspace only access works again after its commands fail because of
  a folder on Google Drive or another drive that Codex cannot protect. OpenBot now names the folder,
  leaves it out from your next message, and says how to let the agent change files there. Before, each
  command of the agent failed with a technical error.
