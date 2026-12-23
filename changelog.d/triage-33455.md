### Fixed

- A new Hermes agent now starts its first message when its apps are slow to connect. Before, Hermes stopped
  waiting after 30 seconds, and the message failed each time with only "Internal error". OpenBot now opens
  the chat first and then adds the apps, so the first answer can take up to three minutes. This also covers a
  saved Hermes chat that you open after a restart. When Hermes still does not open the chat, the message
  says so. On a joined server, the server must also be on the new version.
