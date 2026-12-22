### Added

- When an agent wants you to solve a CAPTCHA that it did not try, OpenBot now asks if the agent can
  solve the checks of that site itself. After you allow it, the agent also does this in later tasks and
  routines. To stop it, delete the memory for that site in the agent's settings. A model can still
  refuse to solve a CAPTCHA. On a joined server, the server must also have this version.

### Fixed

- An agent can now see a CAPTCHA that opens on a sign-in page after OpenBot typed the password. Before,
  it got no picture of the page and had to ask you to take over. The picture shows only the CAPTCHA,
  not the rest of the page. On a joined server, the server must also have this version.
