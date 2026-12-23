### Fixed

- When a rate limit makes an agent wait for a backup model, the switch note now says "Provider error"
  instead of "Usage limit reached", and the switch-back note says that the provider error ended.
- A switch after a rate-limit wait now shows the provider's error in the switch message. Before, it
  showed no reason. The log now records the provider's error for each usage-limit and rate-limit wait.
