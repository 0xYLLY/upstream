# Upstream

Upstream lets developers run selected services locally while a shared development environment serves the rest.

Service routing and supervision are not implemented yet. The `upstream` command currently reports its version and wire protocol, and the dashboard is a disconnected page.

## Try it

You need Node.js 24.11 or later and pnpm 12.

```sh
pnpm install
pnpm run build
pnpm run upstream info
```

To open the dashboard:

```sh
pnpm --filter @upstreamhq/dashboard run dev
```

## Check a change

```sh
pnpm run check
```

This checks formatting and lint, then builds, typechecks, tests and verifies the model. CI runs the same command on Windows and Linux.

## Test another executable

The acceptance tests only use the command line, so they can test any implementation of `upstream`. Set `UPSTREAM_EXECUTABLE` to an absolute path:

```sh
UPSTREAM_EXECUTABLE=/path/to/upstream pnpm --filter @upstreamhq/compat.suite run test
```

In PowerShell:

```powershell
$env:UPSTREAM_EXECUTABLE = "C:\path\to\upstream.exe"
pnpm --filter @upstreamhq/compat.suite run test
```

Without the variable, the tests run the built `@upstreamhq/cli`.

## License

[MIT](LICENSE)
