import { printHelp } from "./help.js";
import { isInit, init, readConfig } from "./init.js";
import { l } from "./helpers.js";
import { extractCurrentFolderFlag } from "./options.js";
import { runOnCurrentFolder } from "./cwd.js";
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
  if (!config) {
    l(`Error: could not read config file, try running "ntrz r" to refresh it.`);
    process.exit(1);
  }

  const { useCurrentFolder, args: methodArgs } = extractCurrentFolderFlag(args);
  args = methodArgs;

  if (!Object.keys(VALID_ARGS).includes(args[0])) {
    printHelp();
    return;
  }

  const method = VALID_ARGS[args[0]];

  if (useCurrentFolder) {
    await runOnCurrentFolder(args[0], method, config, args.slice(1));
    return;
  }

  if (Boolean(method)) {
    await method.func(config, args.slice(1));
    process.exit(0);
  }

  printHelp();
}
