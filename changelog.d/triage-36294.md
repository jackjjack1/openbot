### Fixed

- On Windows, an agent with Computer Use could send you a screenshot of your Chrome or Edge window with a
  blank page, when other windows covered it. Now the agent checks the picture first. When the page is
  blank, it brings the window to the front and takes the picture again, or asks you to uncover the window.
  On a joined server, the server must also be on this version.
