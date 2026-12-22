### Fixed

- An app that you signed in to no longer asks you to sign in again when OpenBot could not get an answer from its
  sign-in service for a short time: no connection, a connection that timed out, or a connection that closed before the
  answer, for example right after the computer wakes up. Before, a scheduled routine stopped and said that the sign-in
  had ended, although the sign-in was still active. Now the agent is told to try again later, the app stays signed in,
  and Test connection says that you are still signed in. A sign-in service that answers with an error still asks for a
  new sign-in.
