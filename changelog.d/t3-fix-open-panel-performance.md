### Fixed

- The app stops for less time while it removes old activity and compacts imported history. Before,
  this work ran in long blocks, and windows and joined servers did not answer until a block ended.
- The app answers other requests while it imports a long provider history. Before, it could stop for
  many seconds.
- The window no longer waits for the audio device to prepare the reply sound. Before, the window could
  stop for a moment after a start or when a reply ended, mostly on Windows.
- Long chats and agent lists with many pictures draw with less layout work.
- On Windows, the app no longer writes a crash report of a browser page that does not answer before it
  opens the next page. Before, this could stop the app for several seconds.
