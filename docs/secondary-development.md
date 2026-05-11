# Symphony App Secondary Development

This project is a company-facing secondary-development layer built with `D:\User\symphony` as the
reference implementation.

## Relationship To `D:\User\symphony`

- `D:\User\symphony` keeps the upstream Symphony specification, Elixir runtime, and baseline
  dashboard behavior.
- `D:\User\symphony-app` owns the product experience for company usage: platform configuration,
  multi-project selection, knowledge activation, and later the desktop UI.
- Changes that alter orchestration semantics should be checked against `D:\User\symphony\SPEC.md`.

## Product Capabilities

### Task Platform Adapters

The app should support configurable task sources. The terminal prototype currently models:

- Linear
- GitHub
- Manual intake

Future adapters can add GitLab, Jira, or internal systems without changing the project-selection
and knowledge-loading model.

### Multi-Project Work

Tasks can involve more than one repository. The app should let users select related projects before
creating workspaces or starting agents.

Each project config should capture:

- Local path
- Supported task types
- Project-specific knowledge sources
- Repository conventions and setup requirements

### Knowledge Activation

Agent runs should load context in this order:

1. Company/global knowledge
2. Collaboration-platform task context
3. Selected project knowledge
4. Runtime workflow instructions

This keeps shared company rules active while still allowing each project to contribute its own
conventions and domain context.
