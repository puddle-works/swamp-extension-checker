# Change plan: swamp-extension-checker, spec version 1 to 2

Request: http://127.0.0.1:3002/requests/afb8c437-bf4f-4fad-be6b-5204a34921e3

Why it changed: Recorded after it was built, on 2026-11-11: the spec now says what swamp-extension-checker's recipe does. It needs an owner/name, and it answers "No licence file found." when there is nothing to show.

## What changed

- desiredOutcome, changed: A recipe in @puddleworks/recipes answers "does owner/name have a licence?" without calling the model. For the GitHub repository named in the question as owner/name, it says yes or no, gives the path of the licence file it found (LICENSE, LICENSE.md, LICENSE.txt, COPYING and the like, at the repository root) and, when GitHub recognises it, the licence's name (for example MIT). (was: A recipe in @puddleworks/recipes answers "Does this repository have a LICENSE file?" without calling the model. For the git repository of the current directory (or a GitHub repository named in the question), it says yes or no, gives the path of the licence file it found (LICENSE, LICENSE.md, LICENSE.txt, COPYING and the like, at the repository root) and, when GitHub recognises it, the licence's name (for example MIT).)
- scope.in, added: The question "does owner/name have a licence?" and the variants the recipe's pattern accepts: licence or license, "a" or "an", with or without "file", ending in ?, . or ! or nothing
- scope.in, added: The repository named in the question as owner/name
- scope.in, removed: The exact phrase "Does this repository have a LICENSE file?" and close variants ("does this repo have a licence?", "is there a LICENSE file?")
- scope.in, removed: The same question naming a GitHub repository (owner/name or a github.com URL)
- scope.in, removed: Without a named repository: the git repository the current directory is in, checked in its working tree at the root
- scope.out, added: Questions that name no owner/name, such as "Does this repository have a LICENSE file?" or a github.com URL; the recipe does not check the current directory's git repository
- assumptions, removed: "This repository" means the git repository of the directory the question is asked from
- acceptanceCriteria, changed: AC1: Asked "does owner/name have a licence?" about a GitHub repository with LICENSE at the root of its default branch, the answer is yes and names LICENSE (was: AC1: Asked "Does this repository have a LICENSE file?" in a git repository with LICENSE at its root, the answer is yes and names LICENSE)
- acceptanceCriteria, changed: AC2: Asked about a GitHub repository with no licence file at the root of its default branch, the answer is "No licence file found." (was: AC2: In a git repository with no licence file at its root, the answer is no)
- acceptanceCriteria, changed: AC5: A question that names no owner/name, such as "Does this repository have a LICENSE file?", does not match the recipe, so the recipe neither answers it nor checks the current directory (was: AC5: Asked outside any git repository with no repository named, the answer says the current directory is not in a git repository, and calls no model)
- recipe.examples, added: does puddle-works/puddleworks-capture have a license file?
- recipe.examples, removed: Does this repository have a LICENSE file?

## What it affects

- desiredOutcome: Check specification.purpose and output in spec/app-spec.json, and the app's CLAUDE.md and README, still match.
- scope.in: New work in scope needs code and tests; work taken out of scope needs its code and tests removed.
- scope.out: spec/app-spec.json's outOfScope now follows it. Anything it lists must not be in the app; anything it no longer lists may now be built.
- assumptions: Check the code doesn't rely on an assumption that was removed.
- acceptanceCriteria: Write a test (or a manual check) for each added or changed criterion first, and drop the tests of a removed one. spec/acceptance.json is rewritten in review.
- recipe.examples: spec/app-spec.json's recipe now follows it. Widen or narrow the recipe workflow's pattern; readiness checks each phrase again.

## Every revision

- Agree with the user any change to inputs, settings, output or delivery in spec/app-spec.json; do not guess.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Bump the manifest's version.
- Change the finished code only where this plan says; keep everything else as it is.
