# Repository guidance

- Run `pnpm run check` before you hand over a change. Use `pnpm run <script>`, not the shorthand.
- Turbo runs one task at a time. Declare task order in `turbo.json`, not in `pre*` scripts.
- Put shared dependency versions in the catalog in `pnpm-workspace.yaml`.
- Use Effect for runtime code and schemas. Implement platform services in `packages/cli/src/domains/node` and provide them in `packages/cli/src/main.ts`.
- Test Effect code with `@effect/vitest` and other code with Vitest. Keep tests in the package's `test` directory.
- Tests that need real files use a scoped temporary directory. Never write test output to the repository.
- `packages/contracts` holds only the schemas that cross a process boundary.
- List the CLI's runtime packages under `devDependencies`. `tsdown` bundles them into `dist/main.mjs`.
- `packages/cli` builds after `apps/dashboard` and copies its `dist` to `dist/dashboard`.
- `pnpm run package` needs Node.js 26.9 or later. Keep `build` and `check` working on the version in `.node-version`.
- `files` in `packages/cli/package.json` lists what npm ships. Update it and `test/npm-package.test.ts` when the build writes a new file.
- `compat/suite` tests the executable from outside. Do not import CLI source into it.
- Workspace packages resolve to source through the `@upstreamhq/dev.src` condition in `tsconfig.base.json`. Builds use `dist`.
- `tsdown` rewrites the `exports` field of `packages/*/package.json`. Commit the result.
- Add a changeset with `pnpm run changeset` for each change that users of `@upstreamhq/cli` can see.

## Route ownership model

`packages/cli/models/route-ownership.tla.ts` models an old process whose exit is handled after its replacement becomes ready. The exit handler may clear a route only if the exited generation still owns it. `packages/cli/src/features/instances/instance.ts` implements it. Keep the two in agreement when you change routing.

The model covers one service, two generations and one replacement. It checks safety only. It does not show that a replacement ever becomes ready or that the implementation matches the model.
