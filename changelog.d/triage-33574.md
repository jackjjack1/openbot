### Fixed

- A connection error could make the same reply appear two or more times with Pi, DeepSeek, Inception, or OpenRouter, also in channels. The chat now keeps the first reply until a retry replaces it, and shows one reply when no retry succeeds. For joined servers, update the server to get this fix.
