import { afterEach, describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import {
  cd,
  info,
  install,
  list,
  open,
  url,
  version,
} from "./methods.js";
import { SHELL_WRAPPER_MARKER_START } from "./helpers.js";

class ProcessExitError extends Error {}

const tmpDirs: string[] = [];

function makeTempDir(prefix = "ntrz-dir-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeRepoWithRemote(remoteUrl: string): string {
  const dir = makeTempDir("ntrz-repo-");
  fs.mkdirSync(path.join(dir, ".git"));
  fs.writeFileSync(
    path.join(dir, ".git", "config"),
    `[remote "origin"]\n\turl = ${remoteUrl}\n`,
  );
  return dir;
}

function setBranch(repoDir: string, branch: string) {
  fs.writeFileSync(
    path.join(repoDir, ".git", "HEAD"),
    `ref: refs/heads/${branch}\n`,
  );
}

function setRemoteDefaultBranch(
  repoDir: string,
  branch: string,
  remoteName = "origin",
) {
  const remoteDir = path.join(repoDir, ".git", "refs", "remotes", remoteName);
  fs.mkdirSync(remoteDir, { recursive: true });
  fs.writeFileSync(
    path.join(remoteDir, "HEAD"),
    `ref: refs/remotes/${remoteName}/${branch}\n`,
  );
}

function baseConfig(overrides: Partial<Config> = {}): Config {
  return {
    codefolders: ["/code"],
    lastRefreshed: new Date(),
    projects: [],
    editor: "code",
    last: null,
    autoCopy: false,
    ...overrides,
  };
}

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, "");
}

async function captureAll(fn: () => unknown) {
  const logs: string[] = [];
  const output: string[] = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  console.log = (...args: unknown[]) => {
    output.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
  return {
    logs,
    output,
    text: stripAnsi(logs.join("\n")),
    outputText: stripAnsi(output.join("\n")),
  };
}

async function runExpectingExit(fn: () => unknown): Promise<number | undefined> {
  const original = process.exit;
  let code: number | undefined;
  // @ts-ignore
  process.exit = (exitCode?: number) => {
    code = exitCode;
    throw new ProcessExitError();
  };
  try {
    await fn();
  } catch (err) {
    if (!(err instanceof ProcessExitError)) {
      throw err;
    }
  } finally {
    process.exit = original;
  }
  return code;
}

afterEach(() => {
  while (tmpDirs.length) {
    const dir = tmpDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

const sampleProjects: Project[] = [
  {
    name: "alpha",
    codeFolder: "/code",
    lastModified: new Date("2024-01-01T00:00:00Z"),
    index: 0,
  },
  {
    name: "beta",
    codeFolder: "/code",
    lastModified: new Date("2024-02-01T00:00:00Z"),
    index: 1,
  },
];

describe("version", () => {
  test("prints the tool name and the package version", async () => {
    const pkg = JSON.parse(
      fs
        .readFileSync(path.join(import.meta.dir, "..", "package.json"))
        .toString(),
    );
    const { text } = await captureAll(() => version());
    expect(text).toContain("ntrallazzu");
    expect(text).toContain("ntrz");
    expect(text).toContain(pkg.version);
  });
});

describe("info", () => {
  test("prints the last project, editor and code folders", async () => {
    const config = baseConfig({
      last: "/code/alpha",
      lastRefreshed: new Date(),
      editor: "vim",
      codefolders: ["/code", "/other"],
    });
    const { text } = await captureAll(() => info(config));
    expect(text).toContain("last project opened");
    expect(text).toContain("/code/alpha");
    expect(text).toContain("vim");
    expect(text).toContain("/code");
    expect(text).toContain("/other");
  });

  test("does not crash when no project was opened yet", async () => {
    const { text } = await captureAll(() => info(baseConfig({ last: null })));
    expect(text).toContain("last project opened");
  });
});

describe("list", () => {
  test("lists projects with their folder and dates", async () => {
    const { text } = await captureAll(() => list(baseConfig({ projects: sampleProjects }), []));
    expect(text).toContain("Projects in /code/:");
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
    expect(text).toContain("folder");
    expect(text).toContain("date:");
  });

  test("shows a simple list without dates", async () => {
    const { text } = await captureAll(() =>
      list(baseConfig({ projects: sampleProjects }), ["s"]),
    );
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
    expect(text).not.toContain("date:");
  });

  test("supports the 'simple' alias", async () => {
    const { text } = await captureAll(() =>
      list(baseConfig({ projects: sampleProjects }), ["simple"]),
    );
    expect(text).not.toContain("date:");
  });

  test("prints a message when there are no projects", async () => {
    const { text } = await captureAll(() => list(baseConfig(), []));
    expect(text).toContain("No projects found.");
  });

  test("errors when a query is specified without a term", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() => list(baseConfig(), ["q"]));
    });
    expect(code).toBe(1);
    expect(text).toContain("No search term specified");
  });

  test("filters projects by query term", async () => {
    // The filtered project folder does not exist here, so list() stops while
    // trying to prepare the copy command. That still proves the filter kept
    // only "alpha" and dropped "beta".
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        list(baseConfig({ projects: sampleProjects }), ["q", "alph"]),
      );
    });
    expect(text).toContain("alpha");
    expect(text).not.toContain("beta");
    expect(text).toContain("/code/alpha");
    expect(code).toBe(1);
  });

  test("prints no results for a query with no matches", async () => {
    const { text } = await captureAll(() =>
      list(baseConfig({ projects: sampleProjects }), ["q", "zzz"]),
    );
    expect(text).toContain("No projects found.");
  });
});

describe("cd", () => {
  test("prints only the bare folder path with --raw", async () => {
    const dir = makeTempDir("ntrz-project-");
    const { text, output } = await captureAll(() =>
      cd(baseConfig({ last: dir }), ["--raw"]),
    );
    expect(output.join("\n")).toContain(`${dir}/`);
    expect(text).toBe("");
  });

  test("prints the cd command when autoCopy is disabled", async () => {
    const dir = makeTempDir("ntrz-project-");
    const { text } = await captureAll(() =>
      cd(baseConfig({ last: dir, autoCopy: false }), []),
    );
    expect(text).toContain(`cd ${dir}/`);
  });

  test("errors when there is no current project and no term", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() => cd(baseConfig(), []));
    });
    expect(code).toBe(1);
    expect(text).toContain("Need an index or a search term");
  });

  test("reports when a search term cannot be found", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        cd(baseConfig({ projects: sampleProjects }), ["nope"]),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain('No projects found with search term "nope"');
  });
});

describe("url", () => {
  test("prints the git url of the last project", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), []),
    );
    expect(text).toContain("Git Url");
    expect(text).toContain("https://github.com/owner/repo");
    expect(text).not.toContain("/pulls");
  });

  test("prints the pull requests url with --prs", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--prs"]),
    );
    expect(text).toContain("Git Url");
    expect(text).toContain("Pull Requests Url");
    expect(text).toContain("https://github.com/owner/repo/pulls");
  });

  test("supports the -prs alias", async () => {
    const dir = makeRepoWithRemote("git@gitlab.com:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["-prs"]),
    );
    expect(text).toContain("https://gitlab.com/owner/repo/-/merge_requests");
  });

  test("shows both urls for a known host", async () => {
    const dir = makeRepoWithRemote("git@bitbucket.org:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--prs"]),
    );
    expect(text).toContain("https://bitbucket.org/owner/repo");
    expect(text).toContain("https://bitbucket.org/owner/repo/pull-requests");
  });

  test("still prints the repo url for an unknown host and says PR is unsupported", async () => {
    const dir = makeRepoWithRemote("git@git.example.com:team/project.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--prs"]),
    );
    expect(text).toContain("https://git.example.com/team/project");
    expect(text).toContain("does not support pull requests");
    expect(text).not.toContain("/pulls");
  });

  test("prints the pull request (compare) url for the current branch with --pr", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setBranch(dir, "feature/subs-1095-french-translation-of-the-my-account");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--pr"]),
    );
    expect(text).toContain("Git Url");
    expect(text).toContain("Pull Request Url");
    expect(text).toContain(
      "https://github.com/owner/repo/compare/feature%2Fsubs-1095-french-translation-of-the-my-account?expand=1",
    );
  });

  test("supports the -pr alias", async () => {
    const dir = makeRepoWithRemote("git@gitlab.com:owner/repo.git");
    setBranch(dir, "my-branch");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["-pr"]),
    );
    expect(text).toContain(
      "https://gitlab.com/owner/repo/-/merge_requests/new?merge_request%5Bsource_branch%5D=my-branch",
    );
  });

  test("warns when --pr cannot determine the current branch", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--pr"]),
    );
    expect(text).toContain("https://github.com/owner/repo");
    expect(text).toContain("Could not compute a pull request url");
  });

  test("warns when --pr is used on an unsupported host", async () => {
    const dir = makeRepoWithRemote("git@git.example.com:team/project.git");
    setBranch(dir, "my-branch");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--pr"]),
    );
    expect(text).toContain("https://git.example.com/team/project");
    expect(text).toContain("Could not compute a pull request url");
  });

  test("falls back to the pull requests list url when --pr is used on the default branch", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setBranch(dir, "main");
    setRemoteDefaultBranch(dir, "main");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--pr"]),
    );
    expect(text).toContain("default branch");
    expect(text).toContain("--prs");
    expect(text).toContain("Pull Requests Url");
    expect(text).toContain("https://github.com/owner/repo/pulls");
    expect(text).not.toContain("/compare/");
  });

  test("falls back to common default branch names when the remote default branch is unknown", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setBranch(dir, "master");
    const { text } = await captureAll(() =>
      url(baseConfig({ last: dir, autoCopy: true }), ["--pr"]),
    );
    expect(text).toContain("default branch");
    expect(text).toContain("https://github.com/owner/repo/pulls");
  });

  test("errors when the project has no git remote", async () => {
    const dir = makeTempDir("ntrz-no-git-");
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        url(baseConfig({ last: dir, autoCopy: true }), []),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain("Could not compute a url");
  });

  test("errors when there is no current project and no term", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() => url(baseConfig(), []));
    });
    expect(code).toBe(1);
    expect(text).toContain("Need an index or a search term");
  });

  test("uses the given cwdFolder directly without searching the project list", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    const { text } = await captureAll(() =>
      url(baseConfig({ autoCopy: true }), [], dir),
    );
    expect(text).toContain("https://github.com/owner/repo");
  });

  test("does not change config.last when using a cwdFolder", async () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    const config = baseConfig({
      autoCopy: true,
      last: "/some/previous/project",
    });
    await captureAll(() => url(config, [], dir));
    expect(config.last).toBe("/some/previous/project");
  });
});

describe("open", () => {
  test("does not open the editor with --no-open", async () => {
    const dir = makeTempDir("ntrz-project-");
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        open(baseConfig({ last: dir, autoCopy: false }), ["--no-open"]),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain("NO OPEN");
  });

  test("errors when there is nothing to open", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() => open(baseConfig(), []));
    });
    expect(code).toBe(1);
    expect(text).toContain("no folder to open");
  });

  test("reports when a search term cannot be found", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        open(baseConfig({ projects: sampleProjects }), ["nope"]),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain('No projects found with search term "nope"');
  });

  test("uses the given cwdFolder directly without searching the project list", async () => {
    const dir = makeTempDir("ntrz-project-");
    const { text } = await captureAll(() =>
      open(baseConfig({ autoCopy: true, editor: "true" }), [], dir),
    );
    expect(text).toContain(dir);
  });

  test("does not change config.last when using a cwdFolder", async () => {
    const dir = makeTempDir("ntrz-project-");
    const config = baseConfig({
      autoCopy: true,
      editor: "true",
      last: "/some/previous/project",
    });
    await captureAll(() => open(config, [], dir));
    expect(config.last).toBe("/some/previous/project");
  });
});

describe("install", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-install-"));
  const rcFile = path.join(tmpDir, ".zshrc");

  afterEach(() => {
    if (fs.existsSync(rcFile)) fs.rmSync(rcFile);
  });

  test("errors on unsupported shell", async () => {
    const originalExit = process.exit;
    let exitCode: number | undefined;
    // @ts-ignore
    process.exit = (code?: number) => {
      exitCode = code;
      throw new Error("exit");
    };

    try {
      install(undefined, [], { shell: "/bin/fish" });
    } catch (_) {
      // expected, process.exit is mocked to throw
    }

    process.exit = originalExit;
    expect(exitCode).toBe(1);
  });

  test("appends the wrapper snippet to the rc file when not present", () => {
    install(undefined, [], { rcFile });

    const content = fs.readFileSync(rcFile).toString();
    expect(content).toContain(SHELL_WRAPPER_MARKER_START);
    expect(content).toContain("ntrz()");
  });

  test("creates the rc file if it does not exist yet", () => {
    expect(fs.existsSync(rcFile)).toBe(false);
    install(undefined, [], { rcFile });
    expect(fs.existsSync(rcFile)).toBe(true);
  });

  test("is idempotent, it does not duplicate the snippet on a second run", () => {
    install(undefined, [], { rcFile });
    install(undefined, [], { rcFile });

    const content = fs.readFileSync(rcFile).toString();
    const occurrences = content.split(SHELL_WRAPPER_MARKER_START).length - 1;
    expect(occurrences).toBe(1);
  });

  test("preserves existing rc file content", () => {
    fs.writeFileSync(rcFile, "export FOO=bar\n");
    install(undefined, [], { rcFile });

    const content = fs.readFileSync(rcFile).toString();
    expect(content).toContain("export FOO=bar");
    expect(content).toContain(SHELL_WRAPPER_MARKER_START);
  });

  test("reports when the wrapper is already installed", async () => {
    install(undefined, [], { rcFile });
    const { text } = await captureAll(() => install(undefined, [], { rcFile }));
    expect(text).toContain("Already installed");
  });
});
