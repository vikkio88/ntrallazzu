import { afterEach, describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { Readable, Writable } from "stream";
import { CONF_FILENAME } from "./conf.js";
import {
  buildPathFromConfig,
  buildShellWrapperSnippet,
  folderPathToClipboard,
  getConfigFileName,
  getCurrentBranch,
  getDefaultBranch,
  isDefaultBranch,
  getProjectPullRequestsUrl,
  getProjectPullRequestUrl,
  getProjectUrl,
  getShellRcFileName,
  isShellWrapperInstalled,
  isValidQueryParam,
  parseGitRemoteUrl,
  promptForProjectChoice,
  readLineSync,
  SHELL_WRAPPER_MARKER_END,
  SHELL_WRAPPER_MARKER_START,
} from "./helpers.js";

const tmpDirs: string[] = [];

function makeTempDir(prefix = "ntrz-dir-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function makeFakeRepo(gitConfig: string): string {
  const dir = makeTempDir("ntrz-repo-");
  fs.mkdirSync(path.join(dir, ".git"));
  fs.writeFileSync(path.join(dir, ".git", "config"), gitConfig);
  return dir;
}

function makeRepoWithRemote(remoteUrl: string, remoteName = "origin"): string {
  return makeFakeRepo(`[remote "${remoteName}"]\n\turl = ${remoteUrl}\n`);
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

function captureStderr(fn: () => void): string[] {
  const logs: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  try {
    fn();
  } finally {
    console.error = original;
  }
  return logs;
}

async function captureStderrAsync(fn: () => unknown): Promise<string[]> {
  const logs: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.error = original;
  }
  return logs;
}

function withMockedExit(fn: () => void): number | undefined {
  const original = process.exit;
  let code: number | undefined;
  // @ts-ignore
  process.exit = (exitCode?: number) => {
    code = exitCode;
    throw new Error("process.exit");
  };
  try {
    fn();
  } catch (_) {
    // expected, process.exit is mocked to throw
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

describe("parseGitRemoteUrl", () => {
  test("parses the scp-like ssh syntax", () => {
    expect(parseGitRemoteUrl("git@github.com:vikkio88/ntrallazzu.git")).toEqual(
      {
        host: "github.com",
        path: "vikkio88/ntrallazzu",
      },
    );
  });

  test("parses the scp-like syntax without a user", () => {
    expect(parseGitRemoteUrl("github.com:owner/repo.git")).toEqual({
      host: "github.com",
      path: "owner/repo",
    });
  });

  test("parses https remotes", () => {
    expect(parseGitRemoteUrl("https://github.com/owner/repo.git")).toEqual({
      scheme: "https",
      host: "github.com",
      port: undefined,
      path: "owner/repo",
    });
  });

  test("parses https remotes with credentials", () => {
    expect(
      parseGitRemoteUrl("https://user:token@example.com:8443/owner/repo.git"),
    ).toEqual({
      scheme: "https",
      host: "example.com",
      port: "8443",
      path: "owner/repo",
    });
  });

  test("parses ssh:// remotes", () => {
    expect(
      parseGitRemoteUrl("ssh://git@codeberg.org/owner/repo.git"),
    ).toEqual({
      scheme: "ssh",
      host: "codeberg.org",
      port: undefined,
      path: "owner/repo",
    });
  });

  test("parses ssh:// remotes with a custom port", () => {
    expect(
      parseGitRemoteUrl("ssh://git@git.example.com:2222/team/project.git"),
    ).toEqual({
      scheme: "ssh",
      host: "git.example.com",
      port: "2222",
      path: "team/project",
    });
  });

  test("parses git:// remotes", () => {
    expect(parseGitRemoteUrl("git://git.example.com/team/project.git")).toEqual(
      {
        scheme: "git",
        host: "git.example.com",
        port: undefined,
        path: "team/project",
      },
    );
  });

  test("strips the .git suffix and trailing slashes", () => {
    expect(parseGitRemoteUrl("https://github.com/owner/repo.git/")).toEqual({
      scheme: "https",
      host: "github.com",
      port: undefined,
      path: "owner/repo",
    });
  });

  test("strips leading slashes from absolute paths", () => {
    expect(
      parseGitRemoteUrl("ssh://git@git.example.com//team/project.git"),
    ).toEqual({
      scheme: "ssh",
      host: "git.example.com",
      port: undefined,
      path: "team/project",
    });
  });

  test("returns null for empty or whitespace-only values", () => {
    expect(parseGitRemoteUrl("")).toBe(null);
    expect(parseGitRemoteUrl("   ")).toBe(null);
  });

  test("returns null for values that are not git remotes", () => {
    expect(parseGitRemoteUrl("not a url")).toBe(null);
    expect(parseGitRemoteUrl("https://github.com/")).toBe(null);
    expect(parseGitRemoteUrl("git@github.com:")).toBe(null);
  });
});

describe("getProjectUrl", () => {
  test("can get url from correct git folder", () => {
    expect(getProjectUrl(".")).toBe("https://github.com/vikkio88/ntrallazzu");
  });

  test("returns null if there is no git folder or folder does not exists", () => {
    expect(getProjectUrl("~/non/existing")).toBe(null);
  });

  test("returns null for a null project folder", () => {
    expect(getProjectUrl(null)).toBe(null);
  });

  test("returns null when the folder has no .git/config", () => {
    expect(getProjectUrl(makeTempDir())).toBe(null);
  });

  test("returns null when the git config has no remotes", () => {
    const dir = makeFakeRepo("[core]\n\trepositoryformatversion = 0\n");
    expect(getProjectUrl(dir)).toBe(null);
  });

  test("returns null when the remote url cannot be parsed", () => {
    const dir = makeRepoWithRemote("this is not a remote");
    expect(getProjectUrl(dir)).toBe(null);
  });

  test("builds a github url from the scp-like syntax", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(getProjectUrl(dir)).toBe("https://github.com/owner/repo");
  });

  test("builds a github url from an https remote", () => {
    const dir = makeRepoWithRemote("https://github.com/owner/repo.git");
    expect(getProjectUrl(dir)).toBe("https://github.com/owner/repo");
  });

  test("builds a gitlab url", () => {
    const dir = makeRepoWithRemote("git@gitlab.com:owner/repo.git");
    expect(getProjectUrl(dir)).toBe("https://gitlab.com/owner/repo");
  });

  test("builds a bitbucket url", () => {
    const dir = makeRepoWithRemote("git@bitbucket.org:owner/repo.git");
    expect(getProjectUrl(dir)).toBe("https://bitbucket.org/owner/repo");
  });

  test("builds a codeberg url from an ssh:// remote", () => {
    const dir = makeRepoWithRemote("ssh://git@codeberg.org/owner/repo.git");
    expect(getProjectUrl(dir)).toBe("https://codeberg.org/owner/repo");
  });

  test("falls back to the remote host for unknown ssh hosts", () => {
    const dir = makeRepoWithRemote("git@git.example.com:team/project.git");
    expect(getProjectUrl(dir)).toBe("https://git.example.com/team/project");
  });

  test("preserves http/https schemes and ports for unknown hosts", () => {
    const dir = makeRepoWithRemote(
      "http://git.internal.example.com:8080/team/project.git",
    );
    expect(getProjectUrl(dir)).toBe(
      "http://git.internal.example.com:8080/team/project",
    );
  });

  test("uses https for unknown ssh/git remotes", () => {
    expect(
      getProjectUrl(makeRepoWithRemote("ssh://git@git.example.com/team/x.git")),
    ).toBe("https://git.example.com/team/x");
    expect(
      getProjectUrl(makeRepoWithRemote("git://git.example.com/team/x.git")),
    ).toBe("https://git.example.com/team/x");
  });

  test("prefers the origin remote over other remotes", () => {
    const dir = makeFakeRepo(
      [
        '[remote "upstream"]',
        "\turl = git@github.com:upstream/repo.git",
        '[remote "origin"]',
        "\turl = git@github.com:origin/repo.git",
        "",
      ].join("\n"),
    );
    expect(getProjectUrl(dir)).toBe("https://github.com/origin/repo");
  });

  test("falls back to the next remote when origin is invalid", () => {
    const dir = makeFakeRepo(
      [
        '[remote "origin"]',
        "\turl = not a valid remote",
        '[remote "upstream"]',
        "\turl = git@github.com:upstream/repo.git",
        "",
      ].join("\n"),
    );
    expect(getProjectUrl(dir)).toBe("https://github.com/upstream/repo");
  });

  test("handles CRLF git config files", () => {
    const dir = makeFakeRepo(
      '[remote "origin"]\r\n\turl = git@github.com:owner/repo.git\r\n',
    );
    expect(getProjectUrl(dir)).toBe("https://github.com/owner/repo");
  });

  test("ignores url-like lines outside a remote section", () => {
    const dir = makeFakeRepo(
      [
        "[core]",
        "\turl = git@github.com:wrong/repo.git",
        '[remote "origin"]',
        "\turl = git@github.com:right/repo.git",
        "",
      ].join("\n"),
    );
    expect(getProjectUrl(dir)).toBe("https://github.com/right/repo");
  });
});

describe("getProjectPullRequestsUrl", () => {
  test("can get the pull requests url from correct git folder", () => {
    expect(getProjectPullRequestsUrl(".")).toBe(
      "https://github.com/vikkio88/ntrallazzu/pulls",
    );
  });

  test("returns null for pull requests url if there is no git folder", () => {
    expect(getProjectPullRequestsUrl("~/non/existing")).toBe(null);
  });

  test("returns null for a null project folder", () => {
    expect(getProjectPullRequestsUrl(null)).toBe(null);
  });

  test("builds the github pull requests url", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(getProjectPullRequestsUrl(dir)).toBe(
      "https://github.com/owner/repo/pulls",
    );
  });

  test("builds the gitlab merge requests url", () => {
    const dir = makeRepoWithRemote("git@gitlab.com:owner/repo.git");
    expect(getProjectPullRequestsUrl(dir)).toBe(
      "https://gitlab.com/owner/repo/-/merge_requests",
    );
  });

  test("builds the bitbucket pull requests url", () => {
    const dir = makeRepoWithRemote("git@bitbucket.org:owner/repo.git");
    expect(getProjectPullRequestsUrl(dir)).toBe(
      "https://bitbucket.org/owner/repo/pull-requests",
    );
  });

  test("builds the codeberg pulls url", () => {
    const dir = makeRepoWithRemote("ssh://git@codeberg.org/owner/repo.git");
    expect(getProjectPullRequestsUrl(dir)).toBe(
      "https://codeberg.org/owner/repo/pulls",
    );
  });

  test("returns null for hosts that do not support pull requests", () => {
    const dir = makeRepoWithRemote("git@git.example.com:team/project.git");
    expect(getProjectPullRequestsUrl(dir)).toBe(null);
  });

  test("returns null when there is no remote", () => {
    expect(getProjectPullRequestsUrl(makeTempDir())).toBe(null);
  });
});

describe("getCurrentBranch", () => {
  test("returns the branch name from .git/HEAD", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setBranch(dir, "feature/subs-1095-french-translation-of-the-my-account");
    expect(getCurrentBranch(dir)).toBe(
      "feature/subs-1095-french-translation-of-the-my-account",
    );
  });

  test("returns null for a detached HEAD", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    fs.writeFileSync(
      path.join(dir, ".git", "HEAD"),
      "d34db33fd34db33fd34db33fd34db33fd34db33f\n",
    );
    expect(getCurrentBranch(dir)).toBe(null);
  });

  test("returns null when there is no .git/HEAD", () => {
    expect(getCurrentBranch(makeTempDir())).toBe(null);
  });

  test("returns null for a null project folder", () => {
    expect(getCurrentBranch(null)).toBe(null);
  });
});

describe("getDefaultBranch", () => {
  test("reads the default branch from .git/refs/remotes/origin/HEAD", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setRemoteDefaultBranch(dir, "main");
    expect(getDefaultBranch(dir)).toBe("main");
  });

  test("supports a custom remote name", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setRemoteDefaultBranch(dir, "develop", "upstream");
    expect(getDefaultBranch(dir, "upstream")).toBe("develop");
  });

  test("returns null when there is no remote HEAD file", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(getDefaultBranch(dir)).toBe(null);
  });

  test("returns null for a null project folder", () => {
    expect(getDefaultBranch(null)).toBe(null);
  });
});

describe("isDefaultBranch", () => {
  test("uses the known default branch when available", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setRemoteDefaultBranch(dir, "develop");
    expect(isDefaultBranch("develop", dir)).toBe(true);
    expect(isDefaultBranch("main", dir)).toBe(false);
  });

  test("falls back to common default branch names when unknown", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(isDefaultBranch("main", dir)).toBe(true);
    expect(isDefaultBranch("master", dir)).toBe(true);
    expect(isDefaultBranch("feature/x", dir)).toBe(false);
  });

  test("returns false for a null branch", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(isDefaultBranch(null, dir)).toBe(false);
  });
});

describe("getProjectPullRequestUrl", () => {
  test("builds the github compare url for the current branch", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    setBranch(dir, "feature/subs-1095-french-translation-of-the-my-account");
    expect(getProjectPullRequestUrl(dir)).toBe(
      "https://github.com/owner/repo/compare/feature%2Fsubs-1095-french-translation-of-the-my-account?expand=1",
    );
  });

  test("builds the gitlab merge request url for the current branch", () => {
    const dir = makeRepoWithRemote("git@gitlab.com:owner/repo.git");
    setBranch(dir, "my-branch");
    expect(getProjectPullRequestUrl(dir)).toBe(
      "https://gitlab.com/owner/repo/-/merge_requests/new?merge_request%5Bsource_branch%5D=my-branch",
    );
  });

  test("builds the bitbucket pull request url for the current branch", () => {
    const dir = makeRepoWithRemote("git@bitbucket.org:owner/repo.git");
    setBranch(dir, "my-branch");
    expect(getProjectPullRequestUrl(dir)).toBe(
      "https://bitbucket.org/owner/repo/pull-requests/new?source=my-branch&t=1",
    );
  });

  test("builds the codeberg compare url for the current branch", () => {
    const dir = makeRepoWithRemote("ssh://git@codeberg.org/owner/repo.git");
    setBranch(dir, "my-branch");
    expect(getProjectPullRequestUrl(dir)).toBe(
      "https://codeberg.org/owner/repo/compare/my-branch",
    );
  });

  test("returns null for hosts that do not support pull requests", () => {
    const dir = makeRepoWithRemote("git@git.example.com:team/project.git");
    setBranch(dir, "my-branch");
    expect(getProjectPullRequestUrl(dir)).toBe(null);
  });

  test("returns null when the current branch cannot be determined", () => {
    const dir = makeRepoWithRemote("git@github.com:owner/repo.git");
    expect(getProjectPullRequestUrl(dir)).toBe(null);
  });

  test("returns null when there is no remote", () => {
    expect(getProjectPullRequestUrl(makeTempDir())).toBe(null);
  });

  test("returns null for a null project folder", () => {
    expect(getProjectPullRequestUrl(null)).toBe(null);
  });
});

describe("shell install helpers", () => {
  const home = "/home/test-user";

  test("getShellRcFileName returns .zshrc for zsh", () => {
    expect(getShellRcFileName("/bin/zsh", home)).toBe(
      "/home/test-user/.zshrc",
    );
    expect(getShellRcFileName("/usr/local/bin/zsh", home)).toBe(
      "/home/test-user/.zshrc",
    );
  });

  test("getShellRcFileName returns .bashrc for bash", () => {
    expect(getShellRcFileName("/bin/bash", home)).toBe(
      "/home/test-user/.bashrc",
    );
  });

  test("getShellRcFileName returns null for unsupported or missing shells", () => {
    expect(getShellRcFileName("/bin/fish", home)).toBe(null);
    expect(getShellRcFileName("/bin/sh", home)).toBe(null);
    expect(getShellRcFileName(undefined, home)).toBe(null);
  });

  test("buildShellWrapperSnippet includes the markers and a ntrz function", () => {
    const snippet = buildShellWrapperSnippet();
    expect(snippet).toContain(SHELL_WRAPPER_MARKER_START);
    expect(snippet).toContain(SHELL_WRAPPER_MARKER_END);
    expect(snippet).toContain("ntrz()");
    expect(snippet).toContain("--raw");
    expect(snippet).toContain('cd "$target"');
  });

  test("isShellWrapperInstalled detects the marker in existing content", () => {
    expect(isShellWrapperInstalled("some random rc content")).toBe(false);
    expect(
      isShellWrapperInstalled(
        `stuff\n${SHELL_WRAPPER_MARKER_START}\nntrz(){}\n${SHELL_WRAPPER_MARKER_END}\n`,
      ),
    ).toBe(true);
  });

  test("isShellWrapperInstalled ignores a lone end marker", () => {
    expect(isShellWrapperInstalled(SHELL_WRAPPER_MARKER_END)).toBe(false);
  });
});

describe("getConfigFileName", () => {
  test("returns the config file in the home directory", () => {
    expect(getConfigFileName()).toBe(path.join(os.homedir(), CONF_FILENAME));
    expect(getConfigFileName().endsWith(CONF_FILENAME)).toBe(true);
  });
});

describe("isValidQueryParam", () => {
  test("accepts the query aliases", () => {
    expect(isValidQueryParam("q")).toBe(true);
    expect(isValidQueryParam("query")).toBe(true);
  });

  test("rejects everything else", () => {
    expect(isValidQueryParam("Q")).toBe(false);
    expect(isValidQueryParam("qq")).toBe(false);
    expect(isValidQueryParam("")).toBe(false);
    expect(isValidQueryParam("search")).toBe(false);
  });
});

describe("buildPathFromConfig", () => {
  test("joins the code folder and the project name", () => {
    const codeFolder = makeTempDir("ntrz-code-");
    const project: Project = {
      name: "my-project",
      codeFolder,
      lastModified: new Date(),
      index: 0,
    };
    fs.mkdirSync(path.join(codeFolder, "my-project"));
    expect(buildPathFromConfig(project)).toBe(path.join(codeFolder, "my-project"));
  });
});

describe("folderPathToClipboard", () => {
  test("prints an error when the folder is empty", () => {
    const logs = captureStderr(() => folderPathToClipboard(null));
    expect(logs.join("\n")).toContain("folder is empty");
  });

  test("prints the directory when clipboard copy is disabled", () => {
    const logs = captureStderr(() =>
      folderPathToClipboard("/code/project", false, false),
    );
    expect(logs.join("\n")).toContain("/code/project/");
    expect(logs.join("\n")).toContain("directory");
  });

  test("prints the cd command when requested and clipboard copy is disabled", () => {
    const logs = captureStderr(() =>
      folderPathToClipboard("/code/project", true, false),
    );
    expect(logs.join("\n")).toContain("cd /code/project/");
    expect(logs.join("\n")).toContain("command");
  });
});

describe("readLineSync", () => {
  const sink = new Writable({
    write(_chunk, _enc, callback) {
      callback();
    },
  });

  test("returns the answer typed by the user", async () => {
    const answer = await readLineSync("?", Readable.from(["hello\n"]), sink);
    expect(answer).toBe("hello");
  });
});

describe("promptForProjectChoice", () => {
  const matches: Project[] = [
    {
      name: "webstore-api",
      codeFolder: "/code",
      lastModified: new Date(),
      index: 0,
    },
    {
      name: "webstore-ui",
      codeFolder: "/code",
      lastModified: new Date(),
      index: 1,
    },
  ];

  function mockInput(answer: string): NodeJS.ReadableStream {
    return Readable.from([`${answer}\n`]);
  }

  function collectingSink(): { stream: Writable; output: () => string } {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });
    return { stream, output: () => chunks.join("") };
  }

  test("returns the chosen project for valid input", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("2"),
      collectingSink().stream,
    );
    expect(result?.name).toBe("webstore-ui");
  });

  test("returns the first project for input 1", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("1"),
      collectingSink().stream,
    );
    expect(result?.name).toBe("webstore-api");
  });

  test("returns null for invalid input", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("99"),
      collectingSink().stream,
    );
    expect(result).toBe(null);
  });

  test("returns null for zero", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("0"),
      collectingSink().stream,
    );
    expect(result).toBe(null);
  });

  test("returns null for non-numeric input", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("nope"),
      collectingSink().stream,
    );
    expect(result).toBe(null);
  });

  test("returns null for decimal input", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("1.5"),
      collectingSink().stream,
    );
    expect(result).toBe(null);
  });

  test("returns null for negative input", async () => {
    const result = await promptForProjectChoice(
      matches,
      "webstore",
      mockInput("-1"),
      collectingSink().stream,
    );
    expect(result).toBe(null);
  });

  test("prints every match before asking", async () => {
    const logs = await captureStderrAsync(() =>
      promptForProjectChoice(
        matches,
        "webstore",
        mockInput("1"),
        collectingSink().stream,
      ),
    );
    expect(logs.join("\n")).toContain("webstore-api");
    expect(logs.join("\n")).toContain("webstore-ui");
  });
});

describe("buildPathFromConfig errors", () => {
  test("exits when the project folder does not exist", () => {
    const project: Project = {
      name: "removed-project",
      codeFolder: "/definitely/not/here",
      lastModified: new Date(),
      index: 0,
    };
    let code: number | undefined;
    const logs = captureStderr(() => {
      code = withMockedExit(() => buildPathFromConfig(project));
    });
    expect(code).toBe(1);
    expect(logs.join("\n")).toContain("does not exist");
  });
});
