### Fixed

- When a routine run is skipped because the last run still waits in the queue, the routine history now says why it waits: the usage limit, a sign-in to the provider, the agent's other work, free capacity on the computer that runs OpenBot, or the provider start. Before, it always said "Skipped: the last run had not finished", also when that run had not started. A run that works still shows that text. Channel routines say when the last run still waits in the queue. On a joined server, the server must also be on this version, and an older client shows the new reasons in English.
