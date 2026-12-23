### Fixed

- A routine of a Cursor, Grok, Gemini, OpenCode or custom agent now shows its whole report. Before, when
  the agent wrote the report and then did more steps, the chat could show only a last line such as "The
  briefing is already in this chat". A run can take up to 30 seconds longer when OpenBot looks for the
  report. On a joined server, the server must also be on this version.
