# symphony-app

symphony-app is the secondary-development product layer for the local Symphony reference project at
`D:\User\symphony`.

The upstream reference implementation stays in `D:\User\symphony` and is used as the runtime,
specification, and behavior baseline. This project is where we shape the company-facing app
experience first, starting with a terminal control console and later moving toward a desktop UI.

## Project Status

The first terminal control-console prototype can already read the local Symphony reference project,
show collaboration-platform readiness, list related company projects, and display global/project
knowledge sources.

## Next Steps

- Keep `D:\User\symphony` aligned with the upstream Symphony behavior we want to reuse.
- Build company-specific orchestration, platform adapters, project selection, and knowledge loading in this app layer.
- Move the terminal control-console model into a desktop app once the product flow is stable.

## Development

```bash
npm install
npm run dev
```

## Symphony Terminal App

```bash
npm run symphony
npm run symphony:build
npm run symphony:run
```

The terminal app checks the local Symphony reference project, shows whether the Elixir CLI binary is
ready, lists collaboration platforms, lists selectable projects, and shows the global/project
knowledge sources that should feed agent runs.

## Secondary Development Direction

The app is planned around three product capabilities:

- Task execution based on Symphony, with configurable collaboration platforms such as Linear,
  GitHub, GitLab, Jira, and manual intake.
- Multi-project task selection, because one requirement or bug can involve several repositories.
- Global and project-level knowledge activation, including company rules, project conventions, and
  repository-specific documentation.

## Build

```bash
npm run build
```
