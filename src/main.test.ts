import { describe, expect, test } from "bun:test";
import { main } from "./main.js";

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

describe("main", () => {
  test("prints help when no arguments are given", async () => {
    const logs = await captureStderr(() => main([]));
    const text = logs.join("\n");
    expect(text).toContain("Ntrallazzu");
    expect(text).toContain("Actions:");
    expect(text).toContain("ntrz url");
  });
});
