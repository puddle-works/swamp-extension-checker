# 1. Read the root tree, and follow licence links only inside the repository

## Status

Proposed, 2026-12-26, for issues #10 and #11. It becomes accepted when the next
version is published.

## Context

Two gaps were found in the review of 2026.11.28.1.

- **#10:** a licence file that is a link, such as `LICENSE -> docs/LICENSE.txt`,
  was answered "No licence file found." The GitHub check kept only entries of
  type `file`, and the local check kept only `isFile` entries, so a link never
  counted.
- **#11:** the GitHub check read the root with `repos/{repo}/contents/`, which
  GitHub stops at 1000 entries. A licence file after the first 1000 would be
  missed.

The issue gives no rule for a link that leads out of the repository.

## Decision

- **The GitHub check reads the root tree of the default branch** with
  `repos/{repo}/git/trees/{branch}`, not recursive, with the branch name
  URL-encoded. The tree has no 1000-entry limit. When GitHub marks it
  `truncated`, the run logs a warning naming the repository and branch. A
  licence file in the part it listed is still a yes; when there is none, the
  answer says the listing was cut short rather than "No licence file found.",
  because the rest of the root was not read. GitHub answers 404 or 409 for an
  empty repository's tree; both mean an empty root. Any other failure, such as a
  403, is an error.
- **We did not ask `repos/{repo}/license` first.** GitHub's licence detection
  can name a file below the root, or none for a file it cannot classify, so it
  cannot decide what is at the root. It is still used for the SPDX name.
- **A link counts only when it leads to a file inside the repository.** On
  GitHub, the check asks `repos/{repo}/contents/{name}?ref={branch}` for each
  root entry with mode `120000` and a licence name; GitHub answers with the file
  only when the link leads to a file in the repository. Locally, the check
  resolves the link and keeps it only when it ends at a file under the
  repository's root.
- **A link to a folder, to nothing, out of the repository or into `.git` is not
  followed** and does not count. A file outside the repository is not part of
  what is published, so it cannot be the repository's licence, and `.git` holds
  git's own files, which GitHub never shows.
- **A local link that cannot be followed is skipped, not an error.** A loop, a
  path through a file, or a folder the check may not read means the link does
  not count; another licence file at the root still answers.

## Consequences

- A GitHub check now makes one more call per run (the repository, for its
  default branch), plus one per linked licence name at the root.
- The answer names the link, such as `LICENSE`, not the file it leads to.
- A licence kept outside the repository and linked in is answered "No licence
  file found.", even if the link works on the machine that made it.
