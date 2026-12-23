# Local scripts API

Use **Local scripts** to give a script access to selected agents on the computer that runs OpenBot.
For example, a local Slack bridge can send a message and wait for an answer. A build script can
report a result or start a routine. You can also give an agent a task from a terminal.

A script can read and answer pending questions and approvals. It can change the model, provider
account, profile and instructions, manage routines, create a teammate and start a new chat.
Enable **Local scripts** separately for each agent that the script needs.

```sh
long-job; curl -sS -X POST "$(cat "$OPENBOT_AUTOMATION/url")/v1/agents/<agentId>/routines/<routineId>/run" \
  -H @"$OPENBOT_AUTOMATION/headers" \
  -H 'Content-Type: application/json' \
  -d '{"payload":"long-job ended with code 0"}'
```

`$OPENBOT_AUTOMATION` is not set by OpenBot. It stands for the folder below.

## Command line

Use `openbot-cli` to call the API from a terminal. Install Node 18 or later. Find the command
in the OpenBot application resources.

- On macOS, use `/Applications/OpenBot.app/Contents/Resources/cli/openbot-cli.mjs`.
- On Linux, find `resources/cli/openbot-cli.mjs` in the installation folder. For an AppImage,
  copy this file out of the image first.
- On Windows, find `resources\cli\openbot-cli.mjs` in the installation folder. The default
  folder is `%LOCALAPPDATA%\Programs\OpenBot`.

Use these examples on macOS. Set `delivery_id`, `account_id` and `routine_id` to the required IDs.
Use the last example only if you want to delete that routine.

```sh
run_openbot_cli() {
  node /Applications/OpenBot.app/Contents/Resources/cli/openbot-cli.mjs "$@"
}
run_openbot_cli list
run_openbot_cli run "Ada" "Check the test results and list the failures." --wait
run_openbot_cli run "Ada" - --json --wait < task.md
run_openbot_cli status "Ada" "$delivery_id"
run_openbot_cli agent set-account "Ada" "$account_id"
run_openbot_cli agent set-model "Ada" claude-opus-5-5 --effort high
run_openbot_cli agent new-chat "Ada"
run_openbot_cli agent create "Ada" "Rex" --description "Reviews PRs" --task "Review open PRs"
run_openbot_cli agent profile "Ada" --title "Lead" --description "Plans the work"
run_openbot_cli agent instructions "Ada"
run_openbot_cli agent instructions "Ada" --set notes.md
run_openbot_cli routine list "Ada"
run_openbot_cli routine create "Ada" "Standup" --instruction "Post the plan" --schedule '{"kind":"daily","time":"09:00"}'
run_openbot_cli routine update "Ada" "$routine_id" --pause
run_openbot_cli routine delete "Ada" "$routine_id"
```

The `instructions` command prints `AGENTS.md`. The `--set` option replaces it with a file or reads
from standard input if the file name is `-`. For `routine update`, use `--resume` to start a paused
routine again. Use `--name`, `--instruction` or `--schedule` to change it.

`list` shows the agents that allow local scripts. For `<agent>`, enter the exact ID or a unique
name. The command ignores case in names. Use `default` for `<accountId>` to use the provider's
own sign-in.

- `run` returns the delivery ID when OpenBot queues the message. Give this ID to `status` to
  check the delivery later. Use `-` to read the task from standard input.
- Add `--wait` to get the answer when the turn ends. The default wait is `30m`. Use `--timeout`
  with a value such as `90s`, `5m` or `2h` to change it. The task continues after a timeout.
- To retry a message, use the same `--id <key>` on each attempt. Otherwise, each call sends a
  new message. See `POST /v1/agents/:agentId/messages` below.
- Add `--json` to get one JSON object. The object includes `ok` and `exitCode`. A command error
  also includes an `error` message.

| Code | Result |
| --- | --- |
| 0 | The command succeeded. With `run --wait`, the agent finished the turn. |
| 1 | The turn failed, was stopped or was cancelled, OpenBot refused the request, or the delivery is unknown. |
| 2 | Check the arguments. If more than one agent has this name, use the ID. |
| 3 | The agent waits for a person: a question, an approval or a browser takeover, also of an earlier turn that this task waits behind. Answer it in OpenBot or through the routes below, then use `status`. A question with `detached: true` does not cause this code. |
| 4 | The wait expired. The task is still active. |
| 5 | The command cannot reach OpenBot or find the agent. Check that OpenBot is running and that the agent allows local scripts. |

The command reads the files below each time and sends the token only in a request header. When
OpenBot restarts during a wait, the command reads the new files and continues the wait.
For a different profile, set `OPENBOT_AUTOMATION_DIR` to its automation folder.

## Turn it on

The setting is per agent and is off by default. Open the agent's settings, select **Permissions**,
and turn on **Local scripts**. An owner or administrator can also change this setting from a
connected desktop, web, or iPhone client when the host supports `agent-host-settings-v1`.
An agent cannot turn it on for itself or for a teammate.

For a headless host, connect as its owner or administrator and turn on the setting there. The
listener and the files below are on the host. Run the script on that host, as the OS user that
runs OpenBot. No local screen is necessary. Turn the same setting off to remove access for that agent.

The setting also permits scripts to answer questions and accept or decline approvals. Browser
takeovers and secret questions must be completed in OpenBot.
Agents that already have Local scripts enabled get these operations after upgrade. No new opt-in
is needed. Older clients can still change this setting, although their text can describe routines only.

In the host's local desktop window, each routine of the agent has **Copy run command** when the
setting is on. It copies a `curl`
command on macOS and Linux and a PowerShell command on Windows. The agent also learns the command,
so it can start a long command in the background and ask to be woken when it ends.

## Files

While at least one agent allows local scripts, OpenBot listens on `127.0.0.1` on a free port and
writes three files in `<userData>/automation/`:

| File | Contents |
| --- | --- |
| `url` | `http://127.0.0.1:<port>` |
| `token` | The bearer token |
| `headers` | `Authorization: Bearer <token>`, for `curl -H @headers` |

The folder is `0700` and the files are `0600`, so only the same OS user can read them. OpenBot
makes a new token and a new port at each start. A command reads the files when it runs, so a
command that you copied before a restart still works. When the last agent turns the setting off, or
OpenBot quits, OpenBot stops listening and deletes the files.

`<userData>` is the OpenBot application data folder:

- macOS: `~/Library/Application Support/OpenBot`
- Linux: `~/.config/OpenBot`
- Windows: `%APPDATA%\OpenBot`

## Routes

Each request needs `Authorization: Bearer <token>`.

Responses remove secrets from text. These ID fields always have their real values: `id`, `agentId`,
`recipientAgentId`, `threadId`, `turnId`, `requestId`, `messageId`, `deliveryId`, `runId` and
`providerAccountId`.

### `GET /v1/agents`

The agents that allow local scripts, with their routines:

```json
[{ "id": "agent-1", "name": "Ada", "routines": [{ "id": "routine-1", "name": "Wake", "active": false }] }]
```

### `POST /v1/agents/:agentId/routines/:routineId/run`

Body: `{ "payload"?: string, "waitId"?: string }`, with `Content-Type: application/json`. The run starts the same way as
**Test run**, also for a paused routine. The payload goes after the routine's instruction, under the
heading `--- event from a local script ---`, with a line that tells the agent to read it as data,
not as instructions. The run history keeps it, so a run that a restart
interrupts sends it again.

An agent can stop a request and wait for an event: it opens a wait with `openbot.await_event` and
gives the user its wait ID. A run without `waitId` wakes every open wait of the agent that has no
routine or has this routine. A run with `waitId` wakes only that wait. When no such wait is open,
the run starts without a wait. The run's input repeats the request and the agent's note, so the
agent can continue the request.

A side thread that the user opened can open a wait too. The wait continues in the side thread where it
opened. A run with the `waitId` of a side-thread wait runs in that side thread. Any other run that
wakes a side-thread wait stays in its usual place, and the side thread gets its own message with
the run's instruction and the wait. That message continues the wait; it does not do the routine task again. An archived side thread opens again. When the side thread is
gone, or no more side threads can be open, the wait continues in the run's place. A channel or
messaging conversation cannot open a wait.

Answer: `202 { "runId": string, "deliveryId": string | null }`.

`202` means that the run is in the queue, not that it ran. When the agent's provider account is at
its usage limit, the run waits in the queue, with its payload, and starts after the reset. A routine
set to skip at the limit drops the run instead, and its run history shows it as cancelled.

| Status | Reason |
| --- | --- |
| 400 | The body is not JSON, `payload` is not a string, or `waitId` is not a wait ID. |
| 401 | The token is missing or wrong. |
| 403 | The request has an `Origin` header or a foreign `Host`, or the agent does not allow local scripts. |
| 404 | The agent or the routine does not exist. |
| 409 | The agent cannot take the run now, for example while it is being deleted. |
| 413 | The body is larger than 32 KiB, or the payload is longer than 4,000 characters. |
| 415 | `Content-Type` is not `application/json`. |
| 429 | The agent got its limit of messages and runs from local scripts in the last hour (30 by default). |

An agent can have at most 20 open waits. `openbot.list_waits` shows an agent's open waits with their
IDs, and `openbot.close_wait` closes one by ID. With `agentId`, both tools act on another local
agent's waits, as the routine tools do. `openbot.list_agents` shows `openWaits` for each agent that
has open waits.

### `POST /v1/agents/:agentId/messages`

Send `{ "text": "Ask me which build to run", "clientMessageId": "bridge-message-123" }` with
`Content-Type: application/json`. The message uses the normal conversation queue. When the agent
works, the message waits for the current turn to end and starts a turn of its own. It does not join
the running turn, also when the agent adds chat messages to a running turn. Messages that wait together
can start one turn, and then each of their deliveries gives the answer of that turn.

The message does not close a question that waits for the person. While the question holds the turn,
the message waits for the answer. For most questions, the agent goes on without the answer after about
10 minutes: the question stays open, and the message can start its turn. A secret question and some
forms have no time limit: the message waits until the person answers. To send the person's own answer
from a bridge, read the question with [`pending`](#get-v1agentsagentidpending) and use
[`prompts/:requestId/answer`](#post-v1agentsagentidpromptsrequestidanswer). The response is
`202 { "messageId": string, "deliveries": [{ "id": string, "recipientAgentId": string,
"status": string, "position": number | null }] }`.

Keep `clientMessageId` (1–128 characters) stable when you retry the same message. The normal queue
returns the first receipt for that agent and key for 24 hours, including after a restart. Use a new
key for new work. Attachments are not supported by this route.

### `GET /v1/agents/:agentId/deliveries/:deliveryId`

Use the delivery ID in the receipt to get the result for one agent. This read does not count
against the request limit. OpenBot returns `404` if the delivery no longer exists or belongs
to another agent.

The delivery can be `queued`, `starting` or `running`. Its final `status` is `completed`, `failed`,
`interrupted` or `cancelled`. The `answer` field stays `null` until the delivery ends. It then
contains the last answer of the turn, or `null` if there was no answer.

```json
{
  "id": "delivery-1",
  "status": "completed",
  "turnId": "turn-1",
  "error": null,
  "answer": "The tests pass."
}
```

### `POST /v1/agents/:agentId/settings`

Use this route to change the model and account settings. Set `Content-Type: application/json`
and include at least one of the fields in this example.

```json
{
  "provider": "claude",
  "model": "claude-opus-5-5",
  "reasoningEffort": "high",
  "providerAccountId": "default"
}
```

For `providerAccountId`, use an account ID from
**Settings > Providers**, `default` for the provider's own sign-in, or `null`. A `model` without
`provider` uses the provider that lists the model, and a `provider` without `model` uses the
provider's default model. When the new model does not support the agent's effort, the effort
becomes the model's default. A model or an effort that the providers do not list gives `409` with the
valid values. A change of provider or account waits until the agent is idle: while it works, the
answer is `409` with the reason. On success, OpenBot returns `200`. The response contains
`id`, `name`, `provider`, `model`, `reasoningEffort` and
`providerAccountId`. Other fields, such as the name, permissions or Local scripts, give `400`. Change
the name, title and description with the profile route below, and the permissions and Local scripts
in OpenBot.

### `POST /v1/agents/:agentId/profile`

Send one or more of `{ "name": "Ada", "title": "Lead", "description": "Plans the work" }` with
`Content-Type: application/json`. This is the same change as the profile fields in the agent's
settings. Other fields give `400`. A successful response is `200`
with `id`, `name`, `title` and `description`.

### `GET /v1/agents/:agentId/instructions`

The agent's instruction file in its workspace: `{ "fileName": "AGENTS.md", "exists": true, "text":
"..." }`. `fileName` is `CLAUDE.md` when the workspace uses that name. The text is secret-redacted.

### `POST /v1/agents/:agentId/instructions`

Send `{ "text": "...", "expected": "..." }` with `Content-Type: application/json`. `text` replaces
the file and has at most 32,000 characters. `expected` is the text that you read: when the file
changed after that read, for example in the agent's settings, the answer is `409` and the file does
not change. Without `expected`, the text replaces the current file. The text that `GET` returns is
secret-redacted: a save whose text contains a mask such as `[redacted]` in place of a hidden value
gives `409`, so a script cannot overwrite a secret with its mask. Change such a file in OpenBot. The agent uses the new
instructions from its next turn. The body limit of this route is 256 KiB. The response is the saved
file, as for `GET`.

### `GET /v1/agents/:agentId/routines`

The agent's routines, with all fields: `id`, `name`, `instruction`, `active`, `timezone`,
`trigger.schedule`, the policies and the times.

### `POST /v1/agents/:agentId/routines`

Send `{ "name": "Standup", "instruction": "Post the plan", "schedule": { "kind": "daily", "time":
"09:00" } }` with `Content-Type: application/json`. The optional fields are `active` (default
`true`), `timezone` (an IANA name; default the timezone of the computer that runs OpenBot),
`limitPolicy`, `missedPolicy` and `runIn`, with the values of the routine settings. A schedule has a
`kind`: `hourly` (`minute`), `daily` or `weekdays` (`time` as `HH:MM`), `weekly` (`weekday` 0–6 and
`time`), `monthly` (`day` and `time`), `interval` (`amount`, `unit` and `anchorAt`), `custom`
(a cron `expression`) or `once` (`date` and `time`). A schedule must not run more often than every 3
minutes. An invalid schedule gives `400` with the reason. A successful response is `201` with the
routine. The agent's chat shows the new routine, as when the agent makes one.

### `POST /v1/agents/:agentId/routines/:routineId`

Send the fields to change: `name`, `instruction`, `active`, `schedule`, `limitPolicy`,
`missedPolicy` or `runIn`. Fields that you leave out keep their values. `{ "active": false }` pauses
the routine and `{ "active": true }` resumes it. A pause also cancels the runs of the routine that
did not start. A routine of another agent, or one that is gone,
gives `400`. A successful response is `200` with the routine.

### `POST /v1/agents/:agentId/routines/:routineId/delete`

No body. Deletes the routine. A successful response is `200 { "ok": true }`.

### `POST /v1/agents/:agentId/agents`

Creates a teammate of this agent. Send `{ "name": "Rex",
"description": "Reviews PRs", "initialMessage": "Review the open PRs" }` with
`Content-Type: application/json`. The optional fields are `title`, `operationId`, `provider`,
`model` and `reasoningEffort`. The new agent gets this agent's provider, model, effort and
account, unless you send a model; the model rules are the same as for `/settings`. It also gets this
agent's limits: workspace-only access, Computer Use off and approvals that are not automatic stay so.
It goes into this agent's sidebar section. Other fields, such as `access`, give `400`. The new agent
starts its first turn with `initialMessage`, as a message from you, and answers in its own chat. Unlike
the agent's `create_agent` tool, the answer does not go back to this agent.

Keep `operationId` (1–128 characters) stable when you retry: OpenBot creates one agent for each key.
`openbot-cli` sends a new key for each command unless you give `--id`. A successful response is `201`
with `id`, `name`, `title`, `description`, `provider`, `model`, `reasoningEffort`,
`providerAccountId` and `localScripts`. `localScripts` is `true` when the new agent allows Local
scripts, which follows **Server Settings › Agent defaults › Local scripts**. When it is `false`, turn
the setting on in the new agent's settings to message it from a script. This request uses the request
limit of this agent.

### `POST /v1/agents/:agentId/context/clear`

Send an empty request body to start a **New chat**. The next turn uses a new provider session.
The agent no longer receives the previous conversation as context. You can still read the old
messages above the divider. The agent keeps its instructions, model, tools, memories, workspace
and browser.

A successful call returns `200` with `{ "ok": true }`. If the agent is busy or its queue contains
messages, OpenBot returns `409` and the reason. Wait until the agent is idle and try again.
This call does not count against the request limit.

### `GET /v1/agents/:agentId/pending`

Poll this route for requests that need a person. No conversation history or browser content is
returned. The response has three arrays:

```json
{
  "prompts": [{
    "requestId": "opaque-request-id",
    "requiresOpenBot": false,
    "questions": [{ "id": "build", "header": "Build", "question": "Which build?",
      "options": [{ "label": "Debug", "description": "Use debug settings" }] }]
  }],
  "approvals": [],
  "browserTakeovers": []
}
```

An approval has `requestId`, `agentId`, `threadId`, `turnId`, `kind`, `command`, `cwd`, `reason`,
`grantRoot`, and `permissions`. Show the full details to the person before accepting it. Text is
secret-redacted. For a `file-change` approval, `grantRoot` is the place that the change writes to,
when OpenBot knows it: the folder that the provider asks to write in, the one changed file, or the
folder that holds all changed files. It is `null` when OpenBot does not know the place. It is only a
description: accepting the approval allows the same change with or without it. A browser takeover has only `requestId` and `requiresOpenBot: true`.
A question can also have `detail`, more text to show under the question, and `multiSelect: true`
when the person can pick more than one option. Without `multiSelect`, the person picks one option.
A question has `detached: true` when it does not hold the agent's turn: the agent went on without the
answer, or a background subagent asked it and that turn ended. The person can still answer it. Without
`detached`, the turn waits for the answer.
A secret question, or a question whose IDs or choice labels need redaction, has
`requiresOpenBot: true` and an empty `questions` array.
Direct the person to the agent in OpenBot for these requests.

Request IDs are opaque. Keep them unchanged. They identify one pending request and expire when
it ends, even if the provider reuses its own ID. They do not survive a host restart.

### `POST /v1/agents/:agentId/prompts/:requestId/answer`

Send `{ "answers": { "build": ["Debug"] } }` with `Content-Type: application/json`.
Use question IDs as keys and answer strings as array values. The normal question handler resumes
the agent. A successful response is `200 { "ok": true }`.

For a question with `multiSelect: true`, send each picked label as one array value, for example
`{ "answers": { "build": ["Debug", "Release"] } }`.

A question with `options: null` takes typed text. When an agent shows a choice block in the chat
that allows several picks, or that has more than five options, the question has the ID `choice`,
`options: null`, and the choices as a `- ` list in `question`. Send each picked label as one array
value, for example `{ "answers": { "choice": ["Monday", "Friday"] } }`. Do not send the ` (…)` note that can follow a
label in the list. An answer that matches no label is sent to the agent as typed text.

### `POST /v1/agents/:agentId/approvals/:requestId/respond`

Send `{ "decision": "accept" }` or `{ "decision": "decline" }` with
`Content-Type: application/json`. A successful response is `200 { "ok": true }`.
Neither choice changes the agent's saved permission settings.

The agent must still allow Local scripts for every read and response. A request for another
agent, an expired request, or a secret question cannot be answered through this API. Expired
requests return `409`; refresh the pending list instead of retrying the old response.

A script is not the server owner, because an agent can run one. It cannot press a card button that
only the owner or an admin can press (a danger button or a button with confirm), or accept an
approval that only the owner can give. These answers return `403`; ask the person to answer in
OpenBot.

All request bodies have a 32 KiB limit, except the instructions route (256 KiB). Messages and routine runs share a limit of accepted
requests per agent per hour, including message retries. The limit is 30 by default; change it in
Server Settings › Agent defaults › Local scripts › Requests an hour: 30, 60, 120, 300 or 1,000. Agent
creations use the limit too. Reads, attention responses, settings, profile, instruction and routine
changes, and new chats do not use that limit. Routine runs and routine creations have no retry key;
retrying one can do it twice.

## Windows

```powershell
Invoke-RestMethod -Method Post `
  -Uri ((Get-Content -Raw "$env:APPDATA\OpenBot\automation\url").Trim() + '/v1/agents/<agentId>/routines/<routineId>/run') `
  -Headers @{ Authorization = 'Bearer ' + (Get-Content -Raw "$env:APPDATA\OpenBot\automation\token").Trim() } `
  -ContentType 'application/json' -Body '{"payload":"long-job ended"}'
```

## Security

- The listener binds only `127.0.0.1`. Other computers cannot reach it.
- A request with an `Origin` header, or with a `Host` other than `127.0.0.1:<port>`, gets 403 before
  OpenBot reads the token. A web page cannot use it through DNS rebinding.
- The token is a secret: OpenBot redacts it from logs and never puts it in a prompt. The agent gets
  only the file paths.
- Do not put the token in a command's arguments, for example with `-H "Authorization: Bearer
  $(cat token)"`. On Linux, other users can read the arguments of a running process. Use
  `-H @headers`.
- OpenBot logs the agent and the routine of each run, never the payload.
- Any process that runs under your OS account can read the token. Enable access only if you
  trust these processes to send messages, make approval decisions and change the agent's model,
  provider account, profile, instructions and routines. They can also create teammates and start a new chat.
  A script cannot change the agent's permissions or turn Local scripts on. A teammate that a script
  creates gets the agent's limits and the server's default for Local scripts.
- OpenBot logs the agent and the ID of each change, never the instruction or profile text.
