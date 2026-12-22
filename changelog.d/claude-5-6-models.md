### Added

- Usage now estimates the cost of Claude Opus 5.6 and Claude Sonnet 5.6 when Claude Code does not give
  a cost, and the cost of the skills that they load. The built-in Claude model list has both models.

### Changed

- Claude Opus 5.6 and Claude Sonnet 5.6 start on Medium effort, as Anthropic recommends. Before, they
  started on High. An agent that already has an effort keeps it.
- Small background tasks of an agent on Claude Opus 5.6 or Claude Sonnet 5.6 can now use Claude Haiku
  5.5, which costs less.
