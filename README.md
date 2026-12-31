# MCP Doctor Local

A small, dependency-free command-line diagnostic tool for local Model Context
Protocol (MCP) servers using standard input/output (stdio). It helps distinguish
configuration errors from process startup problems, protocol mismatches and invalid
JSON-RPC messages without calling a server's tools.

## Quick start

Requirements: Node.js 20 or newer. No npm install, paid service, API key or
account is needed. From the project root, run:

```sh
npm test
node src/cli.mjs check examples/config.json
node src/cli.mjs probe examples/config.json demo --allow-exec --json
```

The example launches a small test server included in this repository. A successful
probe returns `CONNECTED`, protocol version, elapsed time, stderr byte count and
the number of tools on the first page.

## Diagnose your own configuration

Supply a JSON file using the following structure (use your own trusted executable
and arguments):

```json
{
  "mcpServers": {
    "my-server": {
      "command": "node",
      "args": ["C:/your-server/server.mjs"],
      "cwd": "C:/your-server"
    }
  }
}
```

On Windows use forward slashes or escaped double backslashes in JSON paths.
For other platforms use an appropriate absolute path.

```sh
node src/cli.mjs check config.local.json --json
node src/cli.mjs probe config.local.json my-server --allow-exec --timeout 8000
```

- **check:** validates config shape, working directory and executable availability.
  Does not start any process. Reports entries by their one-based order in
  the parsed configuration, rather than exposing names or paths.
- **probe:** runs exactly the selected configured executable, then performs protocol
  discovery or initialization and, if advertised, lists the first page of tools.
  No tool invocation is sent.
- **--allow-exec:** mandatory acknowledgement that the selected command is trusted.
- **--timeout:** total probe communication deadline, 100–60000 ms (default 5000).
- **--mode auto:** starts with MCP 2026-07-28 discovery, falling back to legacy
  initialization on JSON-RPC method-not-found.
- **--mode legacy:** use directly for older servers that ignore discovery.
- **--mode modern:** discovery only; does not fall back.
- **--json:** machine-readable diagnostic output on stdout.

Relative paths are resolved from the current terminal directory unless the config
sets `cwd`. Environment variables provided in the config override inherited
environment variables. HTTP servers are skipped; this is a stdio-only tool.
On Windows, direct .exe/.com commands are supported; .cmd/.bat wrappers are not
executed. For Node servers use node.exe with the actual script as an argument
rather than an npm wrapper.

### Diagnostic codes

| Code | Meaning / next step |
| --- | --- |
| EXECUTABLE_FOUND | The configured executable exists; no process was launched. |
| INVALID_* | Fix config or malformed MCP response as indicated. |
| COMMAND_NOT_FOUND | Check executable path and PATH. |
| CWD_NOT_FOUND | Correct the configured working directory. |
| WINDOWS_WRAPPER_UNSUPPORTED | Use a trusted native executable and explicit script arguments. |
| NOT_STDIO | Remote/non-stdio transport is outside this tool's scope. |
| CONNECTED | MCP handshake and advertised tools/list succeeded. |
| CONNECTED_NO_TOOLS | MCP connected; no tools capability was advertised. |
| CONNECTED_TOOLS_FIRST_PAGE | First page succeeded; more tools may exist. |
| DISCOVERY_TIMEOUT_TRY_LEGACY | Server did not answer discovery; retry in legacy mode if appropriate. |
| NON_JSON_STDOUT | Server wrote something other than newline-delimited JSON-RPC; move logs to stderr. |
| UNSUPPORTED_PROTOCOL | No supported current protocol version was identified. |
| *_REJECTED | Server rejected discovery, initialization or tools/list. |
| TIMEOUT / SERVER_EXITED | Check server startup and compatibility. |
| STDOUT_LIMIT / STDERR_LIMIT | Server exceeded a 1 MiB diagnostic stream limit. |

Exit codes: 0 = success (or skipped-only static check), 1 = a failed check/probe,
2 = invalid usage or unreadable configuration. Probe of a skipped entry returns 1.

## Security and privacy

No telemetry, uploads or network requests are implemented by this tool. It never
prints config environment values, server tool names or raw stdout/stderr contents.
However, **a subprocess is arbitrary code**: it inherits the terminal environment,
may access files or network, and may create its own child processes. A probe is
not a sandbox. Only use trusted configurations. The doctor stops its directly
launched child on completion or timeout; it cannot guarantee termination of
descendants launched by that child. Do not share real configuration files,
credentials, or personal paths in GitHub issues. Inspect reports before sharing.

## Scope and compatibility

This first release supports newline-delimited JSON-RPC, modern discovery
(2026-07-28) and legacy handshake revisions 2025-11-25, 2025-06-18,
2025-03-26 and 2024-11-05. It is not a full MCP client or conformance suite.
It does not test tool execution, HTTP, authentication, pagination beyond the
first page, IDE integration or whether an AI product exposes a server.

Protocol references:
- https://modelcontextprotocol.io/specification/2025-06-18/basic/transports
- https://modelcontextprotocol.io/specification/2026-07-28/changelog
- https://mcp.mintlify.app/specification/2026-07-28/server/discover

## Contributing

Run the tests and open an issue or pull request with a minimal, synthetic
reproduction that contains no secrets. Useful improvements include additional
operating-system compatibility testing, more diagnostic hints and protocol
validation. Please do not include private configuration files or credentials.

The included GitHub Actions workflow is intended to run tests on Windows,
Linux and macOS with Node.js 22 and 24. A configured workflow does not imply
those jobs have already run.
