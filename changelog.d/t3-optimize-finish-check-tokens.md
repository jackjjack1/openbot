### Changed

- The check that a request is done, and other small background requests, now use fewer tokens with
  ChatGPT (Codex). OpenBot no longer sends the list of Codex skills with them, because they cannot use it.
- The same background requests now cost less with Claude. OpenBot no longer pays to save them in the
  Claude prompt cache, because each request is sent only once.
- Agents no longer start work that you did not ask for when you only show them a picture or a file with
  a short title, and they answer with feedback.
- Agents no longer keep trying to reach a target after they measured the result and told you about a
  limit that they cannot change.
- ChatGPT agents no longer check a finished task one more time because OpenBot thought that a new file was
  in the wrong folder.
- On a joined server, these changes need the new version on the server too.
