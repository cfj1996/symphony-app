# symphony-app Board-Driven Multi-Agent Platform Design

## Context

`D:\User\symphony-app` is the product layer for a local multi-agent engineering platform. `D:\User\symphony` is only a reference implementation and behavior/specification source. This design does not require changing `D:\User\symphony` and does not make it a runtime dependency.

The first product goal is a terminal/control-console MVP that pulls tasks from a collaboration board, resolves related projects and knowledge, runs a configurable multi-agent workflow, executes Codex locally inside an isolated workspace, and reports results back to the board.

## Decisions

- Development scope: only modify `D:\User\symphony-app`.
- Reference source: use `D:\User\symphony` for architecture ideas such as isolated workspaces, hooks, run journals, and Codex execution posture.
- Task source: board-driven by default. Manual task creation is only a debug or temporary intake path.
- First real board adapter: Linear.
- Future board adapters: Tapd and ZenTao keep adapter contracts and config placeholders, but do not need live API integration in the MVP.
- Workflow model: configurable linear pipeline with Gate support.
- First real executor: local Codex CLI.
- Gemini planner and Claude Code reviewer are adapter-backed placeholders in the MVP.
- Workspace strategy: independent task workspace plus configurable bootstrap hook, following Symphony's spirit. Do not run directly in the source project directory.
- Runtime shape: terminal/control console first; Web UI later.

## Architecture

The MVP is organized around these modules:

- `BoardAdapter`: pulls candidate tasks and writes status, comments, blockers, and run results back to the board.
- `TaskPoller`: schedules polling, filters candidates, prevents duplicate active runs, and creates run records.
- `TaskNormalizer`: converts board-specific issues into a common internal task model.
- `ProjectResolver`: maps a task to one or more configured local projects using labels, fields, project hints, or explicit mapping rules.
- `KnowledgeLoader`: assembles global rules, global knowledge, project knowledge, task content, historical summaries, and stage instructions.
- `WorkflowEngine`: executes configured linear stages and evaluates Gate decisions.
- `WorkspaceManager`: creates isolated workspaces under a configured root and runs bootstrap hooks.
- `AgentAdapter`: common boundary for Gemini planner, Codex executor, and Claude reviewer behavior.
- `RunJournal`: stores run metadata, stage outputs, logs, artifacts, Gate decisions, and knowledge candidates.
- `Notifier`: initially terminal output and board comments; later webhook, Feishu, WeCom, Slack, or email.

## Configuration Model

`symphony-app.config.json` should grow into these top-level areas:

- `boards`: board adapter configs, starting with Linear credentials, project/team filters, active states, and terminal states.
- `projects`: local path, repo URL, task type support, board mapping rules, knowledge sources, bootstrap command, and validation hints.
- `globalRules` and `globalKnowledge`: company rules, engineering conventions, global prompts, and shared knowledge files.
- `workflows`: named pipelines made of ordered stages.
- `agents`: adapter configuration for Gemini, Codex, and Claude Code.
- `workspace`: root directory, retention policy, cleanup policy, and bootstrap timeout.
- `skills` and `mcp`: common skill and MCP references that can be injected into stage context.
- `notifications`: terminal and board output first, with later channel expansion.

Example workflow stage:

```json
{
  "id": "develop",
  "name": "Codex Development",
  "agent": "codex-local",
  "type": "execute",
  "inputFrom": ["plan"],
  "gate": {
    "onPass": "review",
    "onFailure": "develop",
    "onNeedsHuman": "pause"
  }
}
```

## Runtime Data

Each run writes durable local records:

- `runs/<runId>/run.json`: task identity, selected projects, workflow, current status, timestamps, and board references.
- `runs/<runId>/stages/<stageId>.json`: stage input, output, status, timings, exit information, and Gate result.
- `runs/<runId>/journal.md`: human-readable progress log and final summary.
- `runs/<runId>/artifacts/`: prompt snapshots, logs, diffs, review summaries, and other run outputs.
- `knowledge/pending/<runId>.md`: candidate knowledge update for human approval.

## Board-Driven Flow

1. `TaskPoller` asks the Linear adapter for candidate issues.
2. The adapter filters by configured project/team, active states, labels, assignee, task type, and lock state.
3. `TaskNormalizer` converts the issue into the internal `Task` shape.
4. `ProjectResolver` maps the task to one or more configured projects.
5. If project mapping fails, the run does not start; `BoardReporter` writes a concise configuration blocker back to the board.
6. `KnowledgeLoader` builds the run context in this order:
   - global rules
   - global knowledge
   - shared skills/MCP instructions
   - board task content
   - selected project knowledge
   - historical knowledge summaries
   - current workflow and stage instructions
7. `WorkspaceManager` creates isolated workspaces for selected projects.
8. `WorkflowEngine` executes stages in order.
9. `BoardReporter` updates the board for start, pause, blocker, validation, and completion events.

## Workspace Strategy

The MVP should mirror Symphony's isolated workspace posture without depending on Symphony itself.

Workspace path shape:

```text
<workspace.root>/<source>/<taskIdentifier>/<projectName>
```

Creation rules:

- The workspace path must canonicalize under `workspace.root`.
- Task identifiers are sanitized before becoming path segments.
- Existing workspace directories may be reused for continuation, but stale non-directory paths are replaced.
- Bootstrap is configured per project and runs from the new workspace.
- Bootstrap can use `git clone`, `git worktree add`, or a local copy strategy.
- Codex stage `cwd` is always the isolated workspace, never the original source project directory.
- Cleanup can run a `beforeRemove` hook and then remove only the selected run workspace.

## Workflow And Gate Semantics

The first workflow shape is a configurable linear pipeline:

```text
Gemini Planner Adapter -> Codex CLI Executor -> Claude Reviewer Adapter
```

Gate results:

- `pass`: continue to the next stage.
- `fail`: follow configured rollback target, such as returning from review to development.
- `needsHuman`: pause the run and write a board comment explaining the required decision.
- `blocked`: stop the run and record the missing dependency, permission, secret, or configuration.

The MVP does not need a DAG engine. It supports linear progress, explicit rollback, and human pause.

## Codex CLI Execution

The Codex executor is the first real agent adapter.

Execution contract:

- Generate a stage prompt from task context, selected project knowledge, planner output, and stage instructions.
- Spawn the configured local Codex CLI command with `cwd` set to the project workspace.
- Capture stdout, stderr, exit code, start/end time, and timeout status.
- Capture `git status`, diff summary, and changed file list after execution.
- Store prompt and logs under the run artifacts directory.
- Return a structured stage result for Gate evaluation.

Safety rules:

- Default execution is isolated workspace only.
- Paths outside `workspace.root` are rejected for workspace writes.
- Applying changes back to the source project or pushing a remote branch is a later explicit step and requires human confirmation.
- A failed Gate never proceeds to apply or publish behavior.

## Knowledge System

The MVP has three knowledge layers:

- Global knowledge under `symphony-app/knowledge/`, including company rules, common engineering rules, global prompts, and shared skill/MCP notes.
- Project knowledge declared per project, such as `README.md`, `AGENTS.md`, `docs/`, architecture notes, and project-specific rules.
- Run-derived knowledge candidates generated at the end of a task.

Run-derived knowledge is not written directly into official knowledge. The flow is:

```text
run completes -> generate candidate -> human approves -> write to project or global knowledge
```

Candidate knowledge should focus on confirmed facts: module ownership, API contracts, validation commands, board-field-to-code relationships, recurring pitfalls, and project conventions discovered during execution.

## Linear Adapter

The first real adapter is Linear.

MVP responsibilities:

- Pull candidate issues.
- Normalize issue title, description, identifier, URL, labels, assignee, project, and state.
- Respect configured active and terminal states.
- Write comments when a run starts, pauses, blocks, validates, and completes.
- Avoid duplicate runs for the same active issue.

Out of MVP:

- Full PR merge automation.
- Complex review-comment sweep.
- Multi-board cross-linking.

Tapd and ZenTao should keep adapter interfaces and config placeholders only.

## Scheduling And Notifications

Scheduling starts as a local poller:

- Configurable polling interval.
- Lock per active board task.
- Console view for next poll time, active runs, failed runs, and paused runs.
- Basic retry policy for adapter/network failures.

Notifications start with:

- terminal/control-console output
- board comments

Later notification adapters can add Feishu, WeCom, Slack, email, and generic webhook delivery.

## Testing And Acceptance Strategy

Unit tests:

- config parsing and path resolution
- Linear adapter normalization with fixture data
- project resolver mapping rules
- knowledge source loading order
- workspace path sanitization and root containment
- workflow stage transitions and Gate rollback
- Codex executor command construction without launching real Codex

Integration tests:

- fake Linear adapter returns one candidate issue
- fake project bootstrap creates a workspace repo copy
- workflow runs planner placeholder, Codex executor fake, reviewer placeholder
- run records are written under `runs/<runId>`
- board reporter receives start, blocker, pause, and complete events

Manual MVP acceptance:

- Terminal console shows configured boards, projects, workflows, agents, workspace root, and knowledge sources.
- Polling can discover a Linear issue matching the configured filter.
- A task can resolve to a project and create an isolated workspace.
- Codex CLI can be invoked from the workspace path, with logs captured.
- A reviewer Gate can fail and route back to the Codex stage.
- A paused run writes a clear board comment and can be resumed.
- A completed run generates `journal.md`, stage result files, artifacts, and a pending knowledge candidate.

## Implementation Order

1. Expand config schema and terminal status output for boards, workflows, agents, and workspace settings.
2. Add runtime data directories and run journal writer.
3. Implement internal `Task` model and fake board adapter.
4. Implement Linear adapter with fixture-backed tests first, then live configuration.
5. Implement `WorkspaceManager` and bootstrap hooks.
6. Implement `WorkflowEngine` with Gate transitions.
7. Implement planner/reviewer placeholder adapters.
8. Implement Codex CLI executor command construction, logging, and workspace execution.
9. Add poller, locks, and board reporter.
10. Add knowledge candidate generation and approval workflow.
