### Fixed

- Keep an agent on its backup model after a Gemini usage limit while 1% of the quota or less is left.
  Before, the chat said "Usage limit ended" after about 15 minutes, or after a restart of OpenBot, and
  the next message failed. An agent still goes back early when Gemini has more quota again. A server
  must also be on the new version.
