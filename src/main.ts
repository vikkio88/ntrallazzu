import { printHelp } from "./help.js";
import { isInit, init, readConfig } from "./init.js";
import { isGitProjectFolder, l } from "./helpers.js";
import {
  list,
  refresh,
  open,
  rm,
  version,
  info,
  cd,
  url,
  install,
} from "./methods.js";

const METHODS = {
  LIST: {
    func: list,
  },
  REFRESH: {
    func: refresh,
  },
  OPEN: {
    func: open,
  },
  CHANGE_DIRECTORY: {
    func: cd,
  },
  REMOVE: {
    func: rm,
  },
  HELP: {
    func: printHelp,
  },
  VERSION: {
    func: version,
  },
  INFO: {
    func: info,
  },
  URL: {
    func: url,
  },
  INSTALL: {
    func: install,
  },
};

const VALID_ARGS = {
  l: METHODS.LIST,
  list: METHODS.LIST,
  ls: METHODS.LIST,
  r: METHODS.REFRESH,
  refresh: METHODS.REFRESH,
  o: METHODS.OPEN,
  open: METHODS.OPEN,
  "--open": METHODS.OPEN,
  cd: METHODS.CHANGE_DIRECTORY,
  rm: METHODS.REMOVE,
  remove: METHODS.REMOVE,
  url: METHODS.URL,
  u: METHODS.URL,
  help: METHODS.HELP,
  "-h": METHODS.HELP,
  "--help": METHODS.HELP,
  h: METHODS.HELP,
  v: METHODS.VERSION,
  "-v": METHODS.VERSION,
  "--version": METHODS.VERSION,
  version: METHODS.VERSION,
  i: METHODS.INFO,
  info: METHODS.INFO,
  install: METHODS.INSTALL,
};

// Methods that can run against the current working directory (via "ntrz . <method>")
// instead of looking up a project from the configured list.
const CWD_SUPPORTED_METHODS = new Set([
  METHODS.OPEN,
  METHODS.CHANGE_DIRECTORY,
  METHODS.URL,
]);

export async function main(args: string[]) {
  if (Array.isArray(args) && args.length < 1) {
    printHelp();
    return;
  }

  if (args[0] === "install") {
    install();
    return;
  }

  if (!isInit()) {
    init(args);
    return;
  }

  const config = readConfig();

  let useCurrentFolder = false;
  if (args[0] === ".") {
    useCurrentFolder = true;
    args = args.slice(1);
  }

  if (!Object.keys(VALID_ARGS).includes(args[0])) {
    printHelp();
    return;
  }

  const method = VALID_ARGS[args[0]];

  if (useCurrentFolder) {
    if (!CWD_SUPPORTED_METHODS.has(method)) {
      l(
        `Error: "ntrz . ${args[0]}" is not supported, only o/open, cd and url/u can run on the current folder.`,
      );
      process.exit(1);
    }

    const cwd = process.cwd();
    if (!isGitProjectFolder(cwd)) {
      l(
        `Error: current folder "${cwd}" does not look like a git project (no .git folder found).`,
      );
      process.exit(1);
    }

    await method.func(config, args.slice(1), cwd);
    process.exit(0);
  }

  if (Boolean(method)) {
    await method.func(config, args.slice(1));
    process.exit(0);
  }

  printHelp();
}
