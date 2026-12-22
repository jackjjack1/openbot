### Fixed

- When you pause an agent's routine, its runs that still wait in the queue are now cancelled, also a
  run that waits for a usage limit to reset. Before, a waiting run could start later and send
  messages, although the routine was paused. A run that is in progress continues to its end. A **Test
  run** that you start after the pause still works. On a joined server, the server must also be on the
  new version.
