### Fixed

- Delete an agent when an index in the OpenBot database is damaged. OpenBot now repairs the index and
  finishes the delete. Before, the delete failed each time with "Retry deleting the agent", and the
  agent stayed in the list without its files. When OpenBot cannot repair the data, the message now says
  that the data is damaged, and if a later try can help. For an agent on a server, the server must also be on the new version.
