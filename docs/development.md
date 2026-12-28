# Developing pi-agentlet

Work from a checkout on Linux with Node.js 24+. Read the [contributor instructions](../AGENTS.md), [functional specification](functional-spec.md) and [architecture](architecture.md) before changing behavior.

## Local loading

```sh
pi -e ./index.ts
```

Pi loads TypeScript directly. To reuse a checkout across sessions, run `pi install /absolute/path/to/pi-agentlet` instead. Load only one copy. A local installation references the checkout; reload or restart after edits and update the configured path if you move the checkout. Pi's startup label follows the directory name.

## Automated checks

```sh
npm test
npm run typecheck
npm run check
```

`npm test` uses fixture subprocesses and host mocks without network, credentials or a global pi installation. `npm run check` runs the tests and type checking together. See the [acceptance checklist](functional-spec.md#acceptance).

Type checking needs TypeScript, Node types and the pi peer dependencies. To reuse an existing toolchain instead of local dependencies, set these variables before running the commands:

```sh
export PI_AGENTLET_TYPESCRIPT=/absolute/path/to/typescript/lib/typescript.js
export PI_AGENTLET_HOST=/absolute/path/to/@earendil-works/pi-coding-agent
```

The resolver supports nested and hoisted host dependencies. Do not install software, update pi or invoke paid providers implicitly.

## Offline host checks

Use an existing Node installation of pi. Set `PI_AGENTLET_HOST` to its package directory as above. Run either check for one CLI layout or both for a compatibility review:

```sh
for layout in dist/bundle/cli.js dist/cli.js; do
  PI_AGENTLET_CLI="$PI_AGENTLET_HOST/$layout" node scripts/smoke.mjs
  PI_AGENTLET_CLI="$PI_AGENTLET_HOST/$layout" python3 scripts/smoke-pty.py
done
```

Both scripts use temporary HOME, project and configuration directories, a deterministic provider and local stdio MCP. No normal user resources, remote services or paid models are needed. Both use the extension's version policy.

- Headless (`scripts/smoke.mjs`): checks JSON output, isolated conversations, configuration and trust, inherited tool policy, usage, final-answer validation, timeout, cancellation and cleanup. The `agent-dir` profile runs only on pi 1.7.0+, where that option exists.
- PTY (`scripts/smoke-pty.py`): requires Python 3 with Linux PTY support. Exercises completion and cancellation in regular and fullscreen modes, expansion, resize, Escape, settlement, reload, new session, quit and process cleanup. This is behavioral coverage, not a test of physical terminals or scrollback.

See [compatibility evidence](compatibility.md#validation) for the exact releases tested.

## Manual interactive checks

Use the configured provider and resources **only with authorization**.

1. Load the extension and run the [read-only example](../README.md#use-it). Check compact and expanded views, narrow widths, aggregate fallback and animation cleanup. Make the expanded block taller than the terminal and check scrollback and flicker in both TUI modes.
2. Delegate six tasks and press Escape with five running and one queued. Check for surviving children or progress after cancellation.
3. Repeat with explicit extensions, skills, tool exclusions and temporary project trust. Check CLI policy, not catalog equality. Confirm unsupported non-tool configuration fails explicitly.
4. Exercise `/reload`, `/new`, `/resume`, `/fork` and quit. Check that each transition leaves no child processes or progress callbacks.

## Compatibility reviews

The checkout's `/pi-compat` prompt (`.pi/prompts/pi-compat.md`) **authorizes repository changes**, including compatibility fixes, regression tests, validation scripts and documentation. It is not a read-only check. For verification alone, use the commands above.

Keep exact versions, layouts, outcomes and limitations in [compatibility](compatibility.md). Update the README's latest tested version only after successful real-host checks. Keep the minimum-version policy separate from test evidence.
