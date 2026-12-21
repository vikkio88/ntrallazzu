import process from "process";
import { isGitProjectFolder, l } from "./helpers.js";
import { CURRENT_FOLDER_FLAG } from "./options.js";

// Method keys (see VALID_ARGS in main.ts) that can run against the current
// working directory via "ntrz . <method>" instead of looking up a project
// from the configured list.
export const CWD_SUPPORTED_KEYS = new Set([
  "o",
  "open",
  "--open",
  "url",
  "u",
]);

type Method = {
  func: (config: Config, args: string[], cwdFolder?: string) => unknown;
};

/**
 * Runs the given method (identified by `key`) against the current working
 * directory, instead of letting it look up a project from the configured
 * list. Exits the process with an error if the method does not support
 * running against the current folder, or the current folder is not a git
 * project.
 */
export async function runOnCurrentFolder(
  key: string,
  method: Method | undefined,
  config: Config,
  args: string[],
) {
  if (!method || !CWD_SUPPORTED_KEYS.has(key)) {
    l(
      `Error: "ntrz ${CURRENT_FOLDER_FLAG} ${key}" is not supported, only o/open and url/u can run on the current folder.`,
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

  await method.func(config, args, cwd);
  process.exit(0);
}
