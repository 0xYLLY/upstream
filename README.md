# Upstream

Upstream lets developers run selected services locally while a shared development environment serves the rest.

Each service has a stable local URL. The URL leads to the dev environment until you start the service, and returns there when the service stops.

## Try it

You need Git 2.36 or later, Node.js 24.11 or later and pnpm 12.

Add an `upstream.yaml` file to the root of a Git repository:

```yaml
name: shop
namespace: acme
groups:
    scope: namespace
services:
    api:
        command: node server.mjs
        fallback: http://127.0.0.1:4000
        groups: [checkout]
```

Then build Upstream and start it with one or more repositories:

```sh
pnpm install
pnpm run build
pnpm run upstream ui /path/to/shop /path/to/billing
```

Open <http://localhost:4780>. The dashboard lists every service in every worktree. You can start, stop and restart each one and read its output. Upstream runs until you press Ctrl+C, and stops the processes it started before it exits.

It keeps nothing on disk, so name your repositories each time you start it.

## Configure services

| Key                        | Meaning                                                                          |
| -------------------------- | -------------------------------------------------------------------------------- |
| `name`                     | Name of the repository.                                                          |
| `namespace`                | Optional name that several repositories can share.                               |
| `groups.scope`             | Who shares a group name: `repo` (the default), `namespace` or `global`.          |
| `services.<name>.command`  | Shell command that starts the service. It runs in the worktree's root directory. |
| `services.<name>.fallback` | HTTP or HTTPS URL that serves requests while no local process does.              |
| `services.<name>.groups`   | Optional names of the groups that the service belongs to.                        |

The command must listen on the port in the `PORT` environment variable, on `127.0.0.1` or `::1`. Requests move to the process once that port accepts connections.

The command must keep running for as long as the service does. Upstream does not support commands that start the service in the background and exit, such as `start /b node server.mjs`.

Upstream sends each request to one target. If the local process fails, the client gets the error and the request is not sent to the dev environment. The `x-upstream-target` response header is `local` or `dev`.

After you add a worktree or change `upstream.yaml`, press Refresh or run `upstream refresh`. A running process keeps its old command until you restart it.

If Upstream cannot read an `upstream.yaml` file or a repository when it refreshes, the affected services keep running and you can still stop them. You cannot start or restart them until you fix the problem and refresh again. The dashboard and `upstream status` show the reason.

## Use the command line

These commands talk to a running `upstream ui`. In this repository, put `pnpm run` before each one.

| Command                                  | Result                                          |
| ---------------------------------------- | ----------------------------------------------- |
| `upstream add <directory>`               | Adds a repository and all of its worktrees.     |
| `upstream refresh`                       | Reads worktrees and configuration again.        |
| `upstream status`                        | Lists services, their ids and their targets.    |
| `upstream start <id>`, `stop`, `restart` | Controls the local process of one service.      |
| `upstream logs <id> --follow`            | Prints the output of a service.                 |
| `upstream shutdown`                      | Stops the runtime and every process it started. |

Add `--json` for machine-readable output from every command except `logs` and `shutdown`. To use other ports, pass `--port` and `--gateway-port` to `upstream ui`, and the same `--port` to the other commands.

## Limits

- Browsers and curl resolve `*.localhost` themselves. Other clients may need to connect to `127.0.0.1` and send the service's hostname in the `Host` header.
- Only the same computer can connect. Websites cannot use the control API, but other users of the computer can.
- If something kills `upstream ui` without letting it exit, the processes it started keep running.
- On Windows, stopping a service ends its processes at once, without a chance to clean up.
- On Windows, if a command exits before the processes it started, Upstream loses track of them. The service shows as exited, stopping it or Upstream leaves them running, and starting it again adds a second copy. End them yourself, for example in Task Manager.
- Another program can take a service's port in the moment before the service opens it. Upstream would then send requests to that program.

## Build a single executable

This step needs an official Node.js download, version 26.9 or later. CI uses 26.15.1. Everything else also works with Node.js 24.

```sh
pnpm run package
```

It writes `packages/cli/dist/upstream`, or `upstream.exe` on Windows. The file contains Node.js and the dashboard, so you can copy it anywhere and run it without installing Node.js. It still needs Git.

- It runs only on the operating system and processor type that built it.
- It is about 100 MB, because it contains Node.js.
- It is not signed, so Windows may warn before running a downloaded copy.
- If you give it to anyone else, include `packages/cli/LICENSE` and, from `packages/cli/dist`, `THIRD-PARTY-NOTICES.md` and `NODE-LICENSE`. The archives that CI builds contain all three.
- It uses Node.js features that are still in development, so test it again after you change the Node.js version.

## Work on the dashboard

Start `upstream ui` on its default port, then run the development server:

```sh
pnpm --filter @upstreamhq/dashboard run dev
```

## Check a change

```sh
pnpm run check
```

This checks formatting and lint, then builds, typechecks, tests and verifies the model. CI runs the same command on Windows and Linux.

## Test another executable

The acceptance tests only use the command line, the control API and the service URLs, so they can test any implementation of `upstream`. Set `UPSTREAM_EXECUTABLE` to an absolute path:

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
