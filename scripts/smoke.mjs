import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { supportsPiVersion } from "../src/resources.ts";

// Explicit opt-in: a real local pi CLI, isolated configuration, and deterministic offline fixtures.
const cli = process.env.PI_AGENTLET_CLI;
if (!cli) throw new Error("Set PI_AGENTLET_CLI to the installed pi dist/bundle/cli.js or dist/cli.js (Node installation).");
const root = await mkdtemp(join(tmpdir(), "pi-agentlet-smoke-"));
const repo = fileURLToPath(new URL("../", import.meta.url));
const fixture = name => join(repo, "tests/fixtures", name);
try {
  const cwd = join(root, "project"), config = join(cwd, "@config"), skill = join(root, "skill");
  const pids = join(root, "mcp-pids"), piPids = join(root, "pi-pids");
  await mkdir(join(cwd, ".pi"), { recursive: true });
  await mkdir(config); await mkdir(skill); await mkdir(pids); await mkdir(piPids);
  await writeFile(join(config, "settings.json"), JSON.stringify({ enableInstallTelemetry: false, cacheWarming: "off" }));
  await writeFile(join(cwd, "AGENTS.md"), "Do not modify project files.\n");
  await writeFile(join(skill, "SKILL.md"), "---\nname: smoke-review\ndescription: Review local fixtures\n---\nOnly inspect supplied fixtures.\n");
  const hostRoot = dirname(cli).endsWith("/bundle") ? resolve(dirname(cli), "../..") : resolve(dirname(cli), "..");
  const { version } = JSON.parse(await readFile(join(hostRoot, "package.json"), "utf8"));
  assert.ok(supportsPiVersion(version), `Unsupported pi version: ${version}.`);
  const [major, minor] = version.split(".").map(Number);
  const run = async (profile, { tools = false, mcp = false } = {}) => {
    const agentDir = profile === "agent-dir";
    if (agentDir) {
      // Pi accepts a relative --agent-dir beginning with @, not an @file argument.
      await writeFile(join(config, "AGENTS.md"), "AGENT_DIR_FIXTURE_CONTEXT\n");
    }
    if (profile === "saved-denial") {
      // Only AGENTS.md remains: saved denial must win even without trust-gated resources.
      await rm(join(cwd, ".pi"), { recursive: true, force: true });
      await writeFile(join(config, "trust.json"), JSON.stringify({ [cwd]: false }));
    } else {
      await mkdir(join(cwd, ".pi"), { recursive: true });
      await writeFile(join(cwd, ".pi/settings.json"), JSON.stringify({ defaultTools: ["read", ...(tools ? ["codemode"] : [])] }));
    }
    await writeFile(join(config, "mcp.json"), JSON.stringify({ mcpServers: mcp ? {
      offline: { command: process.execPath, args: [fixture("offline-mcp.mjs"), "--delay-ms", "300"], exposure: "codemode" },
    } : {} }));
    const modelSelection = profile === "model-selection" || profile === "provider-slash";
    const args = [resolve(cli), "--offline", "--mode", "json", "--print", "--no-session",
      ...(agentDir ? ["--agent-dir", "@config", "--agent-dir=fixture-extension-value"] : []),
      ...(profile === "saved-denial" ? [] : ["--approve"]),
      "--no-extensions", "-e", fixture("offline-provider.ts"), "-e", repo,
      "--no-skills", "--skill", skill, "--exclude-tools", "write,edit,bash",
      "--provider", profile === "provider-slash" ? "agentlet/fixture" : "agentlet-fixture", "--model", profile === "virtual" ? "virtual-fixture"
        : modelSelection ? "agentlet-decoy/fixture:high" : "fixture",
      "--thinking", modelSelection ? "high" : "off", "--agentlet-smoke-profile", profile];
    if (tools) args.push("-e", "builtin:codemode", "-e", "builtin:tool-search", "-e", fixture("offline-tools.ts"));
    if (mcp) args.push("-e", "builtin:mcp");
    if (profile === "no-mcp") args.push("--no-mcp");
    if (profile === "tool-deltas") args.push("--tools", "+tool_search,-read,-write,-edit,-bash");
    if (profile === "virtual") args.push("-e", fixture("offline-virtual.ts"));
    const child = spawn(process.execPath, args, {
      cwd, env: { PATH: process.env.PATH, HOME: root, PI_CODING_AGENT_DIR: agentDir ? join(root, "unused-config") : config,
        PI_OFFLINE: "1", PI_TELEMETRY: "0",
        PI_AGENTLET_SMOKE_MCP_PIDS: pids, PI_AGENTLET_SMOKE_PI_PIDS: piPids }, stdio: ["pipe", "pipe", "pipe"], shell: false,
    });
    let stdout = "", stderr = "", cancelled = false;
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.stdin.end(profile === "custom-start" ? "/agentlet-smoke-custom" : "PARENT_PRIVATE_MARKER: run the offline delegation fixture.");
    let force;
    const stop = () => {
      child.kill("SIGTERM");
      force ??= setTimeout(() => child.kill("SIGKILL"), 5000);
    };
    const timer = setTimeout(stop, 60000);
    const poll = profile === "cancel" ? setInterval(() => {
      // Parent plus five active child MCP servers; the sixth delegated task is still queued.
      if (!cancelled && readdirSync(pids).length >= 6 && stdout.includes('"state":"queued"')) { cancelled = true; stop(); }
    }, 100) : undefined;
    try {
      const code = await new Promise((resolve, reject) => { child.on("close", resolve); child.on("error", reject); });
      assert.equal(code, profile === "cancel" ? 143 : 0, stderr);
      const events = stdout.trim().split("\n").map(line => JSON.parse(line));
      assert.ok(!stdout.includes("CHILD_PRIVATE_THINKING"));
      if (profile === "cancel") assert.ok(cancelled, "Cancellation must occur with live children and a queued task.");
      else {
        assert.ok(events.some(event => event.type === "agent_settled" && event.aborted === false), "Parent run must settle normally.");
        const finals = events.filter(event => event.type === "message_end" && event.message.role === "assistant");
        assert.equal(finals.at(-1)?.message.content[0]?.text, "SMOKE_OK", JSON.stringify(finals.at(-1)) + "\n" + stderr);
        if (profile === "codemode" || profile === "tool-differences") {
          const result = events.find(event => event.type === "message_end" && event.message.role === "toolResult" && event.message.toolName === "subagents");
          assert.equal(result.message.usage.totalTokens, 30); // Three children: two responses (4) plus nested tools (6).
          assert.equal(result.message.usage.cost.totalFromProvider, false);
        }
        if (profile === "billed-cost") {
          const result = events.find(event => event.type === "message_end" && event.message.role === "toolResult" && event.message.toolName === "subagents");
          // Synthetic billing data only; the provider never makes network calls.
          assert.equal(result.message.usage.totalTokens, 6);
          assert.equal(result.message.usage.cost.total, 0.75);
          assert.equal(result.message.usage.cost.totalFromProvider, true);
          assert.ok(result.message.details.tasks.every(task => task.usage.cost.totalFromProvider === true && task.usage.cost.total === 0.25));
        }
        if (profile === "forced-prompt") {
          const result = events.find(event => event.type === "message_end" && event.message.role === "toolResult" && event.message.toolName === "subagents");
          assert.equal(result.message.details.tasks.length, 3);
          assert.ok(result.message.details.tasks.every(task => task.state === "failed" && task.answer === undefined && task.usage === undefined
            && task.diagnostic === "Resource incompatibility: child configuration differs from the parent. No fallback was used."));
        }
        if (profile === "saved-denial") {
          assert.deepEqual(JSON.parse(await readFile(join(config, "trust.json"), "utf8")), { [cwd]: false });
        }
      }
      const servers = await readdir(pids), sessions = await readdir(piPids);
      assert.equal(servers.length, profile === "no-mcp" || !mcp ? 0 : profile === "cancel" ? 6 : 4);
      assert.equal(sessions.length, profile === "virtual" ? 1 : profile === "cancel" ? 6 : 4);
      for (const pid of [...servers, ...sessions]) {
        await assert.rejects(readFile(`/proc/${pid}/cmdline`), { code: "ENOENT" }, `Fixture process ${pid} survived teardown.`);
      }
      console.log(`Real pi ${version} offline smoke passed: ${profile}.`);
    } finally {
      clearTimeout(timer); clearTimeout(force); clearInterval(poll);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
        await new Promise(resolve => child.once("close", resolve));
      }
      // On assertion failures, clean up only the identifiable fixture processes from this run.
      for (const [directory, script] of [[pids, "offline-mcp.mjs"], [piPids, "offline-provider.ts"]]) {
        for (const pid of await readdir(directory)) {
          try {
            const command = await readFile(`/proc/${pid}/cmdline`, "utf8");
            if (command.split("\0").includes(fixture(script))) process.kill(Number(pid), "SIGKILL");
          } catch { /* Already reaped. */ }
          await rm(join(directory, pid));
        }
      }
    }
  };
  await run("basic");
  await run("model-selection");
  await run("provider-slash");
  await run("billed-cost");
  await run("forced-prompt");
  await run("timeout");
  await run("codemode", { tools: true });
  await run("tool-differences", { tools: true });
  await run("virtual");
  await run("mcp", { tools: true, mcp: true });
  await run("cancel", { tools: true, mcp: true });
  await run("no-mcp", { mcp: true });
  await run("tool-deltas", { tools: true });
  await run("custom-start");
  await run("length");
  await run("settled-abort");
  await run("saved-denial");
  // This host option was introduced in 1.7.0; the original profiles run on every supported host.
  if (major > 1 || minor >= 7) await run("agent-dir");
} finally { await rm(root, { recursive: true, force: true }); }
