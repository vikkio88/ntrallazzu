type Option = Record<string, { opts: string[]; default?: boolean }>;

export const OPTIONS: Option = {
  NO_COPY: {
    opts: ["-nocp", "-ncp", "--ncp", "--no-cp", "--no-copy", "--nocp"],
    default: false,
  },
  UPDATE: { opts: ["--up", "--update", "-update", "-up"], default: false },
  PULL_REQUESTS: { opts: ["--prs", "-prs"], default: false },
  PULL_REQUEST: { opts: ["--pr", "-pr"], default: false },
  NO_OPEN: {
    opts: ["--no-open", "--noop", "-no", "-noop", "--no", "-no-open"],
    default: false,
  },
  RAW: {
    opts: ["--raw", "-raw", "-r"],
    default: false,
  },
};

export function isParam(value: string): boolean {
  return Boolean(value) && (value.startsWith(`--`) || value.startsWith("-"));
}

export const CURRENT_FOLDER_FLAG = ".";

export function extractCurrentFolderFlag(args: string[]): {
  useCurrentFolder: boolean;
  args: string[];
} {
  if (args[0] === CURRENT_FOLDER_FLAG) {
    return { useCurrentFolder: true, args: args.slice(1) };
  }
  return { useCurrentFolder: false, args };
}

export function parseOptions(
  args: string[],
  allowed = OPTIONS
): Record<string, boolean> {
  const options = {};

  for (const k of Object.keys(allowed)) {
    const opt = allowed[k];
    options[k] = opt.default || false;
    for (const arg of args) {
      if (!isParam(arg)) {
        continue;
      }
      if (opt.opts.includes(arg)) {
        options[k] = true;
      }
    }
  }

  return options;
}
