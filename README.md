# Deterministic check: Does this repository have a LICENSE file?

Say whether a git repository has a licence file at its root, which file it is, and the licence's SPDX name when GitHub reports one.

## For the user

Your builder will show you where to run it. Each run asks for the values below.

| What to enter | Kind | Default |
|---|---|---|
| A GitHub repository as owner/name or a github.com URL. Empty means check path instead. | string | empty |
| A local directory; the git repository it is in is checked at its working-tree root. Used when repo is empty. | string | `"."` |

**You get:** One record: whether the repository has a licence file at its root, the file's path (or none), the licence's SPDX name when GitHub reports one, and where it was checked (the local working tree or the GitHub default branch). Outside a git repository it says so instead.

## For the builder

Built by puddleworks-factory from the app spec `swamp-extension-checker`. The
agreed request and the app spec are in [`spec/`](spec/) in the source repo:
request `afb8c437-bf4f-4fad-be6b-5204a34921e3`, version 2, hash
`8aae9dc473d447519b01efa46807da9be0fa8a40d873625ec20aec5f63989b3b`.
Out of scope: judging whether a licence is suitable, licence files below the
root, licence headers and package-manifest fields, adding or changing a
licence file, and router questions that name no owner/name.

- Extension: `@puddleworks/swamp-extension-checker` in `extensions/models/swamp_extension_checker.ts`
- Entry point: workflow `@puddleworks/swamp-extension-checker` in
  `workflows/workflow-swamp-extension-checker.yaml`
- Delivery method: `workflow_form`

Create the model instance the workflow runs:

```bash
swamp model create @puddleworks/swamp-extension-checker swamp-extension-checker-model
```

Run it:

```bash
swamp workflow run @puddleworks/swamp-extension-checker
swamp workflow run @puddleworks/swamp-extension-checker --input repo=owner/name
```

A local check needs `git` on the `PATH`. A GitHub check, and the SPDX name for a
local repository whose origin is on GitHub, needs `gh` signed in.

### What counts as a licence file

A file at the root named LICENSE, LICENCE or COPYING, in any case, with or
without `.md`, `.txt` or `.rst`. A folder with one of those names does not
count.

- **A link counts when it leads to a file inside the repository.** For example,
  `LICENSE -> docs/LICENSE.txt` is a yes that names `LICENSE`. A link to a
  folder, to nothing, out of the repository or into `.git` does not count, on
  GitHub and locally. Nor does a local link that cannot be followed, such as a
  loop or one through a folder it may not read; a real licence file next to it
  still answers.
- **On GitHub, the check reads the whole root.** It asks for the default
  branch's root tree, which has no 1000-entry limit. If GitHub still cuts the
  listing short, the run logs a warning that names the repository and branch.
  When no licence file is in the part it listed, the answer says the listing was
  cut short instead of "No licence file found.".

The reasons are in
[ADR 0001](docs/adr/0001-read-the-root-tree-and-follow-links-inside-the-repo.md).

The package is also a recipe pack for `@puddleworks/recipes`: the workflow
`@puddleworks/swamp-extension-checker-licence-recipe` answers "does owner/name
have a licence?" from the router. It covers only a repository named as
owner/name, not a github.com URL or "this repository", because the router runs
recipes in its own repo rather than the one the question was asked from. When
there is no licence file it answers "No licence file found.".

Test it:

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/swamp_extension_checker.ts
$DENO test --allow-read --allow-write extensions/models/
```
