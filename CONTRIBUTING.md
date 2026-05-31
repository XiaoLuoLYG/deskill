# Contributing

Thanks for helping improve SkillBreaker.

## Development Setup

```sh
npm install
npm test
```

Run the local one-line bootstrap check:

```sh
SANDBOX=/tmp/skillbreaker-dev
rm -rf "$SANDBOX"
mkdir -p "$SANDBOX/project"
node dist/src/cli.js init --all --verify --launcher local \
  --project "$SANDBOX/project" \
  --config "$SANDBOX/jiuwen/config.yaml" \
  --workspace "$SANDBOX/jiuwen-data/agent/workspace" \
  --state "$SANDBOX/state"
```

Check package contents:

```sh
npm pack --dry-run
```

## Adding An Agent Host

Add a host only when there is a stable documented config surface or a clearly testable CLI contract.

Update:

- `src/integrations.ts` for config writing and host metadata.
- `src/doctor.ts` for config and real-client verification.
- `tests/integrations.test.ts` for generated config, matrix output, and fake CLI checks when possible.
- `README.md` supported-host and command documentation.

Prefer config-only support plus explicit `manual` verification over pretending a GUI/session client can be fully verified from CI.

## Pull Request Checklist

- `npm test` passes.
- `node dist/src/cli.js agents --json` includes the expected host metadata.
- A clean `init --all --verify --launcher local` still passes.
- `npm pack --dry-run` includes the expected public files.
- README changes match actual CLI behavior.

## Reporting Security Issues

Do not open a public issue for a vulnerability or exploit recipe. Use the security reporting path in `SECURITY.md`.
