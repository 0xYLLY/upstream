# Upstream

Upstream gives each service in each Git worktree its own local URL. The URL reaches your dev
environment until you start the service from that worktree. It then reaches the local process, and
goes back to dev when that process stops.

This is an early native version, written in [Blood](https://github.com/anomalyco/blood). It builds to
one executable that contains the dashboard, and it runs on Windows and Linux.

## Build

You need:

- Blood 0.0.23
- Clang 16 or later. Windows also needs `lld-link`, the MSVC build tools and the Windows SDK.
- Git

```sh
mkdir -p dist
blood pkg fetch
blood build upstream.main -o dist/upstream
```

On Windows, name the output `dist/upstream.exe`.

## Configure a repository

Put an `upstream.yaml` at the root of each repository:

```yaml
name: shop
namespace: acme
groups:
  scope: namespace
services:
  api:
    command: node server.mjs
    fallback: http://127.0.0.1:9000
    groups:
      - checkout
```

- `command` runs in the root of the worktree. It must listen on the port in `PORT`.
- `fallback` is the dev URL. It must use `http` and have no path.
- `groups` collects related services. `scope` decides who shares a group name: `repo` (the default),
  `namespace` or `global`.

Commands in this file run with your permissions once you start a service. Register only repositories
you trust.

## Run

```sh
dist/upstream ui path/to/shop path/to/billing
```

Open <http://localhost:4780>. Any worktree path registers its whole repository. Each service gets a
URL such as `http://api-shop-1a2b3c4d.localhost:4781`, which stays the same between runs. The
`x-upstream-target` response header says whether `local` or `dev` answered.

While Upstream runs, another terminal can control it:

```sh
dist/upstream add path/to/another-repository
dist/upstream status
dist/upstream start api-shop-1a2b3c4d
dist/upstream logs api-shop-1a2b3c4d --follow
dist/upstream stop api-shop-1a2b3c4d
dist/upstream shutdown
```

`upstream help` lists every command and option. `ui` takes `--port` and `--gateway-port`; port `0`
picks a free one, and `--json` prints the ports. Pass the same `--port` to the other commands.

## What to expect

- A request goes to one target. If the local process fails or drops the connection, you get its error
  or a `502`. Upstream never sends that request to dev.
- Both servers listen only on `127.0.0.1`. The control API refuses requests from other websites, but
  any program on your computer can use it.
- If a client does not resolve `*.localhost`, connect to `127.0.0.1:4781` and send the service's
  hostname in the `Host` header.

## Limits

- Upstream does not support HTTPS, for dev or for its own URLs.
- It forgets its repositories when it exits. Pass them to `ui` again.
- It reads worktrees and configuration when you add a repository or refresh, not when files change.
- It handles 48 service connections and 24 dashboard or command connections at a time. More wait.
- On Windows, stopping a service ends its processes at once. On Linux the shell and everything it
  started get `SIGTERM`, then `SIGKILL` after three seconds. A process that moves to its own process
  group gets neither.
- If a client closes its side of the connection before it has the response, Upstream waits until the
  target has sent nothing for five seconds. It then ends the request. A client that left holds one of
  the 48 connections for that long.
- If Upstream itself is killed with `SIGKILL` on Linux, its services keep running.
- Another program can take a service's port in the moment between Upstream choosing it and the service
  listening on it.
- There is no installer, and the executables are not signed.

## Test

```sh
blood check
blood lint
blood test
node --test tests/acceptance.test.mjs
```

The last command needs Node.js and tests the executable in `dist`. Set `UPSTREAM_EXECUTABLE` to test
another one.
