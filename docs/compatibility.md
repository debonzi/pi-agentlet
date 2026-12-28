# pi-agentlet compatibility

## Version policy

pi-agentlet requires Linux, Node.js 24+ and stable `@earendil-works/pi-coding-agent` **1.5.0 or newer**. Build metadata is accepted; prereleases and invalid versions are rejected. There is no upper version gate. The child must report the parent's exact version and pass configuration verification, even on an untested release.

**Latest integration-tested pi: 1.12.0.** Admission is not evidence of compatibility. See the [validation matrix](#validation) for exact releases and the [development guide](development.md) for commands.

## Host APIs

| Integration | Contract used by pi-agentlet |
|---|---|
| Tool registration | `registerTool` receives the schema, `promptSnippet` and `promptGuidelines`. Pi can normalize arguments before `execute`; the extension validates the resulting values. Invocation errors are thrown. Child failures are task results. |
| Session configuration | `before_agent_start.systemPromptOptions` supplies structured inputs for user and custom-message starts. Neither the original user prompt nor a command-only API is needed. `ctx.model`, `ctx.thinkingLevel` (or `pi.getThinkingLevel()`), `ctx.isProjectTrusted()`, `getAgentDir()`, `parseArgs()` and `VERSION` supply the rest of the observable configuration. |
| Verification | `agent_start` checks the child's configuration before model work, including for custom providers that omit HTTP hooks. `before_provider_request` rechecks the model when emitted. |
| JSON output | `message_end` supplies finalized text and message usage. `entry_appended` supplies ancillary usage. Streaming deltas are incomplete; `turn_end` and `agent_end` can repeat messages. A zero exit status is possible after a length limit or provider error. Require final `agent_end` without a pending retry, then `agent_settled.aborted === false`. |
| Lifecycle | `session_shutdown` awaits cleanup on quit, reload and session changes, including forks. `session_start` resets instance state. The host may display its own abort error instead of the cancelled task rows. |
| Tool UI | `onUpdate` publishes metadata. `renderCall` and `renderResult` use public theme and width helpers. `ToolRenderContext.toolCallId` associates the row with its live execution; `invalidate()` requests a redraw. The host does not supply the TUI instance required by its Loader or a row-disposal callback. |

## Configuration and limitations

### Launch and trust

- Resolve launcher symlinks and reuse the installed CLI, never a PATH fallback. The package must be named `@earendil-works/pi-coding-agent`. Accept `dist/cli.js` or `dist/bundle/cli.js`; the latter must match `bin.pi`. A native executable named `pi` is recognized but untested. Inline SDK hosts and unrecognized wrappers are unsupported.
- Each child runs with `--print --mode json --no-session`, the parent's cwd and the effective configuration directory in `PI_CODING_AGENT_DIR`. Replay temporary or saved trust with `--approve` or `--no-approve` without writing an approval. Do not infer trust from `trust.json` alone.
- Preserve the environment except for parent session identifiers and model-selection overrides. Pin the resolved physical provider, model and thinking level. Reject virtual models, `--api-key` overrides and forced in-memory system prompts (including empty strings). Use provider environment variables or pi's credential store instead of a CLI key.
- `--offline` and `PI_OFFLINE=1` prevent automatic package installation and refresh, not provider requests, MCP connections or extension side effects. Interactive extensions may not work. Keep settings and resource files stable during delegation.

### What is verified

[`src/resources.ts`](../src/resources.ts) reconstructs CLI selections and exclusions, including `builtin:` identifiers. [`src/verify-child.ts`](../src/verify-child.ts) compares cwd, trust, thinking, resolved model data, provider registration, skills, context files and custom/appended prompt inputs. Provider checks cover legacy registration configuration (including function source) and native registration presence, not closed-over state or the actual transport. Configuration hashes are compared without printing credentials.

Pi does not expose a complete live resource loader, settings snapshot, SDK factory options or extension state to tools. File-backed extensions run again. Verification cannot prove equality of arbitrary closures, authentication overrides or per-turn prompt changes. Supply conversation-only constraints in the task.

### Tool availability

Replay `--tools` (including additive entries), `--exclude-tools`, `--no-tools`, `--no-builtin-tools` and `--no-mcp`. Do not inspect `getAllTools()` or `getActiveTools()` to establish equivalence. Tool schemas, exposure, runtime registrations and activations can differ. A fresh child may still be connecting to MCP while its parent is ready. Pi owns discovery and readiness; delegation adds no barrier or restrictions.

## Validation

Recorded offline checks used Linux, Node 24.16.0, TypeScript 5.9.3 and Python 3.13.0. Each release was checked with both `dist/bundle/cli.js` and `dist/cli.js`. PTY checks cover regular and fullscreen modes, completion and cancellation, on both layouts.

| Exact pi release | Typecheck | Headless per layout | PTY | Review |
|---|---|---|---|---|
| 1.12.0 | Passed | 18 profiles passed | 8 combinations passed | 2026-12-28 |
| 1.10.0 | Passed | 18 profiles passed | 8 combinations passed | 2026-12-28 |
| 1.6.0 | Passed | 17 profiles passed | 8 combinations passed | 2026-11-23 |
| 1.5.2 | Passed | 17 profiles passed | 8 combinations passed | Headless/typecheck 2026-11-23; PTY 2026-11-16 |

These results describe the revisions tested on those dates. No other release, including 1.5.0 or 1.5.1, has integration evidence in this support range. Fixtures check admission independently of real-host compatibility.

The checks use isolated configuration, deterministic providers, synthetic billing data and local stdio MCP. They do not certify real provider transports, OAuth persistence during forced shutdown, HTTP or stateless MCP, cached package refresh, live resume/fork, physical terminal behavior, native binaries, Bun or other operating systems.

## Integration findings through 1.12.0

- **Configuration directory:** Since [pi 1.7.0](https://github.com/earendil-works/pi/blob/v1.7.0/packages/coding-agent/src/cli/agent-dir-arg.ts), pi consumes `--agent-dir <dir>` before `parseArgs()`. Parsing it again can misinterpret a relative `@config` as an input file. `parentCliArgs()` removes the consumed form before `--` on these hosts. Preserve `--agent-dir=value` as an extension flag and retain older hosts' flag handling. The `agent-dir` profile checks precedence over the environment and verifies context in parent and children. `Args.resumeFlags` is not replayed.
- **Usage:** `appendUsage()` records from pi 1.8.0 use the existing `entry_appended` usage path. Do not append the totals again. Fixture tests cover ancillary entries; the host smoke covers nested usage and billing provenance, not a direct extension call to `appendUsage()`.
- **MCP and tools:** Changes to codemode readiness and pending namespaces do not require a catalog check. Delayed local MCP, `--no-mcp`, differing child tools, additive selections and cleanup passed on 1.10.0 and 1.12.0.
- **Model and lifecycle:** Provider collisions, literal model IDs, slash-containing provider IDs, forced prompts, virtual models and saved trust denial were exercised. The [1.12.0 release](https://github.com/earendil-works/pi/releases/tag/v1.12.0) retained public row invalidation and the default ten-frame, 80 ms Working animation. PTY checks covered expansion, resize, Escape, settlement, reload, new session and quit.
