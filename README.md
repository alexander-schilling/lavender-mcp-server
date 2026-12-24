# lavender-mcp-server · Hispano

Maintained fork of [Lavender by Nimoa](https://github.com/nimoalr/lavender-mcp-server). The optional [lavender-qa resource](./lavender-qa/README.md) adds short-lived client reservations, OneSync inspection and on-demand screenshots. [Choose the capture mode](./lavender-qa/README.md#elegir-el-modo-según-la-prueba) based on the QA target. Use `game` (default) for 3D scenes and `window` for visible NUI such as inventory and phone screens on local FiveM for Windows. See [validación y respaldo](./VALIDACION.md) for local acceptance and rollback.

An MCP server packaged as a resource for local FiveM and RedM development. It allows an MCP client to inspect the server, manage resources, read console output, and execute JavaScript or Lua in server or connected-client runtimes.

## Security warning

This resource provides arbitrary code execution in the server process and connected game clients. It can also expose player identifiers, endpoints, and tokens to an authenticated MCP client.

Use it only on a trusted development machine. Do not install it on a public or production server, expose its port to a network, or port-forward it.

The HTTP listener is restricted to `127.0.0.1`, validates `Host` and `Origin` headers, and requires a Bearer token. These controls reduce accidental local exposure; they do not make remote deployment safe.

## Requirements

- Server artifact 25943 or newer
- An MCP client with Streamable HTTP support

The resource declares `node_version '22'` and ships self-contained JavaScript bundles. No package installation or build step runs on the server.

## Installation

### Install Lavender and QA on a local server

Stop FXServer. Use Node.js 22 or later on your development machine. Extract the **entire** ZIP from [GitHub Releases](https://github.com/alexander-schilling/lavender-mcp-server/releases/latest) outside the server and open the folder containing `setup.mjs`. From a source checkout, run `npm ci` and `npm run package` first, then run the same commands from the repository root.

Replace the required `--target` with your existing server data directory containing `server.cfg` and `resources/`. Absolute paths and paths relative to the current directory both work. Preview the changes, then repeat with the same target and remove `--dry-run`.

```sh
node setup.mjs --target "../my-server/server-data" --qa --dry-run
node setup.mjs --target "../my-server/server-data" --qa
```

For example, on Windows you can use `node setup.mjs --target "D:\My Server\server-data" --qa`. Setup runs locally and leaves FXServer stopped.

- **Resources.** `--qa` installs or updates both `lavender-mcp-server` and `lavender-qa`. Setup reuses existing resource locations and puts new ones in `resources/[dev]/`. Omit `--qa` to install only the core. Rerunning setup keeps existing QA settings.
- **Private configuration.** Setup writes missing settings to `lavender-mcp.cfg.local` in the target, preserving an existing token and port or generating a token and using port `3414`. It adds the core restart and refresh permissions. With `--qa`, it enables local QA, grants tool registration to the extension and configures startup.
- **Startup.** Setup adds `exec lavender-mcp.cfg.local` once to an untracked `env.cfg` loaded by `server.cfg`, or to an untracked `server.cfg`. If it reports manual activation, add that line once to your private startup configuration. Check custom include chains yourself.
- **Updates.** In a Git checkout, setup uses Git's local `info/exclude` and refuses to replace tracked resources. It moves replaced files and resource directories into `.lavender/backup-<id>/` under the target. Keep backups private as they can contain tokens and QA evidence.

**Authorize a tester** before reserving a QA client. By default setup grants no new player access. Add the individual `lavender_qa.target` ACE in the private configuration or use `--tester identifier.license:<40-hex-digits>` with `--qa`. The CLI argument can appear in shell history. See the [QA guide](./lavender-qa/README.md) for the ACE and capture options. Sessions and entity inspection work without either capture option.

| Optional flag with `--qa` | Use |
| --- | --- |
| `--screencapture` | Enable FiveM game captures. Reuse an existing resource or download ScreenCapture 0.18.1 and verify its SHA-256. Extraction uses `tar.exe` on Windows or `unzip` elsewhere. |
| `--window` | Install the FiveM NUI capture companion under `.lavender/windows/` on Windows x64. Setup builds it with Visual Studio C++ Build Tools and the Windows SDK unless the package already supplies `windows/bin/lavender-window.exe`. |

Start FXServer, run `lavender_mcp_status` in its console, [connect the MCP client](#mcp-client-configuration) with the private token and refresh the tool list. With QA enabled, call `lavender-qa.get_capabilities` to check registration.

### Manual installation

1. Prepare the extracted ZIP or the `.release/` directory as above.
2. Copy the `lavender-mcp-server` directory into the server's `resources` directory. To add QA, also copy its sibling `lavender-qa` and follow the [manual activation steps](./lavender-qa/README.md#activación-manual).
3. Generate a random token on the development machine:

   ```bash
   openssl rand -hex 32
   ```

   Windows PowerShell without OpenSSL:

   ```powershell
   $bytes = New-Object byte[] 32
   [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
   [Convert]::ToBase64String($bytes)
   ```

4. Add the following lines to a private configuration file loaded by `server.cfg`. Keep it out of version control.

   ```cfg
   # Use `set`. `sets` publishes the value and `setr` replicates it to clients.
   set lavender_mcp_token "PASTE_THE_GENERATED_TOKEN_HERE"

   # Required by the built-in restart and refresh tools.
   add_ace resource.lavender-mcp-server command.restart allow
   add_ace resource.lavender-mcp-server command.refresh allow

   ensure lavender-mcp-server
   ```

   To allow `execute_command` to run any console command, grant the broader development-only ACE instead of the two command-specific entries:

   ```cfg
   add_ace resource.lavender-mcp-server command allow
   ```

5. Start the server. The resource prints its local MCP URL after the listener binds.

The resource refuses to start the HTTP listener when the token is missing, shorter than 32 characters, or matches a documented placeholder.

### Custom port

The default port is `3414`. Override it before starting the resource:

```cfg
set lavender_mcp_port 4000
```

The listener remains bound to `127.0.0.1`.

## MCP client configuration

Connect to:

```text
http://127.0.0.1:3414/mcp
```

Every request requires:

```http
Authorization: Bearer <lavender_mcp_token>
```

The endpoint supports MCP `2026-07-28` and stateless compatibility with 2025-era Streamable HTTP clients.

### Claude Code

```bash
export LAVENDER_MCP_TOKEN="<same token as your private configuration>"

claude mcp add --transport http --scope user \
  --header "Authorization: Bearer $LAVENDER_MCP_TOKEN" \
  lavender_mcp http://127.0.0.1:3414/mcp
```

For `.mcp.json`, Claude Code supports environment-variable expansion:

```json
{
  "mcpServers": {
    "lavender_mcp": {
      "type": "http",
      "url": "http://127.0.0.1:3414/mcp",
      "headers": {
        "Authorization": "Bearer ${LAVENDER_MCP_TOKEN}"
      }
    }
  }
}
```

### OpenAI Codex

Set `LAVENDER_MCP_TOKEN` in the environment, then add this to `~/.codex/config.toml`:

```toml
[mcp_servers.lavender_mcp]
url = "http://127.0.0.1:3414/mcp"
bearer_token_env_var = "LAVENDER_MCP_TOKEN"
```

For other clients, use their Streamable HTTP configuration and set the same Authorization header.

## Tools

| Tool | Purpose | Required ACE |
|---|---|---|
| `get_server_info` | Return server, game, runtime, uptime, and player-count information | None |
| `list_clients` | List connected players and identifiers | None |
| `get_client_info` | Return details for one server ID | None |
| `execute_code` | Execute code on the server or selected clients; `language` is `javascript` (default) or `lua` | None |
| `get_console_logs` | Read recent server-console entries | None |
| `list_resources` | List resources and their states | None |
| `start_resource` | Start a resource through the native API | None |
| `stop_resource` | Stop a resource through the native API | None |
| `restart_resource` | Restart a resource | `command.restart` |
| `refresh_resources` | Rescan the resources directory | `command.refresh` |
| `execute_command` | Execute a server-console command | `command.<name>` |
| `get_convar` | Read a convar | None |
| `set_convar` | Set a convar | None |

Resource lifecycle tools refuse to act on `lavender-mcp-server` itself.

Server resources can also register custom namespaced MCP tools. See [EXTENDING.md](./EXTENDING.md) for the export API.

Both languages execute inside Lavender's own runtime on the server or selected clients; they cannot access another resource's private variables. Use that resource's exports or a custom MCP tool when private state is required. Lua can yield with `Wait`. Return from the chunk itself to await its result. Work started in detached threads has its own lifetime.

### Hispano tool options

- `execute_code` accepts `timeoutMs` for either language and each target (100–60000 ms, default 10000). A deadline stops waiting. The code can still run, and a synchronous loop can block timers. Check state before retrying. Failed batches set `isError` and keep every row. JS captures direct calls to the injected console's log, warn and error methods. Global console calls are outside that scope.
- `list_clients({summary:true})` returns only server IDs and pings. The existing detailed call remains available by default. This minimizes output without restricting other tools.
- `get_console_logs` without a cursor returns recent lines and the current cursor. Pass it back with the same filters for newer entries in order. Follow `hasMore` and retain the returned cursor even on empty pages. A `gap` reports a reset or overwritten history.
- `restart_resource({name,verify:true,timeoutMs:10000})` requires a started resource. It observes stop and start plus 250 ms settling time. Unconfirmed cycles, log gaps and new target-channel errors set `isError`. Up to 50 error excerpts are returned. Other stops are observations. No other resources are restarted by this tool. Check client logs and gameplay separately.

## Client logs

The server exposes console output to its scripting runtime, but does not provide equivalent access to client logs. This MCP server includes instructions that tell a local coding agent where to find FiveM and RedM client logs on the developer's machine.

## Health check

`GET /mcp/health` does not require authentication. It returns the resource name and version, process uptime, console-buffer size, and a timestamp. It does not expose tool results.

```bash
curl http://127.0.0.1:3414/mcp/health
```

## Development

Release archives contain the compiled bundles. The repository contains their TypeScript sources and builds them in CI.

```bash
git clone https://github.com/alexander-schilling/lavender-mcp-server.git
cd lavender-mcp-server
npm ci
npm run verify
npm run package
```

Useful commands:

```bash
npm run build       # build dist/server.js and dist/client.js
npm run watch       # rebuild after source changes
npm run typecheck   # check TypeScript
npm test            # run the test suite
npm run licenses    # regenerate third-party license notices
```

`npm run package` prepares the release resource under `.release/lavender-mcp-server` and optional QA tools under `.release/lavender-qa`.

## License

lavender-mcp-server is licensed under the [MIT License](./LICENSE). Bundled dependency notices are in [THIRD_PARTY_LICENSES.txt](./THIRD_PARTY_LICENSES.txt), and each GitHub release includes an SPDX JSON SBOM.
