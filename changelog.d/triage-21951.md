### Fixed

- A Claude agent's full answer no longer goes behind the steps button when Claude writes one more short
  message after it, for example because of a Claude Code Stop hook that adds text. The full answer now
  stays in the chat, in the Natural and the Classic style, with the short message below it. When Claude
  writes the short message with no thinking or step before it, both are one reply, now with an empty line
  between them. A server that runs the agent must also be on the new version.
