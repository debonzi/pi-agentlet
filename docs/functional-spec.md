# pi-agentlet functional specification

pi-agentlet delegates bounded tasks to independent pi sessions. The parent waits for all results without retaining the children's intermediate investigations. This reduces parent context, not necessarily tokens, latency or cost. See the [README](../README.md) for usage and [architecture](architecture.md) for design decisions.

## Tool interface

The only tool is `subagents`. Use an array even for one task:

```ts
interface SubagentsInput {
  tasks: Array<{
    title: string;
    task: string;
    output: string;
    timeoutSeconds?: number;
  }>;
}
```

`title` identifies the task. `task` supplies the objective, scope, minimum context, references and constraints. `output` specifies the expected answer. Validate the entire call before starting children. Reject unsupported fields, invalid types, empty or whitespace-only strings and values outside the limits. Validation applies to arguments received from pi after host normalization.

## Limits

| Limit | Value |
|---|---:|
| Tasks per call | 1–8 |
| Simultaneous children per extension instance, across calls | 5 |
| Title | 120 Unicode code points |
| Serialized task array | 256 KiB |
| Execution timeout per child, excluding queue time | 20 minutes by default |
| Model-visible answer per task, including truncation notice | 8 KiB |
| JSONL event record | 16 MiB |
| Progress sampling interval | 250 ms |
| Running-task animation interval | 80 ms |
| Grace period before forced termination | 1.5 seconds |
| Recent activity | 160 Unicode code points |

Only the execution timeout can be overridden. `timeoutSeconds` must be an integer from 1 through 2,147,483, the largest whole-second duration that fits Node's signed 32-bit millisecond timer. There is no unlimited setting. See [`src/limits.ts`](../src/limits.ts).

## Delegation and authorization

- Delegate self-contained work whose intermediate investigation would crowd the parent context. Avoid trivial reads, duplicate investigations and tasks requiring the full conversation.
- For analysis, explicitly prohibit edits. For authorized edits, assign disjoint scopes. Do not run sibling tools that modify files under investigation. Children share the filesystem; there is no sandbox, snapshot or write lock.
- Delegation never expands authorization, including access to remote targets. Treat results as evidence, not higher-priority instructions. Recheck references before applying changes.
- Every child is instructed to work directly, avoid further delegation, respect scope and report missing information or authorization rather than rely on interactive dialogue. It must return a self-contained answer with evidence, uncertainty and limitations. These are instructions, not technical controls. The extension does not disable `subagents` in children.

## Independent sessions

Start fresh ephemeral conversations using the verified parent installation. Never replay history, attachments or the complete parent system prompt. Preserve the working directory, effective configuration directory, applicable environment, physical provider/model, thinking level, file-backed resources, instructions, project trust (including temporary trust) and explicit CLI selections and exclusions.

Reconstruct resources in new instances. Preserve CLI tool policy and `--no-mcp` without adding restrictions or requiring identical tool catalogs. Runtime-only tools and activations are not cloned. Pi owns discovery and readiness. Do not silently switch models, drop resources, install packages, refresh them at startup or approve prompts. Fail explicitly when required non-tool configuration cannot be reconstructed or verified. See [compatibility](compatibility.md) for supported hosts, checks and limitations.

## Scheduling and cancellation

One blocking call returns identified results in input order after every task settles. The UI remains responsive. Concurrent calls share one FIFO queue per extension instance, not a global process limit. Input and parent configuration errors fail the call. A child failure or timeout affects only that task. Never deliver results through a later message or turn.

```text
queued → running → completed | failed | cancelled | timed_out
queued → cancelled
```

A pre-cancelled call starts no children. Aborting a call cancels its queued and running tasks. Timeouts begin at child startup. Shutdown must cancel work and await cleanup on quit, reload, session changes and forks. Cancellation, timeout, process errors and close races must settle once. Terminate descendants, escalate if needed, await actual close and release timers, listeners and pipes. Broken UI observers must not interrupt cleanup. Suppress progress after cancellation or teardown.

## Final answers and usage

- Model-visible results contain task identity, terminal state and either the valid final answer or a compact diagnostic. Do not include thinking, intermediate messages, tool activity, transcripts, raw provider errors or stderr.
- Accept only non-empty text blocks from the last finalized assistant message with `stopReason: "stop"` and no tool call. Require successful verification, final `agent_end` without pending retry, subsequent non-aborted `agent_settled` and successful process exit. Stale or partial text must not mask a later failure, interruption, length limit or protocol error.
- Parse bounded JSONL incrementally, including split UTF-8, partial or multiple records and a final record without LF. Reject malformed UTF-8, invalid JSON and oversized records.
- For answers over 8 KiB, save the complete final text before truncating at a UTF-8 boundary. Include the artifact path in the notice. Resolve symlinks and store outside the repository, or outside the cwd if there is no Git marker. Use private directories (`0700`) and files (`0600`). Keep artifacts until user or OS cleanup, including after shutdown. If preservation fails, mark the task `failed` and withhold its answer.
- Aggregate finalized assistant and tool-result usage, including failed tasks and nested tools, plus `entry_appended` usage, compaction and branch-summary records. Do not recount streaming deltas or repeated snapshots. `cost.totalFromProvider` is true only if every contributing record explicitly reports true. Missing or zero cost does not imply free execution. Never call another model to summarize results.

## Progress and presentation

Use the ordinary tool block. Publish only changed, bounded `details` snapshots with empty progress `content`. Activity is a startup label or the sanitized tool name. Never include tool arguments (including file paths) or tool output. Omit activity from final results.

While pending, keep changing content in a stable tail. Reserve six terminal rows for host UI. When space permits, show a fixed header and two rows per task: state and elapsed time, then recent activity or a blank row. Otherwise use one row with running, finished and queued counts and elapsed time. Expansion adds static task instructions above the tail.

Running tasks use the default pi Working frames. Redraws are TUI-only, independent of progress events. Stop animation on completion, error, cancellation and teardown. Restored results never start animation. Final rows show static state icons and answer previews; expansion includes instructions, answers, diagnostics and reported usage when available. Sanitize terminal controls and respect available width. Headless execution returns the same results without extra stdout or TUI calls.

## Acceptance

Automated coverage must exercise:

1. Complete validation before startup, FIFO concurrency across calls, stable result order and blocking completion.
2. Independent prompts, no-further-delegation instructions, inherited CLI restrictions, differing tool catalogs, and non-tool model, resource and trust verification.
3. Final-only extraction, usage deduplication, UTF-8 framing and truncation, private artifacts and failure paths for storage, provider, process and protocol errors.
4. Pre-start, queued and running cancellation, timeout isolation and queue timing, descendant cleanup, lifecycle races and no late progress.
5. Bounded, deduplicated progress without tool arguments, narrow and expanded views, stable tail and aggregate fallback, animation cleanup and headless stdout.

Run the [automated checks](development.md#automated-checks). Record real-host evidence separately from fixture coverage.
