### Changed

- OpenBot uses about 70 MB less memory, because it loads only the languages that it needs.
- After a start, OpenBot stops the provider apps that no agent uses after about one minute. Before, they
  ran for about three minutes.
- The conversation search process stops after 10 minutes without a search, and starts again at the
  next search.
- When analytics is on, the daily resource summary also has the memory and CPU use of other OpenBot
  servers on this computer, and the part of the day in which each provider ran.
