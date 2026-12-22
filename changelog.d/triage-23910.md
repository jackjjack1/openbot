### Fixed

- When an agent gets the reports of its own background tasks and nothing in them is new for you, it
  can now stay silent. Before, OpenBot refused this, and the agent wrote a message with no news, such
  as "still waiting". The report stays in the chat and in the task. Reports of tasks that failed,
  stopped or made files still get an answer.
