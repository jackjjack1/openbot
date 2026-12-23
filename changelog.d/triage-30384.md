### Fixed

- Gemini routine runs and messages no longer fail with only "Gemini stopped before this message
  started" when Google ended the saved sign-in. Gemini now asks you to sign in, and the runs and
  messages wait and start after that. A server must also be on this version.
- When Gemini cannot reach Google to check the sign-in, a routine run now waits and tries again after
  5, 15 and 30 minutes. If it still fails, the error says to check the network connection, VPN or
  proxy. Before, the run failed after about 2 minutes and the error did not give the cause. A server
  must also be on this version.
