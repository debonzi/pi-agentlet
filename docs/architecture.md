# pi-agentlet architecture

The [functional specification](functional-spec.md) defines observable behavior. [Compatibility](compatibility.md) explains which host APIs and versions support it.

## Execution path

| Stage | Owner |
|---|---|
| Register the tool, capture prompt options and handle session lifecycle | Root `index.ts` re-exports `src/index.ts` |
| Validate all tasks, share the FIFO queue, publish progress and assemble ordered outcomes | `src/manager.ts` |
| Resolve the executable and reconstruct the invocation | `src/resources.ts` |
| Supply parent guidelines and the independent task prompt | `src/prompt.ts` |
| Start the child, enforce timeout and await close | `src/runner.ts`, `src/process-tree.ts` |
| Verify effective child configuration | `src/verify-child.ts` |
| Frame JSONL, identify the final answer and accumulate usage | `src/protocol.ts`, `src/usage.ts` |
| Cap answers, save artifacts and format the final result | `src/results.ts` |
| Render the tool block and own its animation | `src/ui.ts` |
| Shared limits, text handling and types | `src/limits.ts`, `src/text.ts`, `src/types.ts` |

## Scheduling and ownership

One tool call owns its tasks until all settle. The parent model waits without blocking the event loop or creating a later conversation turn. The manager belongs to the extension instance so concurrent calls cannot each consume a separate process budget. Queue entries point to result slots in input order; completion order does not determine output order.

Each call has an abort controller. Cancellation removes its queued entries and signals its running children. Timeouts belong to individual runners and start at launch, so waiting in the queue costs no execution time. Session shutdown stops animation, closes the queue, aborts calls and awaits cleanup. A new session gets a new manager.

## Independent processes

A new CLI process gives each task a fresh conversation and extension instances without embedding a second pi runtime. The runner uses `spawn` with `shell: false`. Its pipes have distinct roles:

| Descriptor | Contents |
|---|---|
| 0 | Child instructions and the task as JSON data, never shell interpolation |
| 1 | Pi JSONL events |
| 2 | Drained and discarded; logs can contain credentials |
| 3 | Expected non-tool configuration and hashes sent to the verifier |
| 4 | Verification acknowledgement or failure, separate from model output |

The adapter reconstructs the invocation from effective configuration and selected CLI options. Replaying all of `process.argv` could copy prompts, attachments or continuation flags. Comparing complete tool catalogs would reject valid fresh sessions while MCP connects. Instead, replay the parent's tool policy and verify the observable non-tool configuration. The [adapter boundaries](compatibility.md#configuration-and-limitations) distinguish these guarantees from a runtime snapshot.

The child prompt prohibits further delegation. Disabling tools would change the inherited policy. Neither this instruction nor disjoint edit scopes provide OS-level isolation.

## Completion and cleanup

The JSONL decoder bounds records before parsing, handles split UTF-8 and retains only the current answer candidate, usage and compact status. A new run, retry or assistant response invalidates stale text. The runner combines final settlement, verification and process exit; no single event establishes success. Usage is counted at its source, not from repeated completion snapshots.

Pi tools can launch detached process groups. The runner tracks descendants through Linux `/proc` in addition to signaling the child's group. It checks process start times before signaling to reduce PID reuse risk. Cancellation and failure initiate SIGTERM, then SIGKILL after the grace period. `proc.killed` only means a signal was sent: the runner waits for `close` and escalation before settling. Normal completion also cleans up known descendants. This cannot contain deliberate daemonization.

Oversized answers are stored separately from execution resources so teardown cannot invalidate returned paths. The manager withholds an oversized answer if preservation fails rather than returning an unrecoverable fragment.

## Tool-local UI

Progress snapshots contain only changing presentation metadata. The manager suppresses duplicates; animation invalidates a rendered row without generating model-visible events. A live TUI call owns the clock because pi neither supplies the native Loader's TUI instance nor disposes replaced rows. Abort, execution cleanup and session teardown stop it.

In regular-screen mode, changing a line above the viewport can clear scrollback. Static instructions therefore precede a height-bounded progress tail. `process.stdout.rows` approximates available space: the renderer cannot detect unrelated UI pushing the block off-screen. The [presentation contract](functional-spec.md#progress-and-presentation) defines the fallback.
