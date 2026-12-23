### Fixed

- A call to a linked server could fail with an empty error, and an agent did not know if a message was sent. The agent now sees if the call did not run, or if it must check the result before it tries again. The agent also sees if a request or an answer is too large.
- OpenBot renews the connection between linked servers every few minutes, and this stopped the calls that were running. These calls now have time to finish.
