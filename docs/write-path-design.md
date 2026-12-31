# Write-path design (not implemented)

Status: design only. No write tools exist in the current release. Do not implement until a security review accepts the model below.

## Goal

Allow an AI agent to propose changes to a project (add a resource, edit a config value, reorder dependencies) without giving it a shell or unrestricted filesystem access.

## Principles

1. **Preview first.** Every mutation returns a diff or structured change set. Nothing is written until a separate confirm step.
2. **Explicit scope.** The adapter declares which fields are writable. Everything else is rejected.
3. **Confirmation.** Confirm is a distinct tool call with a change-set id. No implicit apply.
4. **Rollback.** Each applied change set stores the previous values. Rollback restores them.
5. **No shell.** Writes go through the adapter API, never through `child_process` or arbitrary file paths supplied by the model.
6. **Audit.** Every preview / confirm / rollback is logged with timestamp, change-set id, and a hash of the before/after snapshot.

## Proposed tools (future)

| Tool | Effect |
|------|--------|
| `preview_change` | Validate a proposed edit against the manifest schema and policy. Return diff + changeSetId. No write. |
| `confirm_change` | Apply a previously previewed change set. Requires the id from preview. |
| `rollback_change` | Restore the snapshot from before a confirmed change. |

## What stays read-only by default

- Current seven tools + `get_adaptive_context` remain read-only.
- Write tools are opt-in per adapter and disabled unless the host config explicitly enables them.
- Demo and local-manifest adapters stay read-only until a reviewed writable adapter exists.

## Open questions

- Where is the change log stored (local file next to the manifest, or in-memory only)?
- How long do unconfirmed previews live?
- Should confirm require a human in the loop outside the model (e.g. CLI prompt) for the first versions?

## Non-goals for the first implementation

- Arbitrary code execution
- Recursive project rewriting
- Network calls
- Bypassing the manifest schema
