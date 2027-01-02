# Independent developer pilot

SimContext is designed to help a developer give an AI coding agent the
right project context repeatedly without making unbounded source scanning
or stale notes the default. A useful pilot is a reproducible result on
your own authorized project, not a star count or a promised subscription saving.

## 1. Establish the installation baseline

Use an exact [verified CI package](verified-package.md) or a reviewed
checkout. Record the version, Git commit, OS and Node version.

```sh
npx --no-install simcontext --quickstart-arena arena-demo
```

The [Arena guide](../examples/arena-quickstart/README.md) explains the
portable outputs. Record the time to first usable local context, any
manual fixes, and whether the base mode works without optional parsers.
You can inspect Studio and the standalone Obsidian graph without a model.
The existing MCP preview must be explicitly reviewed and manually installed
in your chosen host. No access to a host account is required for this step.

## 2. Select a small, authorized project slice

Pick a task with a known dependency chain. For example:
- a scene that depends on a configuration and a server-side rule;
- a C# script and a reviewed scene/prefab reference;
- a backend handler and its SDK contract.

Use only files and data you are authorized to handle. Do not copy project
secrets, customer records, private chat transcripts, imported proprietary
assets or unnecessary player data. Explicit metadata and file selection
are intentional product boundaries, not inconveniences to bypass.
Use approved [adapters](adapters.md), [source inventories](source-inventory.md)
and [workspace preparation](workspace-bundle.md). Engine native support
depends on the engine and exact verification scope in VERIFICATION.md.

Record expected relevant qualified IDs, prerequisite IDs and excluded
decoys before testing. Review the actual graph rather than assuming it was
discovered by the tool.

## 3. Verify freshness and memory behavior

Prepare the selected workspace, capture short reviewed decision notes and
run a task memory export or query the guarded MCP session. Verify:
- Expected required IDs and notes are present within the chosen bounded context.
- Unrelated notes are absent.
- After a disposable, intentional edit to one selected prerequisite, the old
  guard refuses; after an explicit current inventory refresh, affected notes
  are withheld while independent notes are still available.
- Explicitly reviewed replacements or removals produce a new handoff, leaving
  the original artifact unchanged.
- A restored input produces the corresponding expected context.

Record exact artifact IDs and observed pass/fail. These are local,
repeatable correctness checks, not evidence of model quality.

## 4. Optional: compare real model-backed developer sessions

If you already have an authorized local MCP-compatible host, use the
[paired host evaluation protocol](host-evaluation.md). Do not buy a new
subscription, connect a private project or grant new permissions just for
this pilot unless you choose to.

Choose at least two concrete known-answer tasks and create independent
rubrics before running. For each, compare ordinary workflow versus the
reviewed SimContext workflow with the same model/version, settings,
project revision and exact task prompt. Use separate fresh sessions;
counterbalance task order, document connector availability and actual use,
and keep access to necessary source comparable. A reviewer scores exact
evidence and correctness independently of token counters.

Record comparable observed whole-session input/output counters, time,
manual corrections, and actual source-read behavior only when available.
Label unavailable counters as unavailable. The local cl100k_base
serialization figures from SimContext are not actual Claude, Codex or
other provider token usage. Do not imply savings without paired evidence
and no unacceptable quality loss.

## 5. Share a useful result

If you want to report feedback, use a minimal public/redacted example with
a build pin and reproduction steps. Prefer a clear problem statement:
what saved time, which task failed, what setup was difficult, and what
you would need to keep using the tool. Do not include private paths,
raw source fingerprints, private notes or host configuration. Sensitive
security reports follow [SECURITY.md](../SECURITY.md).

A meaningful early pilot result is one independent project where the
operator can prepare a reviewed slice, retrieve expected task context,
observe safe stale-data handling, and report whether they would use it
again. It is not necessary to use a paid model to validate the local SDK.
