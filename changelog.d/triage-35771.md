### Fixed

- A Gemini agent no longer opens the same file again after Google refuses it, such as a Word document
  or an image that Google cannot read. Before, the message stopped with "The model could not read an
  image in this chat", and "Try again" often gave the same error. OpenBot now continues the request
  one time in a new Gemini session and tells the agent which files it opened just before the
  refusal, so the agent can read them another way. When the agent runs on a server, the server must
  also be on the new version.
