# Contributing

## Development setup

```bash
npm ci
npm run verify
```

`npm run verify` type-checks the source, runs the tests, builds both runtime bundles, and verifies the generated third-party notices.

Use `npm run watch` while developing. Restart `lavender-mcp-server` in the server console after server-bundle changes; reconnect game clients after client-bundle changes.

## Pull requests

- Keep the MCP tool surface focused on local server development.
- Add tests for protocol, security, RPC, or schema behavior changes.
- Run `npm run licenses` after changing production dependencies.
- Do not commit `dist/` or `.release/`; CI builds release artifacts.
- Update `README.md` or `EXTENDING.md` when public behavior changes.

## Hispano releases

Maintain changes in this fork. Keep reusable runtime fixes isolated from QA integrations so they can be offered upstream separately if requested. Preserve MIT attribution. Use matching versions of the form `X.Y.Z-hispano.N` in package.json, its lockfile and fxmanifest.lua. The manual Release workflow publishes the selected main commit after verification. Use a fresh version for each release.
