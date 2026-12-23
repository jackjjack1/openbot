### Changed

- The History of a routine now says "Nothing new" when the agent or its check script found nothing to
  report. Before, it said only "Succeeded". On a joined server, the server must also be on this version.

### Fixed

- A routine run that did some steps but sent no report now shows as failed, with the reason, in the chat
  and in the routine's History. Before, it showed as succeeded and the chat showed nothing.
