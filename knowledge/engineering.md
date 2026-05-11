# Engineering Knowledge

This file is the starting point for shared engineering rules loaded before project-specific context.

## Workspace Rules

- Use isolated workspaces for agent implementation runs.
- Load global knowledge before project knowledge.
- Load every selected project's local conventions before making code changes.

## Evidence Rules

- Verify changes with the narrowest meaningful command first.
- Preserve command output summaries so task reports can be sent back to the collaboration platform.
- Distinguish complete, partial, and blocked work states.
