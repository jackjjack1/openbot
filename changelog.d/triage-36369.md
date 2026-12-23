### Fixed

- Show "The GitHub connection expired" and Reconnect when GitHub does not accept the saved sign-in
  anymore. Before, GitHub could stay "Connected" while agents had no access to it.
- Keep GitHub connected when you quit or update OpenBot at the moment it renews the GitHub sign-in.
  Before, OpenBot could lose the renewed sign-in.
