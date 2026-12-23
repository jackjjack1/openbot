### Changed

- Long chats stay smoother while an agent thinks.
- The desktop app is smaller, because it no longer includes files that it does not use.

### Fixed

- OpenBot no longer freezes when its database refuses a write for a queued message. The message stays
  in the queue and OpenBot tries it again.
- OpenBot no longer freezes while it reads a very large message from Pi or a very large line of a
  Claude chat history.
- Stop now ends a Pi turn also when Pi cannot clear its message queue. Before, the turn continued.
- A tool call that is too large for a signed-in MCP server now gives a clear error. Before, the
  connection was lost.
- One damaged MCP access file no longer stops the full MCP access list.
- An agent can no longer remove or change the shared table of another agent when OpenBot cannot read
  who owns it.
- Shared tables work again after a temporary folder error. Before, they failed until a restart.
- A workflow step that ends with an unexpected fault now shows an error. Before, its run stayed open.
- An approval that you answer in OpenBot while its chat post is on its way now loses its buttons in
  the chat app.
- In a long Slack thread, an agent now gets the first message and the newest messages. Before, it
  could get only the oldest ones.
- A chat message with a file that does not download no longer waits without an end.
- When OpenBot runs in two places with the same server identity and one of them quits, the other one
  continues to get Slack, Telegram and Discord messages.
- A connection to a server no longer fails when the app gets a new ticket while it connects.
- An old notification level no longer shows after you remove a server and join it again.
- A thread that you delete before you switch servers no longer shows a false error later.
- The browser no longer stays under your control when you close its full view while control starts.
- A person chat no longer stays on loading after you jump to unread messages.
- In the web client, a long approval request loads its full text after a reconnect, and the channel
  names of a server that you can no longer open do not stay in the sidebar.
- In the browser extension, two downloads at the same time now both ask their question, an older chat
  page no longer replaces newer text, and queued replies are sent when the browser starts.
- A failed skill or agent submission no longer leaves a broken entry in the review list, and you can
  try a failed approval again.
