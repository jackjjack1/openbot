### Fixed

- When an agent posts a file to WhatsApp, Telegram, Discord or Slack that is larger than OpenBot can
  send there, it now posts nothing and gets the file name and the limit, so it can send a smaller
  file or a link. Before, the text was posted without the file. On a joined server, the server must
  also be on this version.
