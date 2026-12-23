### Fixed

- When Gemini connects but gets no models from Google, Settings > Providers now says why: Google must verify
  the account, Google does not let the account use Gemini, or Gemini cannot connect to its service. Before,
  the text only told you to sign in again, which did not help. For Gemini on a server, the server must also
  be on this version.
- When Google does not let your account use Gemini, Connect now opens a new Google sign-in, so you can
  choose a different account. Before, Connect used the refused account again.
