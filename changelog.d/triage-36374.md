### Fixed

- When a Claude agent stops a background subagent and then resumes it, the subagent's row in the chat
  shows it as working again, with its new steps. Before, the row stayed ended while the subagent
  worked. The server must also be on the new version.
- The subagents row now says how many subagents stopped. Before, it counted a stopped subagent as
  done.
