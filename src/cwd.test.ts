import { afterEach, describe, expect, test } from "bun:test";
import fs from "fs";
import os from "os";
import path from "path";
import { runOnCurrentFolder, CWD_SUPPORTED_KEYS } from "./cwd.js";

class ProcessExitError extends Error {}

const tmpDirs: string[] = [];

function makeTempDir(prefix = "ntrz-cwd-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, "");
}

async function captureAll(fn: () => unknown) {
  const logs: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.error = originalError;
  }
  return { text: stripAnsi(logs.join("\n")) };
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

describe("CWD_SUPPORTED_KEYS", () => {
  test("only allows open and url aliases", () => {
    expect(CWD_SUPPORTED_KEYS.has("o")).toBe(true);
    expect(CWD_SUPPORTED_KEYS.has("open")).toBe(true);
    expect(CWD_SUPPORTED_KEYS.has("--open")).toBe(true);
    expect(CWD_SUPPORTED_KEYS.has("u")).toBe(true);
    expect(CWD_SUPPORTED_KEYS.has("url")).toBe(true);
    expect(CWD_SUPPORTED_KEYS.has("cd")).toBe(false);
    expect(CWD_SUPPORTED_KEYS.has("l")).toBe(false);
  });
});

describe("runOnCurrentFolder", () => {
  test("errors when the method is not in CWD_SUPPORTED_KEYS", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        runOnCurrentFolder("cd", { func: () => {} }, baseConfig(), []),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain("ntrz . cd");
    expect(text).toContain("is not supported");
  });

  test("errors when method is undefined", async () => {
    let code: number | undefined;
    const { text } = await captureAll(async () => {
      code = await runExpectingExit(() =>
        runOnCurrentFolder("bogus", undefined, baseConfig(), []),
      );
    });
    expect(code).toBe(1);
    expect(text).toContain("ntrz . bogus");
  });

  test("errors when the current folder is not a git project", async () => {
    const dir = makeTempDir();
    const originalCwd = process.cwd();
    process.chdir(dir);
    let code: number | undefined;
    try {
      const { text } = await captureAll(async () => {
        code = await runExpectingExit(() =>
          runOnCurrentFolder("u", { func: () => {} }, baseConfig(), []),
        );
      });
      expect(code).toBe(1);
      expect(text).toContain("does not look like a git project");
    } finally {
      process.chdir(originalCwd);
    }
  });

  test("calls the method with the cwd and exits 0 on success", async () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, ".git"));
    const originalCwd = process.cwd();
    process.chdir(dir);

    let receivedArgs: unknown[] = [];
    const method = {
      func: (...args: unknown[]) => {
        receivedArgs = args;
      },
    };

    let code: number | undefined;
    try {
      code = await runExpectingExit(() =>
        runOnCurrentFolder("u", method, baseConfig(), ["--pr"]),
      );
    } finally {
      process.chdir(originalCwd);
    }

    expect(code).toBe(0);
    expect(receivedArgs[1]).toEqual(["--pr"]);
    expect(receivedArgs[2]).toBe(fs.realpathSync(dir));
  });
});
