### Fixed

- Let agents save rows to shared tables on a computer with a slow or busy disk. Before, OpenBot
  stopped each save after 5 seconds, so even one row could not be saved. For agents on a server,
  update the server too.
