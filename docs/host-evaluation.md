# Paired host evaluation: real-use protocol, offline preparation and scoring

A compact context projection, even one with perfect metadata recall, is not
evidence of lower billing or better Claude/Codex answers. This workflow makes the
next experiment reproducible without invoking a model or spending tokens. The
operator runs authorized fresh sessions manually and supplies their observed
answers, metadata and usage. SimContext validates the frozen trial slots and
scores objective facts. It cannot certify that a run occurred or that the
observations are authentic. Do not enter invented readings as real observations.

## Starter suite: actual independent Godot C# source

The initial [suite](../examples/csharp-pong-review/host-evaluation-suite.json)
uses the pinned MIT [Godot Multiplayer Pong slice](godot-pong-csharp-review.md),
four actual reviewed C# source blobs and three exact portable context artifacts.
Its four tasks cover exact declaration paths, line spans, the four independent
_Ready overrides, and a method-body question which **requires consulting source**
(the portable index contains no implementation bodies). The reviewed expected
answers were checked against the upstream pinned files, separately from
running a model. Two trials per task give eight pairs / 16 fresh sessions.
This is a narrow first experiment, not proof of general coding quality.

Before running it, prepare the same exact source checkout/slice for both modes,
using the blob IDs in the Godot review. The same four files and their license
should be locally available, under `logic/`. Do not include the rubric or
synthetic examples in the workspace given to the model: keep the suite outside
the test workspace and use fresh sessions without shared task-specific memory.
Both modes get the same source access, tools (apart from SimContext), time/
turn limits, model version and reasoning settings. Candidate additionally
receives the read-only SimContext MCP startup configured with the pinned
manifest/inventory/index; baseline does not see that context. No tool can change
production or send data automatically. Use only a legitimately available host
and its own authorized model entitlement; do not run tests with private code
unless specifically approved.

## Prepare and verify the trial plan

```sh
simcontext --check-host-evaluation-artifacts examples/csharp-pong-review/host-evaluation-suite.json manifest examples/csharp-pong-review/manifest.json inventory examples/csharp-pong-review/inventory.json index examples/csharp-pong-review/index.json
simcontext --prepare-host-evaluation examples/csharp-pong-review/host-evaluation-suite.json new-trials
```

The first command verifies exact file byte hashes for the chosen JSON files.
Only those explicit paths are read, not the source directory. Exit 2 means
artifact mismatch; refuse to run with drifted files until the suite is
re-reviewed. This is identity verification, not proof of the host's actual
loaded config. The second command creates a genuinely new directory with
`trial-plan.json`, empty `receipt-template.json`, and one UTF-8 prompt file per
task. The same prompt bytes/digest are used for baseline and candidate.
Counterbalanced order alternates which mode runs first across task/trial. The plan names a prespecified first smoke pair (first task, trial 1); validate both actual setups and the receipt shape on that pair before spending quota on the full 16 sessions. Do not treat a smoke pair as the complete experiment.
No rubric answers are written to this output; the suite is a private scoring
input for the duration of a trial. The plan is for an operator, not a prompt.
No model, network, provider credential or host configuration is invoked.

For candidate setup, preview the local MCP configuration:
```sh
simcontext --host-config examples/csharp-pong-review/manifest.json --source-navigation examples/csharp-pong-review/inventory.json examples/csharp-pong-review/index.json
```
Select the verified exact package and copied artifacts as local startup inputs,
then follow [host setup](host-setup.md). Confirm tool availability manually.
Baseline must not have SimContext loaded or cached output. Do not give it the
answer key or old handoffs. Use fresh workspaces or restore source unchanged
between runs. Keep identical settings (including permissions, allowed tools,
reasoning effort, time/turn limit); the necessary SimContext-only connector
difference is recorded by mode/context ID. Ignore any automatic memory from
earlier experiments for both modes.

## Record observations, not estimates

Copy `receipt-template.json` to a new receipt file and add one run object
per slot from `trial-plan.json`. The following is a schema illustration with
a fake run ID/placeholder values: substitute exact planned identity fields.
Do not enter the illustrative values as actual observations.

```json
{
  "taskId": "ball-reset",
  "trial": 1,
  "mode": "baseline",
  "promptDigest": "sha256:<exact prompt digest>",
  "sourceRevision": "<exact pinned source revision>",
  "contextId": null,
  "order": 1,
  "runId": "local-unique-run-id",
  "freshSession": true,
  "environment": {
    "host": "local coding host",
    "hostVersion": "observed version",
    "model": "observed exact model",
    "settingsDigest": "sha256:<hash of reviewed nonsecret common settings>"
  },
  "answers": [],
  "connector": { "state": "absent" },
  "sourceRead": "unknown",
  "usage": { "source": "unavailable" },
  "toolCalls": null,
  "elapsedMs": null
}
```

For candidate, use its planned context ID, not null, and exact slot order. A context ID is only a declared setup pin; it is not evidence that the host actually loaded or used the MCP. Check the baseline connector is absent and the candidate exact setup is available before the task.
Include the structured answer array returned by the host: `[{ "key": "...",
"value": "..." }]`. An omitted question is missing; do not auto-complete from
the answer key. Each observed session needs a unique local run ID. A fresh
session is an operator declaration, not an attestation. Record only reviewed,
nonsecret metadata. SettingsDigest represents a stable canonical description of
common nonsecret settings; do not hash API keys or export private configuration.
An unknown model, version or incompatible controls should not be passed off as
matched. If the actual model or settings changed, record that mismatch.

### Availability, use and source verification

Record the minimal redacted observation, not whole prompts, arguments, source
or session logs:

- Baseline: `connector: {"state":"absent"}` only if the operator confirmed
  SimContext is not connected.
- Candidate: `connector: {"state":"available","successfulCalls":[{"tool":"search_source_declarations","count":1}]}`
  only after confirming the exact reviewed SimContext config is available.
  The tool name/count example is illustrative; use the actual successful MCP
  calls observed in local traces. Use an empty array when a complete trace
  confirms no calls, or null if the call trace is unavailable. Do not drop a
  candidate that did not use the offered tool after seeing its answer.
- Broken/unavailable setup: `{"state":"failed","reason":"startup-failed"}`
  (other reason values: missing-server, tool-call-failed, unknown). An
  unconfirmed setup can be `{"state":"unverified"}`; older receipts without
  this field parse as unverified, never silently comparable.
- `sourceRead` is the operator's observation of actual pinned source access:
  observed, not-observed, or unknown. A task explicitly requiring source
  verification (the method-body question) cannot pass on exact strings alone
  if source access was not observed. Keep the redacted local trace privately.
  This is an operator observation, not a verified attestation.

If available and unused, retain the pair in the offered-tool comparison;
its delta cannot be attributed to MCP. Failed or unconfirmed setup is a
separate noncomparable result, not an excluded success. The report separates
used, not used, unknown trace, failed setup, unconfirmed setup and not run.
Check whole-session counter definitions in the exact host; consult [Codex
non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
or [Claude headless usage](https://code.claude.com/docs/en/headless) for
available structured event outputs. Do not pretend these APIs have identical
token semantics or establish subscription quota savings.

Use `usage: {"source":"unavailable"}` when a whole-session host counter is not
available. If the host supplies actual whole-session input/output values, use
`{"source":"host-reported","scope":"whole-session","countingMethod":"<exact host counter definition>","inputTokens":1234,"outputTokens":56}`
with the observed values, or null for an unavailable individual metric.
Do not substitute cl100k_base projections, final-response-only counters,
estimated provider bills or invented zeroes. Count tool calls and elapsed
milliseconds only if whole-session observations are available, otherwise null.
Do not compare unlike counters (e.g. cached token billing vs total input).
Keep raw logs privately if needed for review; they are not imported by this
tool. The CLI cannot automatically verify host-reported metrics.

## Score the paired experiment

```sh
simcontext --evaluate-host-receipts examples/csharp-pong-review/host-evaluation-suite.json your-receipt.json
```

Exit 0 requires every planned pair comparable and every candidate task
correct, with no baseline-to-candidate quality regression. Exit 2 means
incomplete/uncontrolled pairs or a failed candidate gate; the report is still
emitted. Exit 1 rejects malformed, contradictory, duplicate or mismatched
suite/prompt/revision/context/order observations; no score is emitted.

- Rubric is independently reviewed and frozen by digest. Values match
  approved alternatives exactly (Unicode NFC only); duplicate keys and
  unexpected answers cannot conceal failure. The report lists keys, not raw
  answers or expected values. It is objective navigation accuracy, not an
  AI judge or general coding assessment.
- Every pair requires identical host/version/model/settings, declared
  fresh sessions, confirmed absent baseline connector and available candidate connector. A mismatched pair has no measurements or delta. The report
  does not manufacture a full-run token estimate from a missing reading.
- Individual comparable-pair deltas are candidate minus baseline. Aggregates
  are **only quality-preserved comparable pairs**, grouped by exact
  host/version/model/settings and counter definition (input/output separate),
  with used/unused/unknown-trace counts. No causal claim is made for any group.
  Report coverage and failures alongside savings, never just the best pair.
- A complete and correct run with unavailable counters may pass the quality
  gate but cannot prove token savings. A failed answer is not excused by
  lower token usage. The tool reports `verifiedHost:false` and
  `verifiedLive:false`, including on synthetic examples.
- Source-level edits/coding tasks, longer-context workloads, multi-session
  maintenance and actual independent developer pilots are separate future
  evaluations. Do not generalize these four tasks to all coding work.

The bundled test runs use synthetic observation records to validate arithmetic,
wrong-answer rejection, incomplete/mixed-host trials, stale pins, CLI output
and absent counters. They do **not** execute Claude, Codex or any provider.

### Normalize redacted counters before scoring

Use the offline CLI `simcontext --normalize-host-usage redacted-counters.json`
to obtain a compatible `usage` receipt object. This is an explicit reviewed
numeric input format, **not** a parser of proprietary session logs. Freeze
your exact host version and counter definition before the first pair.
Do not feed full transcripts, prompts, API keys or account details.
Retain raw categories privately to make cache accounting auditable.

The common fields are `usageEvidenceVersion: 1`, `hostVersion`,
`completeObservation`, `freshSession`, `noDelegation`, and
`counterSemanticsConfirmed`. All four declarations must be true to
produce comparable counters; unknown scope returns unavailable (exit 2).
The CLI does not attest any of these declarations.

- `format: "claude-message-usage"` accepts only reviewed numeric
  `messages` rows: local unique `id`, `uncachedInput`, `cacheRead`,
  `cacheCreation`, `output`. Include every distinct final message usage
  exactly once, or identical duplicate observations of the same message;
  conflicting duplicates are refused. Do not mix final aggregate and
  per-message data. When the installed host version is confirmed to use
  the documented Anthropic usage semantics, input is the sum of these
  three input categories, not just uncached input.
- `format: "codex-single-turn-usage"` requires
  `completedTurns: 1` and `inputIncludesCached: true`, with
  `reportedInput`, `cachedInput`, `reportedOutput`, `reasoningOutput`
  (nonnegative integers or null when unavailable). Use this only if the
  exact installed host confirms an inclusive input counter for the
  completed whole session. Cached input and reasoning output are
  components, never added again. Inconsistent components or additional
  turns cannot be silently normalized.

Copy only the returned `usage` object to the receipt and keep the
redacted `rawCounters` separately. A new session does not mean a cold
provider prefix cache. Use the same counter definition, version and
settings in both arms; if the counters differ or are ambiguous, use
unavailable and still score answers. No claim about subscription limits,
money, token savings across providers, or actual model execution is made.
See [Anthropic cache usage](https://platform.claude.com/docs/en/build-with-claude/prompt-caching),
[agent usage accounting](https://code.claude.com/docs/en/agent-sdk/cost-tracking),
[Codex non-interactive events](https://learn.chatgpt.com/docs/non-interactive-mode)
and [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching).

### Prepare an isolated local first-pair kit

Once you have the exact reviewed source slice and its applicable license,
prepare both arms with a single offline command:

```sh
simcontext --prepare-host-smoke-kit examples/csharp-pong-review/host-evaluation-suite.json /canonical/pong-slice examples/csharp-pong-review/manifest.json examples/csharp-pong-review/inventory.json examples/csharp-pong-review/index.json /canonical/pong-slice/LICENSE.md /absolute/new-smoke-kit
```

The source must match the pinned manifest, inventory and declaration
index. The command captures only the reviewed ordinary source files, checks
their byte fingerprints, copies identical source bytes and the explicitly
selected license into two separate directories, validates both selections
and the candidate static index using the normal guard, and generates an
operator-only smoke prompt, paired plan, empty receipt and candidate MCP
preview. It does not copy the scoring rubric or unselected source files.
The source is never executed and no host is started or configured.
The license is copied for attribution, not interpreted as a grant of rights.

Keep the operator/context folders outside the host's working root.
For the first arm set the host's working root to `baseline`, disable
SimContext and project memory, provide only the common smoke prompt.
For the second arm set its working root to `candidate`, enable only the
reviewed MCP preview from the operator folder, and use the same prompt.
The tool does not enforce OS sandbox isolation: explicitly verify that
the host cannot read the sibling arm, scoring suite, old receipts or answer
key. Review all paths and settings before launch. If the host cannot
support the required isolation or the exact version/counter scope is
unclear, report that limitation rather than claiming a controlled trial.
Keep the kit local; respect the source license before redistributing.

The first Pong setup was independently exercised on the four exact
upstream Git blobs listed in the [Pong review](godot-pong-csharp-review.md).
Both local arms contained only `logic/` and `LICENSE.txt`; the candidate
preview connected through the official MCP stdio client, which returned
`Ball.ResetBall` in `logic/Ball.cs` at physical lines 90–96. This is a
setup/connector acceptance check, not a baseline/candidate model trial.
