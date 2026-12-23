### Fixed

- An OpenCode agent now answers when its model cannot read the input format of a tool from one of your
  apps. This occurs with an installed OpenCode 1 and some models, such as Muse. OpenBot leaves out only
  that app in that chat, tells you the name of the app and the tool, and gets the answer again. That
  answer, and the first one after a pause in the chat, takes some seconds longer. When OpenBot cannot
  find the app, the chat now says what to do. Before, each message failed with "Recursive JSON schemas
  are not currently supported". On a joined server, the server must also be on the new version.
