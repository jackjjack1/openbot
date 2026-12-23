### Fixed

- On a joined server, when the agent browser cannot open a page, OpenBot now says that the browser on
  the server could not open the page and that you must make sure the address works on the server.
  Before, it showed only "The server could not complete this request. Refresh before trying again."
  When a proxy, the computer that a browser profile uses, or a site certificate is the cause, the
  message says so. The server must also be on this version.
- When you type an address in an open browser tab and the page shows but a part of it is slow, the tab
  now keeps the page and continues to load it. Before, OpenBot stopped the page after 10 seconds and
  showed an error.
