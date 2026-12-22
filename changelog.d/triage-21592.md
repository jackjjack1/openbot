### Fixed

- When Windows security settings, such as Smart App Control, block a file of a new provider version,
  OpenBot now says so. Before, a blocked Cursor update said only that the version cannot be read or that
  the new version did not start.
- When Windows blocks a provider update and an earlier version works, OpenBot now says that it keeps
  using the current version, and it connects that version again.
