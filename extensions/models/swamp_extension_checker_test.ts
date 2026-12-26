/**
 * Tests for @puddleworks/swamp-extension-checker.
 *
 * Run with the "Test it" command in README.md.
 *
 * @module
 */
import { assertEquals } from "jsr:@std/assert@1.0.19";
import { assertSpyCallArgs, stub } from "jsr:@std/testing@1.0.21/mock";
import {
  behaviour,
  type GlobalArgs,
  model,
  ResultSchema,
  RunArgsSchema,
} from "./swamp_extension_checker.ts";

/** Values for the required inputs. */
const REQUIRED = {};

/**
 * Placeholders that only need to pass the schema: these tests stub `run`.
 * Tests of the real behaviour call `run` with working settings of their own.
 */
const SETTINGS: GlobalArgs = {};

Deno.test("model type matches the app spec", () => {
  assertEquals(model.type, "@puddleworks/swamp-extension-checker");
});

Deno.test("run arguments are exactly the specification inputs", () => {
  assertEquals(Object.keys(RunArgsSchema.shape).sort(), ["path", "repo"]);
});

Deno.test("run arguments apply the specification defaults", () => {
  assertEquals(RunArgsSchema.parse(REQUIRED), { repo: "", path: "." });
});

Deno.test("run arguments reject values of the wrong type", () => {
  const wrong: Array<[string, unknown]> = [
    ["repo", 1],
    ["path", 1],
  ];
  for (const [name, value] of wrong) {
    assertEquals(
      RunArgsSchema.safeParse({ ...REQUIRED, [name]: value }).success,
      false,
      name,
    );
  }
});

Deno.test("run writes one result resource with the arguments it ran with", async () => {
  using runStub = stub(behaviour, "run", () => Promise.resolve([]));
  const args = RunArgsSchema.parse(REQUIRED);
  const writes: Array<{ specName: string; data: Record<string, unknown> }> = [];
  const out = await model.methods.run.execute(args, {
    globalArgs: SETTINGS,
    writeResource: (specName, name, data) => {
      writes.push({ specName, data });
      return Promise.resolve({ name });
    },
  });
  assertEquals(out.dataHandles.length, 1);
  assertSpyCallArgs(runStub, 0, [args, SETTINGS]);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].specName, "result");
  assertEquals(writes[0].data.args, args);
  assertEquals(ResultSchema.safeParse(writes[0].data).success, true);
});

// ---- The licence check ----

import { assert, assertRejects } from "jsr:@std/assert@1.0.19";
import { parse as parseYaml } from "jsr:@std/yaml@1.0.10";
import {
  io,
  type Licence,
  run,
  type RunArgs,
} from "./swamp_extension_checker.ts";

/** A temp directory with `.git` and the given root files; removed after `fn`. */
async function withRepo(
  files: string[],
  fn: (root: string) => Promise<void>,
  gitFile = false,
): Promise<void> {
  const root = await Deno.makeTempDir();
  try {
    if (gitFile) {
      await Deno.writeTextFile(`${root}/.git`, "gitdir: /elsewhere\n");
    } else await Deno.mkdir(`${root}/.git`);
    for (const f of files) {
      const dir = f.includes("/")
        ? `${root}/${f.slice(0, f.lastIndexOf("/"))}`
        : root;
      await Deno.mkdir(dir, { recursive: true });
      await Deno.writeTextFile(`${root}/${f}`, "text\n");
    }
    await fn(root);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
}

/** Swap `io` for fakes: GitHub answers come from `github`, the origin from `origin`. */
function fakeIo(
  github: Record<string, unknown> = {},
  origin: string | null = null,
) {
  const calls: string[] = [];
  const gh = stub(io, "github", (path: string) => {
    calls.push(path);
    return Promise.resolve(path in github ? github[path] : null);
  });
  const or = stub(io, "originUrl", () => Promise.resolve(origin));
  return {
    calls,
    [Symbol.dispose]() {
      gh.restore();
      or.restore();
    },
  };
}

async function check(args: Partial<RunArgs>): Promise<Licence> {
  const items = await run(RunArgsSchema.parse(args), SETTINGS);
  assertEquals(items.length, 1);
  return items[0];
}

Deno.test("a LICENSE at the root of the local repository is a yes that names it", async () => {
  using _io = fakeIo();
  await withRepo(["LICENSE", "README.md"], async (root) => {
    const r = await check({ path: root });
    assertEquals(r.found, true);
    assertEquals(r.inGitRepository, true);
    assertEquals(r.file, "LICENSE");
    assertEquals(r.checked, "local");
    assertEquals(r.repository, await Deno.realPath(root));
    assertEquals(r.answer, "Yes: LICENSE.");
  });
});

Deno.test("no licence file at the root of the local repository gets the same answer", async () => {
  using _io = fakeIo();
  await withRepo(["README.md"], async (root) => {
    const r = await check({ path: root });
    assertEquals(r.found, false);
    assertEquals(r.inGitRepository, true);
    assertEquals(r.file, null);
    assertEquals(r.answer, "No licence file found.");
  });
});

Deno.test("AC3: LICENSE.md, licence.txt and COPYING count and are named", async () => {
  using _io = fakeIo();
  for (
    const name of [
      "LICENSE.md",
      "licence.txt",
      "COPYING",
      "License.rst",
      "LICENCE",
    ]
  ) {
    await withRepo([name], async (root) => {
      const r = await check({ path: root });
      assertEquals([r.found, r.file], [true, name], name);
    });
  }
});

Deno.test("AC3: other extensions and licence files below the root do not count", async () => {
  using _io = fakeIo();
  await withRepo(
    ["LICENSE.pdf", "docs/LICENSE", "LICENSES/MIT.txt"],
    async (root) => {
      const r = await check({ path: root });
      assertEquals([r.found, r.file], [false, null]);
    },
  );
});

Deno.test("AC3: a directory named LICENSE is not a licence file", async () => {
  using _io = fakeIo();
  await withRepo(["LICENSE/MIT.txt"], async (root) => {
    assertEquals((await check({ path: root })).found, false);
  });
});

Deno.test("a path inside the repository is checked at the repository's root", async () => {
  using _io = fakeIo();
  await withRepo(["LICENSE", "src/main.ts"], async (root) => {
    const r = await check({ path: `${root}/src` });
    assertEquals([r.found, r.file, r.repository], [
      true,
      "LICENSE",
      await Deno.realPath(root),
    ]);
  });
});

Deno.test("a worktree, whose .git is a file, is a git repository", async () => {
  using _io = fakeIo();
  await withRepo(["COPYING"], async (root) => {
    const r = await check({ path: root });
    assertEquals([r.inGitRepository, r.file], [true, "COPYING"]);
  }, true);
});

Deno.test("a local repository whose origin is on GitHub gets the SPDX name when GitHub's file is the same", async () => {
  using _io = fakeIo(
    {
      "repos/acme/tool/license": {
        path: "LICENSE",
        license: { spdx_id: "MIT" },
      },
    },
    "git@github.com:acme/tool.git",
  );
  await withRepo(["LICENSE"], async (root) => {
    const r = await check({ path: root });
    assertEquals([r.file, r.spdx, r.answer], [
      "LICENSE",
      "MIT",
      "Yes: LICENSE (MIT).",
    ]);
  });
});

Deno.test("a local licence file GitHub does not report has no SPDX name", async () => {
  using _io = fakeIo(
    {
      "repos/acme/tool/license": {
        path: "COPYING",
        license: { spdx_id: "GPL-3.0" },
      },
    },
    "https://github.com/acme/tool",
  );
  await withRepo(["LICENSE.md"], async (root) => {
    assertEquals((await check({ path: root })).spdx, null);
  });
});

Deno.test("AC4: puddle-works/swamp-for-everything, named, is answered from GitHub", async () => {
  // Its real root on 2026-10-30, which has no licence file.
  using fake = fakeIo({
    ...githubRoot("puddle-works/swamp-for-everything", [
      { name: ".gitignore", type: "file" },
      { name: "README.md", type: "file" },
      { name: "docs", type: "dir" },
      { name: "mod-blog.md", type: "file" },
      { name: "spikes", type: "dir" },
    ]),
  });
  const r = await check({ repo: "puddle-works/swamp-for-everything" });
  assertEquals(r, {
    found: false,
    inGitRepository: true,
    file: null,
    spdx: null,
    checked: "github",
    repository: "puddle-works/swamp-for-everything",
    answer: "No licence file found.",
  });
  assert(
    fake.calls.every((c) =>
      c.startsWith("repos/puddle-works/swamp-for-everything")
    ),
  );
});

Deno.test("AC1: a named GitHub repository with LICENSE is a yes that names it, with GitHub's SPDX name", async () => {
  using _io = fakeIo({
    ...githubRoot("acme/tool", [
      { name: "LICENSE", type: "file" },
      { name: "README.md", type: "file" },
    ]),
    "repos/acme/tool/license": { path: "LICENSE", license: { spdx_id: "MIT" } },
  });
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.found, r.file, r.spdx, r.checked, r.answer], [
    true,
    "LICENSE",
    "MIT",
    "github",
    "Yes: LICENSE (MIT).",
  ]);
});

Deno.test("AC2: a named GitHub repository with no licence file is answered with the recipe's empty text", async () => {
  using _io = fakeIo(
    githubRoot("acme/tool", [{ name: "README.md", type: "file" }]),
  );
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.found, r.file], [false, null]);
  assertEquals(r.answer, "No licence file found.");
  assertEquals(r.answer, (await recipe()).empty);
});

Deno.test("AC3: on GitHub, LICENSE.md, licence.txt and COPYING count and are named", async () => {
  for (const name of ["LICENSE.md", "licence.txt", "COPYING"]) {
    using _io = fakeIo({
      ...githubRoot("acme/tool", [{ name, type: "file" }]),
      "repos/acme/tool/license": {
        path: name,
        license: { spdx_id: "NOASSERTION" },
      },
    });
    const r = await check({ repo: "acme/tool" });
    assertEquals(
      [r.found, r.file, r.answer],
      [true, name, `Yes: ${name}.`],
      name,
    );
  }
});

Deno.test("a github.com URL names the same repository", async () => {
  using fake = fakeIo(githubRoot("acme/tool", []));
  const r = await check({ repo: "https://github.com/acme/tool.git" });
  assertEquals([r.repository, r.found, r.answer], [
    "acme/tool",
    false,
    "No licence file found.",
  ]);
  assert(fake.calls.includes("repos/acme/tool/git/trees/main"));
});

Deno.test("AC4: GitHub's NOASSERTION is no SPDX name, and a licence directory does not count", async () => {
  using _io = fakeIo({
    ...githubRoot("acme/tool", [
      { name: "LICENSE", type: "dir" },
      { name: "COPYING.txt", type: "file" },
    ]),
    "repos/acme/tool/license": {
      path: "COPYING.txt",
      license: { spdx_id: "NOASSERTION" },
    },
  });
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.file, r.spdx, r.answer], [
    "COPYING.txt",
    null,
    "Yes: COPYING.txt.",
  ]);
});

Deno.test("a repository GitHub cannot find is an error, not a no", async () => {
  using _io = fakeIo({});
  await assertRejects(
    () => check({ repo: "acme/missing" }),
    Error,
    "acme/missing",
  );
});

Deno.test("an empty GitHub repository, whose root tree GitHub answers 404 or 409 for, is a no", async () => {
  using _io = fakeIo({
    "repos/acme/empty": { full_name: "acme/empty", default_branch: "main" },
  });
  const r = await check({ repo: "acme/empty" });
  assertEquals([r.found, r.file, r.answer], [
    false,
    null,
    "No licence file found.",
  ]);
});

Deno.test("a repo that is neither owner/name nor a github.com URL is refused", async () => {
  using fake = fakeIo();
  await assertRejects(() => check({ repo: "not a repo" }), Error, "owner/name");
  assertEquals(fake.calls, []);
});

Deno.test("outside any git repository it says so and asks GitHub nothing", async () => {
  using fake = fakeIo();
  const dir = await Deno.makeTempDir();
  try {
    const r = await check({ path: dir });
    assertEquals(r.inGitRepository, false);
    assertEquals(r.found, false);
    assertEquals(
      r.answer,
      `${await Deno.realPath(dir)} is not in a git repository.`,
    );
    assertEquals(fake.calls, []);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("a path that does not exist is an error", async () => {
  using _io = fakeIo();
  await assertRejects(
    () => check({ path: "/no/such/dir/at/all" }),
    Error,
    "/no/such/dir/at/all",
  );
});

Deno.test("a local check changes nothing in the repository", async () => {
  using fake = fakeIo();
  await withRepo(["LICENSE", "src/a.ts"], async (root) => {
    const before = await listTree(root);
    await check({ path: root });
    assertEquals(await listTree(root), before);
    assertEquals(fake.calls, []);
  });
});

async function listTree(dir: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for await (const e of Deno.readDir(dir)) {
    const p = `${prefix}${e.name}`;
    out.push(p);
    if (e.isDirectory) out.push(...await listTree(`${dir}/${e.name}`, `${p}/`));
  }
  return out.sort();
}

interface Workflow {
  name: string;
  tags: Record<string, string>;
  inputs: { properties: Record<string, unknown> };
  jobs: Array<{ steps: Array<{ task: Record<string, unknown> }> }>;
}

/** A workflow under workflows/, parsed. */
async function workflow(file: string): Promise<Workflow> {
  const url = new URL(`../../workflows/${file}`, import.meta.url);
  return parseYaml(await Deno.readTextFile(url)) as Workflow;
}

const RECIPE_FILE = "workflow-swamp-extension-checker-licence-recipe.yaml";

/** The recipe the recipe workflow carries for @puddleworks/recipes. */
async function recipe(): Promise<Record<string, unknown>> {
  return JSON.parse((await workflow(RECIPE_FILE)).tags.puddlerouterRecipe);
}

Deno.test("the recipe workflow has the one step @puddleworks/recipes can run", async () => {
  // The router takes the method and definition from a single model_method step,
  // and refuses a step input that is neither a fixed word nor a declared capture.
  const wf = await workflow(RECIPE_FILE);
  const steps = wf.jobs.flatMap((j) => j.steps);
  assertEquals(steps.length, 1);
  const task = steps[0].task;
  assertEquals(task.type, "model_method");
  assertEquals(task.methodName, "run");
  assertEquals(task.modelIdOrName, "swamp-extension-checker-model");
  assertEquals(task.inputs, { repo: "${{ inputs.repo }}" });
  assertEquals(Object.keys(wf.inputs.properties), ["repo"]);
  assertEquals(wf.name, "@puddleworks/swamp-extension-checker-licence-recipe");
});

Deno.test("the form workflow carries no recipe, so it keeps its path input", async () => {
  const wf = await workflow("workflow-swamp-extension-checker.yaml");
  assertEquals(wf.tags.puddlerouterRecipe, undefined);
  assertEquals(Object.keys(wf.inputs.properties).sort(), ["path", "repo"]);
});

Deno.test("the manifest packages both workflows", async () => {
  const url = new URL("../../manifest.yaml", import.meta.url);
  const m = parseYaml(await Deno.readTextFile(url)) as { workflows: string[] };
  assertEquals(
    m.workflows.sort(),
    [RECIPE_FILE, "workflow-swamp-extension-checker.yaml"].sort(),
  );
});

Deno.test("AC6: the recipe calls this extension's run method and reads its result", async () => {
  const r = await recipe();
  assertEquals(r.extension, "@puddleworks/swamp-extension-checker");
  assertEquals(r.dataName, "result");
  assertEquals(r.inputs, { repo: { capture: 1, as: "repo" } });
  assertEquals(r.each, { path: "items", line: "{answer}" });
});

Deno.test("the recipe's answer when there is nothing to show is the agreed spec's whenEmpty", async () => {
  // Capture releases a request only when the published recipe's empty is
  // exactly the agreed whenEmpty (puddleworks-capture#27, #28).
  assertEquals((await recipe()).empty, "No licence file found.");
});

Deno.test("AC5: the recipe matches the spec's named-repository phrasings and no others", async () => {
  const pattern = new RegExp((await recipe()).pattern as string, "i");
  for (
    const phrase of [
      "does puddle-works/swamp-for-everything have a licence?",
      "does puddle-works/puddleworks-capture have a license file?",
      "Does puddle-works/swamp-for-everything have a LICENSE file?",
      "does acme/tool have a license",
    ]
  ) {
    const m = phrase.match(pattern);
    assert(m, phrase);
    assert(/^[\w.-]+\/[\w.-]+$/.test(m[1]), phrase);
  }
  for (
    const phrase of [
      "does acme/tool have a licence and a readme?",
      "add a licence to acme/tool",
      "Does this repository have a LICENSE file?",
      "does https://github.com/acme/tool have a licence?",
    ]
  ) {
    assertEquals(pattern.test(phrase), false, phrase);
  }
});

Deno.test("the manifest labels it a read-only recipe pack", async () => {
  const url = new URL("../../manifest.yaml", import.meta.url);
  const m = parseYaml(await Deno.readTextFile(url)) as { labels?: string[] };
  assertEquals([...(m.labels ?? [])].sort(), [
    "effects-read",
    "puddlerouter-recipe",
  ]);
});

// ---- Linked licence files (#10) and long root listings (#11) ----

/**
 * GitHub's answers for a repository whose default branch is `main`: the
 * repository, and the root tree with the given entries, as GitHub lists them
 * (a file is a blob, a link a blob with mode 120000, a folder a tree).
 */
function githubRoot(
  repo: string,
  entries: Array<
    { name: string; type: "file" | "dir" | "symlink" | "executable" }
  >,
  truncated = false,
  branch = "main",
): Record<string, unknown> {
  const tree = entries.map(({ name, type }) =>
    type === "dir" ? { path: name, mode: "040000", type: "tree" } : {
      path: name,
      mode: type === "symlink"
        ? "120000"
        : type === "executable"
        ? "100755"
        : "100644",
      type: "blob",
    }
  );
  return {
    [`repos/${repo}`]: { full_name: repo, default_branch: branch },
    [`repos/${repo}/git/trees/${encodeURIComponent(branch)}`]: {
      tree,
      truncated,
    },
  };
}

Deno.test("#10: a local LICENSE that links to a file in the repository is the licence file", async () => {
  using _io = fakeIo();
  await withRepo(["docs/LICENSE.txt"], async (root) => {
    await Deno.symlink("docs/LICENSE.txt", `${root}/LICENSE`);
    const r = await check({ path: root });
    assertEquals([r.found, r.file, r.answer], [
      true,
      "LICENSE",
      "Yes: LICENSE.",
    ]);
  });
});

Deno.test("#10: a local link to a folder, to nothing or out of the repository is not a licence file", async () => {
  using _io = fakeIo();
  const outside = await Deno.makeTempDir();
  try {
    await Deno.writeTextFile(`${outside}/LICENSE`, "text\n");
    for (
      const [why, target] of [
        ["a folder", "docs"],
        ["nothing", "docs/missing.txt"],
        ["a file outside the repository", `${outside}/LICENSE`],
      ]
    ) {
      await withRepo(["docs/README.md"], async (root) => {
        await Deno.symlink(target, `${root}/LICENSE`);
        const r = await check({ path: root });
        assertEquals([r.found, r.file], [false, null], why);
      });
    }
  } finally {
    await Deno.remove(outside, { recursive: true });
  }
});

Deno.test("#10: on GitHub, a LICENSE that links to a file in the repository is the licence file", async () => {
  using fake = fakeIo({
    // The contents listing, which the check no longer reads, calls it a symlink.
    "repos/acme/tool/contents/": [{ name: "LICENSE", type: "symlink" }],
    ...githubRoot("acme/tool", [{ name: "LICENSE", type: "symlink" }]),
    // GitHub follows a link to a file in the repository and answers with that file.
    "repos/acme/tool/contents/LICENSE?ref=main": {
      type: "file",
      path: "docs/LICENSE.txt",
    },
    "repos/acme/tool/license": { path: "LICENSE", license: { spdx_id: "MIT" } },
  });
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.found, r.file, r.spdx, r.answer], [
    true,
    "LICENSE",
    "MIT",
    "Yes: LICENSE (MIT).",
  ]);
  assert(fake.calls.includes("repos/acme/tool/contents/LICENSE?ref=main"));
});

Deno.test("#10: on GitHub, a link GitHub does not follow to a file is not a licence file", async () => {
  // GitHub describes the link itself when it leads to a folder, to nothing or
  // out of the repository.
  for (const target of ["docs", "docs/missing.txt", "../LICENSE"]) {
    using _io = fakeIo({
      ...githubRoot("acme/tool", [{ name: "LICENSE", type: "symlink" }]),
      "repos/acme/tool/contents/LICENSE?ref=main": { type: "symlink", target },
    });
    const r = await check({ repo: "acme/tool" });
    assertEquals([r.found, r.file, r.answer], [
      false,
      null,
      "No licence file found.",
    ], target);
  }
});

Deno.test("#11: a licence file after the first 1000 root entries is found", async () => {
  const names = Array.from(
    { length: 1000 },
    (_, i) => `file-${String(i).padStart(4, "0")}.txt`,
  );
  using fake = fakeIo({
    // GitHub's contents listing stops at 1000 entries, before LICENSE.
    "repos/acme/big/contents/": names.map((name) => ({ name, type: "file" })),
    ...githubRoot("acme/big", [
      ...names.map((name) => ({ name, type: "file" as const })),
      { name: "LICENSE", type: "file" },
    ]),
  });
  const r = await check({ repo: "acme/big" });
  assertEquals([r.found, r.file], [true, "LICENSE"]);
  assert(fake.calls.includes("repos/acme/big/git/trees/main"));
});

Deno.test("#11: a root listing GitHub cuts short is logged as a warning", async () => {
  using _io = fakeIo(
    githubRoot("acme/huge", [{ name: "README.md", type: "file" }], true),
  );
  const { lines, logger } = recordingLogger();
  const items = await run(
    RunArgsSchema.parse({ repo: "acme/huge" }),
    SETTINGS,
    logger,
  );
  // Not the confident "No licence file found.": the rest of the root is unread.
  assertEquals([items[0].found, items[0].file], [false, null]);
  assertEquals(
    items[0].answer,
    "No licence file in the part of the root GitHub listed: it cut the listing of acme/huge on main short.",
  );
  const warn = lines.filter((l) => l.level === "warning");
  assertEquals(warn.length, 1);
  assertEquals(warn[0].props, { repository: "acme/huge", branch: "main" });
});

Deno.test("#11: a licence file in a root listing GitHub cuts short is still a yes", async () => {
  using _io = fakeIo(
    githubRoot("acme/huge", [{ name: "COPYING", type: "file" }], true),
  );
  const r = await check({ repo: "acme/huge" });
  assertEquals([r.found, r.file, r.answer], [true, "COPYING", "Yes: COPYING."]);
});

Deno.test("#11: a default branch with a slash is asked for by its encoded name", async () => {
  using fake = fakeIo({
    ...githubRoot(
      "acme/tool",
      [{ name: "LICENSE", type: "symlink" }],
      false,
      "release/2026",
    ),
    "repos/acme/tool/contents/LICENSE?ref=release%2F2026": { type: "file" },
    "repos/acme/tool/license": { path: "LICENSE", license: { spdx_id: "MIT" } },
  });
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.found, r.file, r.spdx], [true, "LICENSE", "MIT"]);
  assertEquals(fake.calls, [
    "repos/acme/tool",
    "repos/acme/tool/git/trees/release%2F2026",
    "repos/acme/tool/contents/LICENSE?ref=release%2F2026",
    "repos/acme/tool/license",
  ]);
});

Deno.test("on GitHub, an executable licence file (mode 100755) counts", async () => {
  using _io = fakeIo(
    githubRoot("acme/tool", [{ name: "LICENSE", type: "executable" }]),
  );
  const r = await check({ repo: "acme/tool" });
  assertEquals([r.found, r.file], [true, "LICENSE"]);
});

Deno.test("#10: a local link that cannot be followed is skipped, and a real licence file still answers", async () => {
  using _io = fakeIo();
  for (
    const [why, target] of [
      ["a loop", "LICENSE"],
      ["a path through a file", "COPYING/LICENSE.txt"],
      ["a folder it may not read", "locked/LICENSE.txt"],
    ]
  ) {
    await withRepo(["COPYING", "locked/LICENSE.txt"], async (root) => {
      await Deno.symlink(target, `${root}/LICENSE`);
      await Deno.chmod(`${root}/locked`, 0o000);
      try {
        const r = await check({ path: root });
        assertEquals([r.found, r.file, r.answer], [
          true,
          "COPYING",
          "Yes: COPYING.",
        ], why);
      } finally {
        await Deno.chmod(`${root}/locked`, 0o755);
      }
    });
  }
});

Deno.test("#10: a local link to a sibling folder whose name starts with the repository's is outside it", async () => {
  using _io = fakeIo();
  await withRepo(["README.md"], async (root) => {
    const evil = `${root}-evil`;
    await Deno.mkdir(evil);
    try {
      await Deno.writeTextFile(`${evil}/LICENSE`, "text\n");
      await Deno.symlink(`${evil}/LICENSE`, `${root}/LICENSE`);
      const r = await check({ path: root });
      assertEquals([r.found, r.file], [false, null]);
    } finally {
      await Deno.remove(evil, { recursive: true });
    }
  });
});

Deno.test("#10: a local link into .git is not a licence file", async () => {
  using _io = fakeIo();
  await withRepo(["README.md"], async (root) => {
    await Deno.writeTextFile(`${root}/.git/LICENSE`, "text\n");
    await Deno.symlink(".git/LICENSE", `${root}/LICENSE`);
    const r = await check({ path: root });
    assertEquals([r.found, r.file], [false, null]);
  });
});

Deno.test("R1: a GitHub repository with no default branch, or an empty one, is an error", async () => {
  for (const meta of [{}, { default_branch: "" }]) {
    using fake = fakeIo({ "repos/acme/tool": meta });
    await assertRejects(
      () => check({ repo: "acme/tool" }),
      Error,
      "GitHub gave no default branch for acme/tool",
    );
    assertEquals(fake.calls, ["repos/acme/tool"], JSON.stringify(meta));
  }
});

Deno.test("R2: in a worktree, a LICENSE that links to its .git file is not a licence file", async () => {
  using _io = fakeIo();
  await withRepo(["README.md"], async (root) => {
    assert((await Deno.lstat(`${root}/.git`)).isFile);
    await Deno.symlink(".git", `${root}/LICENSE`);
    const r = await check({ path: root });
    assertEquals([r.found, r.file], [false, null]);
  }, true);
});

Deno.test("every test spec/acceptance.json names is a test of this extension", async () => {
  const acceptance = JSON.parse(
    await Deno.readTextFile(
      new URL("../../spec/acceptance.json", import.meta.url),
    ),
  );
  const named: string[] = JSON.stringify(acceptance).match(
    /"tests":\[[^\]]*\]/g,
  )!.flatMap((t) => JSON.parse(`{${t}}`).tests);
  assert(named.length > 0);
  const here = await Deno.readTextFile(new URL(import.meta.url)) +
    await Deno.readTextFile(new URL("./workflows_test.ts", import.meta.url));
  for (const name of named) {
    assert(
      here.includes(`Deno.test(${JSON.stringify(name)}`),
      `acceptance names a missing test: ${name}`,
    );
  }
});

// ---- The outside reads ----

/** Stand in for Deno.Command: each call gets the result `answer` gives for its command and args. */
function fakeCommand(
  answer: (
    cmd: string,
    args: string[],
  ) => { code: number; stdout?: string; stderr?: string },
) {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const enc = new TextEncoder();
  class FakeCommand {
    constructor(readonly cmd: string, readonly opts: { args: string[] }) {
      calls.push({ cmd, args: opts.args });
    }
    output() {
      const r = answer(this.cmd, this.opts.args);
      return Promise.resolve({
        success: r.code === 0,
        code: r.code,
        stdout: enc.encode(r.stdout ?? ""),
        stderr: enc.encode(r.stderr ?? ""),
      });
    }
  }
  const real = Deno.Command;
  const deno = Deno as unknown as { Command: unknown };
  deno.Command = FakeCommand;
  return { calls, [Symbol.dispose]: () => (deno.Command = real) };
}

Deno.test("io.github reads a path with gh api and parses the JSON", async () => {
  using cmd = fakeCommand(() => ({ code: 0, stdout: '{"path":"LICENSE"}' }));
  assertEquals(await io.github("repos/acme/tool/license"), { path: "LICENSE" });
  assertEquals(cmd.calls, [{
    cmd: "gh",
    args: [
      "api",
      "-H",
      "Accept: application/vnd.github+json",
      "repos/acme/tool/license",
    ],
  }]);
});

Deno.test("io.github is null when GitHub answers 404", async () => {
  using _cmd = fakeCommand(() => ({
    code: 1,
    stdout: '{"message":"Not Found","status":"404"}',
    stderr: "gh: Not Found (HTTP 404)",
  }));
  assertEquals(await io.github("repos/acme/missing"), null);
});

Deno.test("io.github is null when GitHub answers 409, as it does for an empty repository's tree", async () => {
  using _cmd = fakeCommand(() => ({
    code: 1,
    stdout: '{"message":"Git Repository is empty.","status":"409"}',
    stderr: "gh: Git Repository is empty. (HTTP 409)",
  }));
  assertEquals(await io.github("repos/acme/empty/git/trees/main"), null);
});

Deno.test("io.github throws on a 403, which is not an empty repository", async () => {
  using _cmd = fakeCommand(() => ({
    code: 1,
    stdout: '{"message":"Resource not accessible","status":"403"}',
    stderr: "gh: Resource not accessible (HTTP 403)",
  }));
  await assertRejects(
    () => io.github("repos/acme/tool/git/trees/main"),
    Error,
    "HTTP 403",
  );
});

Deno.test("io.github throws on any other failure, with gh's message", async () => {
  using _cmd = fakeCommand(() => ({
    code: 4,
    stderr: "To get started with GitHub CLI, please run:  gh auth login",
  }));
  await assertRejects(
    () => io.github("repos/acme/tool"),
    Error,
    "gh auth login",
  );
});

Deno.test("io.originUrl gives the origin URL, or null when there is none", async () => {
  {
    using cmd = fakeCommand(() => ({
      code: 0,
      stdout: "git@github.com:acme/tool.git\n",
    }));
    assertEquals(await io.originUrl("/r"), "git@github.com:acme/tool.git");
    assertEquals(cmd.calls, [{
      cmd: "git",
      args: ["-C", "/r", "remote", "get-url", "origin"],
    }]);
  }
  using _cmd = fakeCommand(() => ({
    code: 2,
    stderr: "error: No such remote 'origin'",
  }));
  assertEquals(await io.originUrl("/r"), null);
});

// ---- Logging ----

interface Logged {
  level: string;
  message: string;
  props: Record<string, unknown>;
}

/** A logger that keeps what it is given. */
function recordingLogger() {
  const lines: Logged[] = [];
  const at = (level: string) =>
  (
    message: string,
    props: Record<string, unknown> = {},
  ) => {
    lines.push({ level, message, props });
  };
  return { lines, logger: { info: at("info"), warning: at("warning") } };
}

Deno.test("run logs what it checks and what it found", async () => {
  using _io = fakeIo({
    ...githubRoot("acme/tool", [{ name: "LICENSE", type: "file" }]),
    "repos/acme/tool/license": { path: "LICENSE", license: { spdx_id: "MIT" } },
  });
  const { lines, logger } = recordingLogger();
  await model.methods.run.execute(RunArgsSchema.parse({ repo: "acme/tool" }), {
    globalArgs: SETTINGS,
    logger,
    writeResource: (_s, name) => Promise.resolve({ name }),
  });
  assertEquals(lines.map((l) => l.level), ["info", "info"]);
  assertEquals(lines[0].props, { where: "github", repository: "acme/tool" });
  assertEquals(lines[1].props, { answer: "Yes: LICENSE (MIT)." });
});

Deno.test("a failed SPDX lookup for a local repository is logged as a warning, and the answer stands", async () => {
  await withRepo(["LICENSE"], async (dir) => {
    using _or = stub(
      io,
      "originUrl",
      () => Promise.resolve("https://github.com/acme/tool"),
    );
    using _gh = stub(
      io,
      "github",
      () => Promise.reject(new Error("gh api failed: offline")),
    );
    const { lines, logger } = recordingLogger();
    const items = await run(
      RunArgsSchema.parse({ path: dir }),
      SETTINGS,
      logger,
    );
    assertEquals(items[0].answer, "Yes: LICENSE.");
    const warn = lines.filter((l) => l.level === "warning");
    assertEquals(warn.length, 1);
    assertEquals(warn[0].props, {
      repository: "acme/tool",
      error: "gh api failed: offline",
    });
  });
});

Deno.test("without git on the PATH, a local check still answers from the files, and says why there is no SPDX name", async () => {
  await withRepo(["LICENSE"], async (dir) => {
    using _or = stub(
      io,
      "originUrl",
      () => Promise.reject(new Deno.errors.NotFound("git not found")),
    );
    const { lines, logger } = recordingLogger();
    const items = await run(
      RunArgsSchema.parse({ path: dir }),
      SETTINGS,
      logger,
    );
    assertEquals(items[0].answer, "Yes: LICENSE.");
    const warn = lines.filter((l) => l.level === "warning");
    assertEquals(warn.length, 1);
    assertEquals(warn[0].props, {
      repository: items[0].repository,
      error: "git not found",
    });
  });
});
