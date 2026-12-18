import { describe, expect, test } from "bun:test";
import { isParam, OPTIONS, parseOptions } from "./options.js";

const DEFAULTS = {
  NO_COPY: false,
  UPDATE: false,
  PULL_REQUESTS: false,
  PULL_REQUEST: false,
  NO_OPEN: false,
  RAW: false,
};

describe("isParam", () => {
  test("detects long options", () => {
    expect(isParam("--pr")).toBe(true);
    expect(isParam("--prs")).toBe(true);
    expect(isParam("--no-cp")).toBe(true);
    expect(isParam("--raw")).toBe(true);
  });

  test("detects short options", () => {
    expect(isParam("-pr")).toBe(true);
    expect(isParam("-ncp")).toBe(true);
  });

  test("does not treat search terms as params", () => {
    expect(isParam("project")).toBe(false);
    expect(isParam("webstore")).toBe(false);
    expect(isParam("")).toBe(false);
  });

  test("treats bare dashes as params", () => {
    expect(isParam("-")).toBe(true);
    expect(isParam("--")).toBe(true);
  });
});

describe("parseOptions", () => {
  test("all known options default to false", () => {
    expect(parseOptions([])).toEqual(DEFAULTS);
  });

  test("unknown options are ignored", () => {
    expect(parseOptions(["--nothing"])).toEqual(DEFAULTS);
    expect(parseOptions(["--banana", "-x"])).toEqual(DEFAULTS);
  });

  test("parses every NO_COPY alias", () => {
    for (const alias of OPTIONS.NO_COPY.opts) {
      expect(parseOptions([alias])).toEqual({ ...DEFAULTS, NO_COPY: true });
    }
  });

  test("parses every UPDATE alias", () => {
    for (const alias of OPTIONS.UPDATE.opts) {
      expect(parseOptions([alias])).toEqual({ ...DEFAULTS, UPDATE: true });
    }
  });

  test("parses every PULL_REQUESTS alias", () => {
    for (const alias of OPTIONS.PULL_REQUESTS.opts) {
      expect(parseOptions([alias])).toEqual({
        ...DEFAULTS,
        PULL_REQUESTS: true,
      });
    }
  });

  test("parses every PULL_REQUEST alias", () => {
    for (const alias of OPTIONS.PULL_REQUEST.opts) {
      expect(parseOptions([alias])).toEqual({
        ...DEFAULTS,
        PULL_REQUEST: true,
      });
    }
  });

  test("parses every NO_OPEN alias", () => {
    for (const alias of OPTIONS.NO_OPEN.opts) {
      expect(parseOptions([alias])).toEqual({ ...DEFAULTS, NO_OPEN: true });
    }
  });

  test("parses every RAW alias", () => {
    for (const alias of OPTIONS.RAW.opts) {
      expect(parseOptions([alias])).toEqual({ ...DEFAULTS, RAW: true });
    }
  });

  test("parses multiple options at once", () => {
    expect(parseOptions(["--pr", "--no-cp", "--raw"])).toEqual({
      ...DEFAULTS,
      PULL_REQUEST: true,
      NO_COPY: true,
      RAW: true,
    });
  });

  test("ignores search terms mixed with options", () => {
    expect(parseOptions(["webstore", "--pr", "api"])).toEqual({
      ...DEFAULTS,
      PULL_REQUEST: true,
    });
  });

  test("supports a custom allowed set", () => {
    expect(parseOptions(["--banana"], { X: { opts: ["--banana"] } })).toEqual({
      X: true,
    });
  });

  test("respects custom defaults", () => {
    expect(parseOptions([], { X: { opts: ["--x"], default: true } })).toEqual({
      X: true,
    });
  });

  test("does not include options outside the allowed set", () => {
    expect(parseOptions(["--pr"], { X: { opts: ["--x"] } })).toEqual({
      X: false,
    });
  });

  test("has options for every documented flag", () => {
    expect(OPTIONS.NO_COPY.opts).toContain("--no-cp");
    expect(OPTIONS.UPDATE.opts).toContain("--update");
    expect(OPTIONS.PULL_REQUESTS.opts).toContain("--prs");
    expect(OPTIONS.PULL_REQUEST.opts).toContain("--pr");
    expect(OPTIONS.NO_OPEN.opts).toContain("--no-open");
    expect(OPTIONS.RAW.opts).toContain("--raw");
  });
});
