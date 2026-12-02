# Connect Claude Code, Antigravity, and Codex

The optional bridge supports reciprocal, task-bound communication among the three agents. They can exchange requests, evidence, revisions, and results and continue authorized work without asking a person to relay every message.

The research skill remains usable without this runtime. Enable only the connections needed for your project. The easiest entry point is to ask Codex:

```text
Use $codex-research-orchestrator to connect Claude Code to this project.
```

Codex can run the installed helper and handle the paths and configuration. The steps below are for manual setup or for checking what it does.

## Requirements

- The full bundle installed in your project; see [getting started](getting-started.md). A standalone skill does not include the optional runtime.
- Python 3.11 or later for the setup helper.
- Node.js 24 or later, including its built-in SQLite module, for the bridge.
- The relevant provider CLI when you want to start or resume that provider through the bridge. Messaging and synthetic transport tests do not require provider accounts.

There are no npm dependencies to install. The helper chooses a project-local database at `.agent-bridge/bridge.sqlite`, outside the runtime package. All adapters generated for this project use that same database. Provider authentication stays in each provider's supported local configuration. The optional Antigravity SDK route requires its own SDK installation; the CLI and message bridge do not require that route.

## Choose connections

The server filename identifies the execution backend. `MCP_CALLER_AGENT` identifies the client connecting to it.

| Client | Useful server adapters | Caller identity |
|---|---|---|
| Codex | Claude Code and Antigravity | `codex` |
| Claude Code | Codex and Antigravity | `claude-code` |
| Antigravity | Codex and Claude Code | `antigravity` |

Every server exposes the shared message/task tools. You do not need all six possible client-to-backend links for a smaller collaboration. Set `--client` to the host loading the MCP servers and `--peers` to the other agents you want it to reach. Peer names are `codex`, `claude-code`, and `antigravity`; do not include the client itself.

## Generate or apply project configuration

Recommended (V2 unified compact bridge — 1 server, 5 compound tools, resident local daemon + warm worker pool):

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py \
  connect --project . --client codex --unified --apply
```

The unified connection owns the shared tools. In a host that also keeps provider-specific adapters, set their `MCP_CALLER_AGENT` to the host and their `BRIDGE_TOOL_PROFILE` to `exec_only`. This preserves provider execution commands and exposes one copy of the collaboration interface. Codex supplies the calling thread in the MCP request metadata. A host-bound CLI can also supply its own session in the process environment. After reloading the host, `bridge_status(action="summary")` reports the caller, whether the host session is bound, and the default workspace.

On the compact interface, open an authorized workflow with `bridge_collaborate(action="open")`. Use `bridge_dispatch(action="create_task")` to prepare a scoped member task before the worker claims it. Read `bridge_status(action="task", taskId=...)` for the current owner, blocker and next action. Set `detail=true` for the full ledger. Task lists default to this workspace and its subdirectories. Set `cwd` to select another project or `allProjects=true` to inspect the shared database.

A new dispatch starts a fresh conversation. Pass the original task or session ID to continue the same work. Explicit `reuseWarmSession=true` permits reuse of a compatible idle conversation for related work. When preflight blocks execution, fix the reported condition and retry the original task. A reply with `replyTo` returns to the sender. Record patch checks with `bridge_deliver(action="validate", taskId=..., patchId=..., passed=..., applied=...)`. Omitted results are recorded as unknown. To accept a work run, supply its current `runVersion` and the `requirementEvidence` for the delivered version.

A step's declared write roots cap the member's scope. For evidence-only integration, create its child with `deliveryMode="read_only"` and empty `writeRoots`. Its evidence and acceptance requirements still apply.

For sequential writers controlled exclusively by a local POSIX CLI, set `supervisedWrites=true` on each protocol 2 child at creation, bind it to the run, and execute it with `bridge_dispatch`. Each attempt claims its paths transactionally. The writer uses a one-shot process group. After a current evidence receipt and confirmed group exit, another step can take the same paths. A repair must obtain a new attempt for the new step version. Inspect `bridge_status(action="task", taskId=...)` for `writeExecution`. Detached submission via the bridge is supported. Use conservative native reservations for independently launched hosts, remote execution, and writers that can escape the supervised process group. Existing writable tasks keep their original reservations. A missing exit confirmation retains ownership.

Legacy per-peer setup (generates separate `cro_<peer>` adapters with `lead`/`exec_only` deduplication):

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py \
  connect --project . --client codex --peers claude-code
```

Add `--apply` to register it in the supported project configuration:

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py \
  connect --project . --client codex --peers claude-code --apply
```

The helper resolves the executable, runtime, and database paths for this machine. You do not need to edit paths in a JSON example. It exports the generated configuration under `.research-orchestrator/mcp/` and reports its next action.

| Client | Generated export | With `--apply` |
|---|---|---|
| `codex` | `.research-orchestrator/mcp/codex.toml` using `mcp_servers` tables | Updates project `.codex/config.toml` |
| `claude-code` | `.research-orchestrator/mcp/claude-code.json` using `mcpServers` | Updates project `.mcp.json` |
| `antigravity` | `.research-orchestrator/mcp/antigravity.json` using `mcpServers` | Updates workspace `.agents/mcp_config.json` for Antigravity CLI/IDE |

These project formats follow the [official OpenAI documentation for Codex MCP](https://learn.chatgpt.com/docs/extend/mcp), [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp), and [Antigravity MCP documentation](https://antigravity.google/docs/mcp?tab=cli). The helper preserves unrelated settings and rejects conflicting entries. It does not modify user-global settings. Other Antigravity surfaces can import the generated export through their supported interface.

For a Claude Code host, for example:

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py \
  connect --project . --client claude-code --peers codex antigravity --apply
```

If `node` is absent from `PATH`, or points to an older version, add `--node /path/to/node` with your Node.js 24+ executable. The helper resolves and stores the absolute path. Use `--project /path/to/project` and the full helper path when running from another directory.

Connection setup writes configuration files only. Generated paths are specific to this machine; keep host configuration, databases, WAL files, logs, and credentials out of public exports.

## Load and check the connection

Reopen the chosen client in the project. Complete the host's project trust or MCP approval steps and reload if required. Codex loads project `.codex/config.toml` only for trusted projects. Claude Code may require approval for project `.mcp.json` servers.

Inspect the host's MCP server status and the tools actually exposed in the current session. In Claude Code, `/mcp` shows the server status.

Once the provider is available, you can request a small first exchange:

```text
Ask Claude Code to read this project's controls.md and state.md, identify
one assumption that needs evidence, and return a short reply in the same
task. Allow reading only those files; do not edit files or run experiments.
```

Use the actual record paths for an existing project. This request starts a provider session and uses its account resources. Check that the reply belongs to the same task and names the materials it used before assigning broader work.

## Troubleshoot setup

The read-only diagnosis can inspect the selected client and peers:

```sh
python3 .agents/skills/codex-research-orchestrator/scripts/research_setup.py \
  doctor --project . --client codex --peers claude-code
```

| Reported issue | Next action |
|---|---|
| Missing bridge runtime | Install the full bundle in the same project. Use `--upgrade` if the installer reports a differing managed installation. Native research can continue without it. |
| Missing or old Node.js | Install Node.js 24+ or pass `--node /path/to/node`; rerun the same command. |
| Missing provider CLI | Install the selected provider's CLI before using its execution tools. Shared messaging does not require it. |
| Provider is not authenticated | Use that provider's supported local login process. |
| Configuration collision or edited managed entry | Inspect the named entry and reconcile it with the intended connection. Preserve unrelated settings, then rerun; the helper will not silently replace the conflict. |
| Export exists but host tools are missing | Apply the supported project configuration. Then complete host trust/approval, reopen or reload, and inspect MCP status again. |
| Headless call reports success but no reply arrives | Inspect tool-denial records and the message ledger. Grant only the required tools, including `bridge_reply_message` if used. A zero exit code can include a denied tool action. |

Add `--json` for structured diagnosis. `doctor` checks local files and executables. Missing optional Node.js does not block research without the bridge.

## Start a collaboration

Ask the coordinating agent to:

1. Inspect the available tool schemas and confirm the necessary provider and host capabilities.
2. Create a task with its participant, exact model requirement where applicable, workspace, read/write scope, and completion conditions. Verify preflight for the intended delivery mode.
3. Use the provider's execution or resume tool when another runtime must start work. A queued task or inbox message alone does not launch a provider process.
4. Exchange additional questions and evidence through the same task and conversation. Use explicit recipients or a reply reference; fetch only incremental messages.
5. Return structured artifacts and a final receipt. Associate verification and repair feedback with that artifact revision.
6. Accept only the completed scope supported by evidence, then close the task and its temporary lease.

Participants may initiate exchanges within the task's scope and resource limits.

In a delegated implementation workflow, the external author performs analysis, editing, self-checks, and repair. Codex reads compact receipts, applies or examines the relevant artifact, performs required validation, and makes the final acceptance decision. It need not repeat every investigation performed by the author.

## Choose the right continuation mode

**Within the current turn:** `bridge_send_message` and `bridge_record_validation` can wait for subsequent delivery updates. Use the returned cursor and receipt. The configured quiet window groups nearby messages. To stay inside the ~5-minute (300s) LLM prompt-cache TTL across providers, `bridge_wait_for_delivery` caps single-call blocking waits at 240 seconds (`cacheTtlCapped: true`) rather than holding an agent idle until its KV cache expires.

**Across turns & long delegations (>3 minutes):** configure a host route explicitly and pass `waitForCompletion: false` on `codex_exec`, `claude_exec`, CLI `antigravity_exec`, or `pi_exec` to dispatch detached background execution and preserve the coordinator's prompt cache. For multi-step work on the same `(cwd, model)` within 4.5 minutes (non-blind tasks only), pass `reuseWarmSession: true` or the bound `sessionId` / `taskId` so resumed turns replay the exact initial CLI prefix contract (`sandbox`, `effort`, `permissionMode`, `deliveryMode`, `--settings`, `--add-dir`) without invalidating prefix caches. Confirm actual acceptance by the bound host and target turn before relying on idle-chat continuation. Inbox events, waiter callbacks, and forwarding-process success are distinct from target-chat execution.

When a channel cannot push a result, use only the scoped scheduled check the user authorized. Do not create polling loops for all agents. A timeout preserves the original task; reconcile its status before deciding whether further action is needed.

**Schema deduplication:** when mounting multiple bridge servers on one host, set `BRIDGE_TOOL_PROFILE = "lead"` (or `"worker"`) on exactly **one** primary server and `BRIDGE_TOOL_PROFILE = "exec_only"` on all remaining peer adapters, and ensure `MCP_CALLER_AGENT` matches the host (`codex`, `claude-code`, or `antigravity`). Mounting multiple `"full"` servers duplicates 33 shared `bridge_*` schemas (~6k tokens each) into every turn's prompt prefix.

Generated configurations set an 11-minute tool timeout (`tool_timeout_sec = 660` for Codex, `timeout = 660000` milliseconds for Claude Code, and `timeoutSeconds = 660` for Antigravity) as a hard transport ceiling; keep individual blocking waits under 240 seconds for prompt-cache hygiene.

The bridge's actual wait and coalescing values must fit the host and MCP client's supported deadlines. Keep the delivery wait below those limits.

Before unattended use, grant the selected message tools through the host's supported permission controls. Include reading, sending, and replying; connection setup alone grants none of them. In Codex, `approval_policy = "never"` rejects a tool that still requires approval. In Antigravity headless mode, a denied tool can appear in `denied_actions` even with `status: "SUCCESS"`. Use the configured host adapter and verify a real continuation receipt and reply. The [live-client check](validation-v0.3.1.md) documents the tested surfaces and route.

For small checks, select a low-cost model and pass `effort: "low"` to `codex_exec`, `claude_exec`, `claude_resume`, or CLI-backed `antigravity_exec`. Keep the exact model and conversation binding on subsequent calls; the bridge persists and replays the initial CLI prefix contract automatically on resume and wakeup.

## Model and conversation evidence

Keep the requested model separate from runtime-reported identity. Known mismatches must fail. When a required identity cannot be established, keep that limitation visible rather than switching providers.

When runtime-reported model identity is required, set `metadata.requireVerifiedModel: true` on the task. The bridge distinguishes requested identity from runtime evidence. The Antigravity SDK path does not provide the same runtime identity evidence and cannot resume an explicitly bound conversation; it reports those limitations. `backend: "auto"` selects the CLI path and does not silently switch to a different provider or the SDK.

Continue the bound session through revisions and check the task overview before resumption.

## Artifacts and completion

Use structured patch tools for patches and the message tools for questions, explanations, and compact receipts. Preserve patch originals; do not reconstruct them from shortened logs. Validate dependencies and replacements before applying a patch set.

A complete delivery names the artifact revision and the material it contains. Validation and review state what was checked and on which revision.

For a patch delivery, attach a final manifest to the completion message, for example:

```json
{
  "delivery": {
    "final": true,
    "revision": 1,
    "patchIds": ["patch-001", "patch-002"]
  }
}
```

Pass this object as message `metadata`. Delivery waits report `updatesReceived`, `artifactDeliveryComplete`, and host `delivered` separately. A complete artifact set can be available before a later-turn host wakeup is confirmed. Fetch exact message text and patch content through the explicit read operations; ordinary wait replies contain compact summaries.

Preflight supports `deliveryMode` values `direct`, `read_only`, and `mcp_structured_patch`. Structured-patch mode requires explicit allowed target paths without requiring the author to write those files locally. Direct execution must meet its actual tool and path requirements.

See [MCP collaboration rules](../skills/codex-research-orchestrator/references/mcp-collaboration.md) for the operating protocol, [runtime documentation](../runtimes/agent-bridge/README.md) for commands, and [validation notes](validation-v0.2.md) for the tested scope.
