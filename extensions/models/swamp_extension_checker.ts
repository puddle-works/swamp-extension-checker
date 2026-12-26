/**
 * @puddleworks/swamp-extension-checker — Deterministic check: Does this repository have a LICENSE file?
 *
 * Say whether a git repository has a licence file at its root, which file it is, and the licence's SPDX name when GitHub reports one.
 *
 * Output: One record: whether the repository has a licence file at its root, the file's path (or none), the licence's SPDX name when GitHub reports one, and where it was checked (the local working tree or the GitHub default branch). Outside a git repository it says so instead.
 *
 * Out of scope:
 * - Judging whether the licence is suitable, valid or compatible with dependencies
 * - Licence files below the root, licence headers in source files and package-manifest licence fields
 * - Adding or changing a licence file
 * - The old Jev router registry (spikes/branch-protection-api/api/registry.ts in puddle-works/swamp-for-everything): puddlerouter's recipes now play that role
 * - Questions that name no owner/name, such as "Does this repository have a LICENSE file?" or a github.com URL; the recipe does not check the current directory's git repository
 *
 * Reads only: `git` for a local repository's origin, and `gh api` for a GitHub
 * repository's default branch, root tree, linked licence files and licence.
 *
 * @module
 */
import { z } from "npm:zod@4";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({});
/** The settings, as the run method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/** Arguments for `run` — one per specification input. */
export const RunArgsSchema = z.object({
  repo: z.string().default("").describe(
    "A GitHub repository as owner/name or a github.com URL. Empty means check path instead.",
  ),
  path: z.string().default(".").describe(
    "A local directory; the git repository it is in is checked at its working-tree root. Used when repo is empty.",
  ),
});
/** The inputs of one run. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

/** What one check found. */
export const LicenceSchema = z.object({
  found: z.boolean().describe("Whether there is a licence file at the root."),
  inGitRepository: z.boolean().describe(
    "False when the local path is not in a git repository.",
  ),
  file: z.string().nullable().describe(
    "The licence file's name at the root, or null.",
  ),
  spdx: z.string().nullable().describe(
    "The licence's SPDX id when GitHub reports one for this file.",
  ),
  checked: z.enum(["local", "github"]).describe(
    "The local working tree, or the GitHub default branch.",
  ),
  repository: z.string().describe(
    "The local repository's root, or owner/name on GitHub.",
  ),
  answer: z.string().describe("The answer as one sentence."),
});
/** What one check found. */
export type Licence = z.infer<typeof LicenceSchema>;

/**
 * One run's result. One record: whether the repository has a licence file at its root, the file's path (or none), the licence's SPDX name when GitHub reports one, and where it was checked (the local working tree or the GitHub default branch). Outside a git repository it says so instead.
 */
export const ResultSchema = z.object({
  args: RunArgsSchema,
  items: z.array(LicenceSchema),
  ranAt: z.iso.datetime(),
});
/** One run's result, as written to the result resource. */
export type Result = z.infer<typeof ResultSchema>;

/**
 * The two outside reads, swapped out by the tests. Both only read.
 * `github` returns the parsed JSON of a GitHub REST API path, or null when
 * GitHub answers 404, or 409 as it does for an empty repository's tree;
 * `originUrl` returns the local repository's `origin` URL, or null when it
 * has none.
 */
export const io = {
  async github(path: string): Promise<unknown> {
    // `path` is built from an owner/name that matched OWNER_NAME, and the
    // arguments go to gh as a list, never through a shell.
    // swamp-quality-ignore deno-command
    const out = await new Deno.Command("gh", {
      args: ["api", "-H", "Accept: application/vnd.github+json", path],
      stdout: "piped",
      stderr: "piped",
    }).output();
    const text = new TextDecoder().decode(out.stdout);
    if (out.success) return JSON.parse(text);
    if (
      /"status":\s*"40[49]"|HTTP 40[49]/.test(
        text + new TextDecoder().decode(out.stderr),
      )
    ) {
      return null;
    }
    throw new Error(
      `gh api ${path} failed: ${new TextDecoder().decode(out.stderr).trim()}`,
    );
  },
  async originUrl(root: string): Promise<string | null> {
    // `root` is a real directory found by gitRoot; no shell is involved.
    // swamp-quality-ignore deno-command
    const out = await new Deno.Command("git", {
      args: ["-C", root, "remote", "get-url", "origin"],
      stdout: "piped",
      stderr: "null",
    }).output();
    return out.success ? new TextDecoder().decode(out.stdout).trim() : null;
  },
};

/** Where run reports what it checks and found; swamp passes its LogTape logger. */
export interface Logger {
  info(message: string, props?: Record<string, unknown>): void;
  warning(message: string, props?: Record<string, unknown>): void;
}

const QUIET: Logger = { info() {}, warning() {} };

/** A root file named LICENSE, LICENCE or COPYING, any case, with or without .md, .txt or .rst. */
const LICENCE_FILE = /^(?:licen[cs]e|copying)(?:\.(?:md|txt|rst))?$/i;

/** The answer when the root has no licence file: the recipe's `empty` text too. */
const NO_LICENCE = "No licence file found.";

const OWNER_NAME = /^([A-Za-z0-9-]+)\/([\w.-]+?)(?:\.git)?$/;
const GITHUB_URL =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+)\/([\w.-]+?)(?:\.git)?\/?(?:[?#].*)?$/;

/** owner/name from an owner/name or a github.com URL, or null. */
function ownerName(text: string): string | null {
  const m = text.trim().match(OWNER_NAME) ?? text.trim().match(GITHUB_URL);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** The licence file among the root's file names: GitHub's choice if it is one, else the first by name. */
function pickFile(names: string[], preferred: string | null): string | null {
  const matches = names.filter((n) => LICENCE_FILE.test(n)).sort();
  if (preferred && matches.includes(preferred)) return preferred;
  return matches[0] ?? null;
}

/** GitHub's licence for owner/name: its path and SPDX id (null for NOASSERTION or none). */
async function githubLicence(
  repo: string,
): Promise<{ path: string; spdx: string | null } | null> {
  const body = await io.github(`repos/${repo}/license`) as
    | { path?: string; license?: { spdx_id?: string | null } }
    | null;
  if (!body?.path) return null;
  const id = body.license?.spdx_id;
  return { path: body.path, spdx: id && id !== "NOASSERTION" ? id : null };
}

function answer(file: string | null, spdx: string | null): string {
  if (!file) return NO_LICENCE;
  return spdx ? `Yes: ${file} (${spdx}).` : `Yes: ${file}.`;
}

async function exists(path: string): Promise<boolean> {
  try {
    await Deno.lstat(path);
    return true;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return false;
    throw e;
  }
}

/** The nearest directory at or above `dir` that holds `.git` (a directory, or a worktree's file). */
async function gitRoot(dir: string): Promise<string | null> {
  let d = dir;
  while (true) {
    if (await exists(`${d}/.git`)) return d;
    const parent = d.replace(/\/[^/]+$/, "") || "/";
    if (parent === d) return null;
    d = parent;
  }
}

async function checkGithub(repo: string, log: Logger): Promise<Licence> {
  const meta = await io.github(`repos/${repo}`) as
    | { default_branch?: unknown }
    | null;
  if (meta === null) {
    throw new Error(`GitHub has no repository ${repo} that gh can see`);
  }
  const branch = meta.default_branch;
  if (typeof branch !== "string" || branch === "") {
    throw new Error(`GitHub gave no default branch for ${repo}`);
  }
  // The root tree lists every root entry; the contents listing stops at 1000
  // (#11). GitHub answers 404 or 409 for an empty repository's tree.
  const root = await io.github(
    `repos/${repo}/git/trees/${encodeURIComponent(branch)}`,
  ) as { tree?: unknown; truncated?: boolean } | null ?? { tree: [] };
  if (!Array.isArray(root.tree)) {
    throw new Error(`GitHub could not show the root of ${repo}`);
  }
  if (root.truncated) {
    log.warning(
      "GitHub cut short the root listing of {repository} on {branch}",
      { repository: repo, branch },
    );
  }
  const names: string[] = [];
  for (const e of root.tree as Array<{ path?: unknown; mode?: unknown }>) {
    if (typeof e.path !== "string" || !LICENCE_FILE.test(e.path)) continue;
    if (e.mode === "100644" || e.mode === "100755") names.push(e.path);
    else if (e.mode === "120000") {
      // GitHub answers with the file a link leads to only when it is a file in
      // the repository; a link to a folder, to nothing or out of the
      // repository comes back as the link itself (#10).
      const target = await io.github(
        `repos/${repo}/contents/${e.path}?ref=${encodeURIComponent(branch)}`,
      ) as { type?: unknown } | null;
      if (target?.type === "file") names.push(e.path);
    }
  }
  const licence = names.some((n) => LICENCE_FILE.test(n))
    ? await githubLicence(repo)
    : null;
  const file = pickFile(names, licence?.path ?? null);
  const spdx = file && licence?.path === file ? licence.spdx : null;
  return {
    found: file !== null,
    inGitRepository: true,
    file,
    spdx,
    checked: "github",
    repository: repo,
    // A cut-short listing cannot show there is no licence file (#11).
    answer: !file && root.truncated
      ? `No licence file in the part of the root GitHub listed: it cut the listing of ${repo} on ${branch} short.`
      : answer(file, spdx),
  };
}

/**
 * Whether the link `name` at `root` leads to a file inside `root`, outside
 * `.git` (#10). A link to a folder, to nothing, out of the repository or into
 * `.git` does not count, and nor does one that cannot be followed: a loop, a
 * path through a file, or a folder it may not read.
 */
async function linksToFileIn(root: string, name: string): Promise<boolean> {
  let target: string;
  try {
    target = await Deno.realPath(`${root}/${name}`);
  } catch (e) {
    if (
      e instanceof Deno.errors.NotFound ||
      e instanceof Deno.errors.FilesystemLoop ||
      e instanceof Deno.errors.NotADirectory ||
      e instanceof Deno.errors.PermissionDenied
    ) {
      return false;
    }
    throw e;
  }
  if (!target.startsWith(`${root}/`)) return false;
  // A worktree's .git is a file, so a link to it would otherwise count.
  if (target === `${root}/.git` || target.startsWith(`${root}/.git/`)) {
    return false;
  }
  return (await Deno.stat(target)).isFile;
}

async function checkLocal(path: string, log: Logger): Promise<Licence> {
  let dir: string;
  try {
    dir = await Deno.realPath(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) {
      throw new Error(`${path} does not exist`);
    }
    throw e;
  }
  const root = await gitRoot(dir);
  if (!root) {
    return {
      found: false,
      inGitRepository: false,
      file: null,
      spdx: null,
      checked: "local",
      repository: dir,
      answer: `${dir} is not in a git repository.`,
    };
  }
  const names: string[] = [];
  for await (const e of Deno.readDir(root)) {
    if (!LICENCE_FILE.test(e.name)) continue;
    if (e.isFile || (e.isSymlink && await linksToFileIn(root, e.name))) {
      names.push(e.name);
    }
  }
  const file = pickFile(names, null);
  let spdx: string | null = null;
  if (file) {
    // The SPDX name is extra: the local answer stands without it.
    let repo: string | null = null;
    try {
      const origin = await io.originUrl(root);
      repo = origin && GITHUB_URL.test(origin) ? ownerName(origin) : null;
    } catch (e) {
      log.warning("No SPDX name from GitHub for {repository}: {error}", {
        repository: root,
        error: (e as Error).message,
      });
    }
    if (repo) {
      try {
        const licence = await githubLicence(repo);
        if (licence?.path === file) spdx = licence.spdx;
      } catch (e) {
        log.warning("No SPDX name from GitHub for {repository}: {error}", {
          repository: repo,
          error: (e as Error).message,
        });
      }
    }
  }
  return {
    found: file !== null,
    inGitRepository: true,
    file,
    spdx,
    checked: "local",
    repository: root,
    answer: answer(file, spdx),
  };
}

/**
 * Say whether a git repository has a licence file at its root, which file it is, and the licence's SPDX name when GitHub reports one.
 *
 * With `repo` set, its default branch is checked on GitHub; otherwise the git
 * repository `path` is in is checked at its working-tree root. Reads only.
 */
export async function run(
  args: RunArgs,
  _settings: GlobalArgs,
  log: Logger = QUIET,
): Promise<Licence[]> {
  let found: Licence;
  if (args.repo.trim() !== "") {
    const repo = ownerName(args.repo);
    if (!repo) {
      throw new Error(
        `repo must be owner/name or a github.com URL, not "${args.repo}"`,
      );
    }
    log.info("Checking {repository} on {where}", {
      where: "github",
      repository: repo,
    });
    found = await checkGithub(repo, log);
  } else {
    log.info("Checking {repository} on {where}", {
      where: "local",
      repository: args.path,
    });
    found = await checkLocal(args.path, log);
  }
  log.info("{answer}", { answer: found.answer });
  return [found];
}

/** What the run method calls. Tests swap `run` here to check the wiring without the real behaviour. */
export const behaviour = { run };

interface MethodContext {
  globalArgs: GlobalArgs;
  logger?: Logger;
  writeResource: (
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<{ name: string }>;
}

/** The `@puddleworks/swamp-extension-checker` model: one `run` method that writes one result. */
export const model = {
  type: "@puddleworks/swamp-extension-checker",
  version: "2026.11.28.1",
  globalArguments: GlobalArgsSchema,
  // Moves existing instances' typeVersion along; the settings are unchanged.
  upgrades: [
    {
      toVersion: "2026.11.11.1",
      description:
        'The licence recipe answers "No licence file found." when there is nothing to show; no settings changed',
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.11.28.1",
      description:
        'A repository with no licence file is answered "No licence file found."; no settings changed',
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  resources: {
    result: {
      description:
        "One record: whether the repository has a licence file at its root, the file's path (or none), the licence's SPDX name when GitHub reports one, and where it was checked (the local working tree or the GitHub default branch). Outside a git repository it says so instead.",
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: 20,
    },
  },
  methods: {
    run: {
      description:
        "Say whether a git repository has a licence file at its root, which file it is, and the licence's SPDX name when GitHub reports one.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        const items = context.logger
          ? await behaviour.run(args, context.globalArgs, context.logger)
          : await behaviour.run(args, context.globalArgs);
        const result: Result = { args, items, ranAt: new Date().toISOString() };
        const handle = await context.writeResource("result", "result", result);
        return { dataHandles: [handle] };
      },
    },
  },
};
