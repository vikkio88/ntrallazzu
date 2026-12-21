import { afterEach, describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { main } from "./main.js";

class ProcessExitError extends Error {}

async function captureStderr(fn: () => unknown): Promise<string[]> {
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

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, "");
}

describe("main", () => {
  test("prints help when no arguments are given", async () => {
    const logs = await captureStderr(() => main([]));
    const text = logs.join("\n");
    expect(text).toContain("Ntrallazzu");
    expect(text).toContain("Actions:");
    expect(text).toContain("ntrz url");
  });
});

describe("main - '.' current folder dispatch", () => {
  const originalHome = os.homedir();
  const originalCwd = process.cwd();
  let fakeHome: string;

  function withFakeHome<T>(fn: () => T): T {
    const originalHomeEnv = process.env.HOME;
    const originalUserProfileEnv = process.env.USERPROFILE;
    process.env.HOME = fakeHome;
    process.env.USERPROFILE = fakeHome;
    try {
      return fn();
    } finally {
      process.env.HOME = originalHomeEnv;
      process.env.USERPROFILE = originalUserProfileEnv;
    }
  }

  function setup(overrides: Record<string, unknown> = {}) {
    fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-home-"));
    const config = {
      codefolders: ["/code"],
      projects: [],
      editor: "code",
      lastRefreshed: new Date(),
      last: null,
      autoCopy: false,
      ...overrides,
    };
    fs.writeFileSync(
      path.join(fakeHome, ".ntr_rc"),
      JSON.stringify(config, null, 2),
    );
  }

  function readConfigFile(): any {
    return JSON.parse(
      fs.readFileSync(path.join(fakeHome, ".ntr_rc")).toString(),
    );
  }

  afterEach(() => {
    process.chdir(originalCwd);
    if (fakeHome) fs.rmSync(fakeHome, { recursive: true, force: true });
  });

  test("runs 'url' against the current folder when prefixed with '.'", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-cwd-repo-"));
    fs.mkdirSync(path.join(repoDir, ".git"));
    fs.writeFileSync(
      path.join(repoDir, ".git", "config"),
      "[remote \"origin\"]\n\turl = git@github.com:owner/repo.git\n",
    );
    process.chdir(repoDir);

    try {
      setup();
      const logs = await withFakeHome(() =>
        captureStderr(() => runExpectingExit(() => main([".", "u"]))),
      );
      const text = stripAnsi(logs.join("\n"));
      expect(text).toContain("https://github.com/owner/repo");
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("does not change the last opened project when using '.'", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-cwd-repo-"));
    fs.mkdirSync(path.join(repoDir, ".git"));
    fs.writeFileSync(
      path.join(repoDir, ".git", "config"),
      "[remote \"origin\"]\n\turl = git@github.com:owner/repo.git\n",
    );
    process.chdir(repoDir);

    try {
      setup({ last: "/some/previous/project" });
      await withFakeHome(() =>
        captureStderr(() => runExpectingExit(() => main([".", "u"]))),
      );
      expect(readConfigFile().last).toBe("/some/previous/project");
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("errors when the method does not support '.'", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-cwd-repo-"));
    fs.mkdirSync(path.join(repoDir, ".git"));
    process.chdir(repoDir);

    try {
      setup();
      let code: number | undefined;
      const logs = await withFakeHome(() =>
        captureStderr(async () => {
          code = await runExpectingExit(() => main([".", "l"]));
        }),
      );
      const text = stripAnsi(logs.join("\n"));
      expect(code).toBe(1);
      expect(text).toContain("is not supported");
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("errors when 'cd' is used with '.' (not supported)", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-cwd-repo-"));
    fs.mkdirSync(path.join(repoDir, ".git"));
    process.chdir(repoDir);

    try {
      setup();
      let code: number | undefined;
      const logs = await withFakeHome(() =>
        captureStderr(async () => {
          code = await runExpectingExit(() => main([".", "cd"]));
        }),
      );
      const text = stripAnsi(logs.join("\n"));
      expect(code).toBe(1);
      expect(text).toContain("is not supported");
      expect(text).toContain("ntrz . cd");
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("errors when the current folder is not a git project", async () => {
    const plainDir = fs.mkdtempSync(path.join(os.tmpdir(), "ntrz-cwd-plain-"));
    process.chdir(plainDir);

    try {
      setup();
      let code: number | undefined;
      const logs = await withFakeHome(() =>
        captureStderr(async () => {
          code = await runExpectingExit(() => main([".", "u"]));
        }),
      );
      const text = stripAnsi(logs.join("\n"));
      expect(code).toBe(1);
      expect(text).toContain("does not look like a git project");
    } finally {
      fs.rmSync(plainDir, { recursive: true, force: true });
    }
  });
});
