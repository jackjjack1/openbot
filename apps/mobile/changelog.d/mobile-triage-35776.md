### Fixed

- On a slow connection, a large message from the server can now pause for more than 30 seconds and
  still arrive. Before, the app dropped the message and had to connect again.
