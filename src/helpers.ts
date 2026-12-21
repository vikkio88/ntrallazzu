import clipboard from "clipboardy";
import fs from "fs";
import os from "os";
import path from "path";
import process from "process";
import readline from "readline/promises";
import picocolors from "picocolors";
import { CONF_FILENAME } from "./conf.js";
// import { closest } from "fastest-levenshtein";

export function getConfigFileName(): string {
  return path.join(os.homedir(), CONF_FILENAME);
}

export function saveConfig(config: Config) {
  config.lastRefreshed = new Date();
  fs.writeFileSync(getConfigFileName(), JSON.stringify(config, null, 2));
}

export async function getSelectedProjectFolder(
  config: Config,
  { term },
): Promise<string | null> {
  const hasSearchTerm = Boolean(term);
  if (!Boolean(config.last) && !hasSearchTerm) {
    l("Need an index or a search term (q 'term'), list the projects first");
    return null;
  }

  if (Boolean(config.last) && !hasSearchTerm) {
    return config.last;
  }

  let folder: string | null = null;
  if (hasSearchTerm) {
    const matches = config.projects.filter((p) =>
      p.name.toLocaleLowerCase().includes(term),
    );

    if (matches.length < 1) {
      return null;
    }

    const result =
      matches.length === 1
        ? matches[0]
        : await promptForProjectChoice(matches, term);

    if (!result) {
      return null;
    }

    folder = buildPathFromConfig(result);
  }

  config.last = folder ?? null;
  saveConfig(config);

  return folder;
}

export async function promptForProjectChoice(
  matches: Project[],
  term: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stderr,
): Promise<Project | null> {
  l(`\nMultiple projects match "${col.b(term)}":`);
  matches.forEach((p, i) => {
    l(`\t${col.b(String(i + 1))} - ${col.cg(p.name)} (${p.codeFolder})`);
  });

  const answer = (
    await readLineSync(`Which one? [1-${matches.length}]: `, input, output)
  ).trim();
  const choice = Number(answer);

  if (!Number.isInteger(choice) || choice < 1 || choice > matches.length) {
    l(`${col.cr("Error:")} invalid choice "${answer}".`);
    return null;
  }

  return matches[choice - 1];
}

export async function readLineSync(
  promptText: string,
  input: NodeJS.ReadableStream = process.stdin,
  output: NodeJS.WritableStream = process.stderr,
): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    return await rl.question(promptText);
  } finally {
    rl.close();
  }
}

export function buildPathFromConfig(project: Project): string {
  const result = path.join(`${project.codeFolder}`, project.name);
  if (!fs.existsSync(result)) {
    l(`Folder ${result} does not exist.`);
    process.exit(1);
  }
  return result;
}

export function folderPathToClipboard(
  folder: string | null,
  includeCd: boolean = false,
  toClipboard: boolean = true,
) {
  if (!folder) {
    l(`${col.cr("Error:")} folder is empty, could not copy to clipboard`);
    return;
  }
  const cdCommand = `${includeCd ? "cd " : ""}${folder}/`;
  try {
    if (toClipboard) clipboard.writeSync(cdCommand);
    l(`${col.b(includeCd ? "command" : "directory")} "${col.cg(cdCommand)}"\n`);

    if (toClipboard) l(`\n\n${col.i("copied to clipboard")}`);
  } catch (_) {
    l(`${col.cr("Error:")} could not copy to clipboard.`);
  }
}

type KnownGitHost = {
  base: string;
  pullRequestsPath?: string;
  pullRequestUrl?: (repoUrl: string, branch: string) => string;
};

const KNOWN_GIT_HOSTS: Record<string, KnownGitHost> = {
  "github.com": {
    base: "https://github.com",
    pullRequestsPath: "pulls",
    pullRequestUrl: (repoUrl, branch) =>
      `${repoUrl}/compare/${encodeURIComponent(branch)}?expand=1`,
  },
  "bitbucket.org": {
    base: "https://bitbucket.org",
    pullRequestsPath: "pull-requests",
    pullRequestUrl: (repoUrl, branch) =>
      `${repoUrl}/pull-requests/new?source=${encodeURIComponent(branch)}&t=1`,
  },
  "codeberg.org": {
    base: "https://codeberg.org",
    pullRequestsPath: "pulls",
    pullRequestUrl: (repoUrl, branch) =>
      `${repoUrl}/compare/${encodeURIComponent(branch)}`,
  },
  "gitlab.com": {
    base: "https://gitlab.com",
    pullRequestsPath: "-/merge_requests",
    pullRequestUrl: (repoUrl, branch) =>
      `${repoUrl}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encodeURIComponent(branch)}`,
  },
};

export type ParsedGitRemote = {
  host: string;
  path: string;
  scheme?: string;
  port?: string;
};

type ResolvedGitRemote = {
  baseUrl: string;
  repoPath: string;
  pullRequestsPath?: string;
  pullRequestUrl?: (repoUrl: string, branch: string) => string;
};

function normalizeRepoPath(repoPath: string): string {
  let result = repoPath.trim().replace(/^\/+/, "").replace(/\/+$/, "");
  if (result.endsWith(".git")) {
    result = result.slice(0, -4);
  }
  return result.replace(/\/+$/, "");
}

/**
 * Parse a git remote as it appears in .git/config. Supports both the scp-like
 * syntax (git@host:owner/repo.git) and full URLs (https://, ssh://, git://),
 * including remotes whose host is not part of the known/allowlisted hosts.
 */
export function parseGitRemoteUrl(remoteUrl: string): ParsedGitRemote | null {
  const value = remoteUrl.trim();
  if (!value) {
    return null;
  }

  // scp-like syntax, e.g. "git@github.com:vikkio88/ntrallazzu.git".
  // The negative lookahead avoids matching "ssh://" / "https://".
  const scpLike = value.match(/^(?:[^@/]+@)?([^/:]+):(?!\/\/)(.+)$/);
  if (scpLike) {
    const repoPath = normalizeRepoPath(scpLike[2]);
    if (!repoPath) {
      return null;
    }
    return { host: scpLike[1], path: repoPath };
  }

  // Full URLs, e.g. "ssh://git@codeberg.org/owner/repo.git" or
  // "https://user:token@example.com:8443/owner/repo.git".
  const withScheme = value.match(
    /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]+@)?([^/:]+)(?::(\d+))?\/(.+)$/i,
  );
  if (withScheme) {
    const repoPath = normalizeRepoPath(withScheme[4]);
    if (!repoPath) {
      return null;
    }
    return {
      scheme: withScheme[1].toLowerCase(),
      host: withScheme[2],
      port: withScheme[3],
      path: repoPath,
    };
  }

  return null;
}

function resolveGitRemote(parsed: ParsedGitRemote): ResolvedGitRemote {
  const known = KNOWN_GIT_HOSTS[parsed.host.toLowerCase()];
  if (known) {
    return {
      baseUrl: known.base,
      repoPath: parsed.path,
      pullRequestsPath: known.pullRequestsPath,
      pullRequestUrl: known.pullRequestUrl,
    };
  }

  // Unknown/not-allowlisted host: still try to produce a browsable url.
  const scheme =
    parsed.scheme && /^https?$/.test(parsed.scheme) ? parsed.scheme : "https";
  const port = parsed.port ? `:${parsed.port}` : "";
  return {
    baseUrl: `${scheme}://${parsed.host}${port}`,
    repoPath: parsed.path,
  };
}

function getRemotes(gitConfig: string): { name: string; url: string }[] {
  const remotes: { name: string; url: string }[] = [];
  let currentRemote: string | null = null;

  for (const rawLine of gitConfig.split(/\r?\n/)) {
    const line = rawLine.trim();
    const section = line.match(/^\[remote\s+"(.+)"\]$/);
    if (section) {
      currentRemote = section[1];
      continue;
    }
    if (line.startsWith("[")) {
      currentRemote = null;
      continue;
    }
    if (!currentRemote) {
      continue;
    }
    const url = line.match(/^url\s*=\s*(.+)$/);
    if (url) {
      remotes.push({ name: currentRemote, url: url[1].trim() });
    }
  }

  return remotes;
}

function findGitRemote(projectFolder: string | null): ResolvedGitRemote | null {
  if (!projectFolder) {
    return null;
  }
  const gitConfigFile = path.join(projectFolder, ".git", "config");
  if (!fs.existsSync(gitConfigFile)) {
    return null;
  }
  const gitConfig = fs.readFileSync(gitConfigFile).toString();
  const remotes = getRemotes(gitConfig).sort((a, b) => {
    if (a.name === "origin") return -1;
    if (b.name === "origin") return 1;
    return 0;
  });

  for (const { url } of remotes) {
    const parsed = parseGitRemoteUrl(url);
    if (parsed) {
      return resolveGitRemote(parsed);
    }
  }

  return null;
}

export function getProjectUrl(projectFolder: string | null) {
  const found = findGitRemote(projectFolder);
  if (!found) {
    return null;
  }
  return `${found.baseUrl}/${found.repoPath}`;
}

export function getProjectPullRequestsUrl(projectFolder: string | null) {
  const found = findGitRemote(projectFolder);
  if (!found || !found.pullRequestsPath) {
    return null;
  }
  return `${found.baseUrl}/${found.repoPath}/${found.pullRequestsPath}`;
}

/**
 * Reads the currently checked out branch name from .git/HEAD.
 * Returns null if the project has no git folder, or HEAD is detached
 * (not pointing at a branch).
 */
export function getCurrentBranch(projectFolder: string | null): string | null {
  if (!projectFolder) {
    return null;
  }
  const headFile = path.join(projectFolder, ".git", "HEAD");
  if (!fs.existsSync(headFile)) {
    return null;
  }
  const head = fs.readFileSync(headFile).toString().trim();
  const match = head.match(/^ref:\s*refs\/heads\/(.+)$/);
  if (!match) {
    return null;
  }
  return match[1];
}

const COMMON_DEFAULT_BRANCH_NAMES = ["main", "master"];

/**
 * Figures out the repo's default branch, i.e. the one a PR/MR would
 * normally target. Reads it from .git/refs/remotes/<remote>/HEAD when
 * available (set by "git clone" or "git remote set-head"), otherwise
 * returns null.
 */
export function getDefaultBranch(
  projectFolder: string | null,
  remoteName = "origin",
): string | null {
  if (!projectFolder) {
    return null;
  }
  const remoteHeadFile = path.join(
    projectFolder,
    ".git",
    "refs",
    "remotes",
    remoteName,
    "HEAD",
  );
  if (!fs.existsSync(remoteHeadFile)) {
    return null;
  }
  const content = fs.readFileSync(remoteHeadFile).toString().trim();
  const match = content.match(
    new RegExp(`^ref:\\s*refs/remotes/${remoteName}/(.+)$`),
  );
  return match ? match[1] : null;
}

/**
 * Whether the given branch is the repo's default branch. Prefers the
 * actual default branch (see getDefaultBranch), falling back to common
 * default branch names ("main", "master") when it cannot be determined.
 */
export function isDefaultBranch(
  branch: string | null,
  projectFolder: string | null,
): boolean {
  if (!branch) {
    return false;
  }
  const defaultBranch = getDefaultBranch(projectFolder);
  if (defaultBranch) {
    return branch === defaultBranch;
  }
  return COMMON_DEFAULT_BRANCH_NAMES.includes(branch);
}

/**
 * Builds the url to open/create the pull (or merge) request for the
 * currently checked out branch, e.g. the github "compare" url.
 * Returns null if the git host is not known/supported, or the current
 * branch cannot be determined.
 */
export function getProjectPullRequestUrl(projectFolder: string | null) {
  const found = findGitRemote(projectFolder);
  if (!found || !found.pullRequestUrl) {
    return null;
  }
  const branch = getCurrentBranch(projectFolder);
  if (!branch) {
    return null;
  }
  return found.pullRequestUrl(`${found.baseUrl}/${found.repoPath}`, branch);
}

export const SHELL_WRAPPER_MARKER_START =
  "# >>> ntrallazzu (ntrz) shell integration >>>";
export const SHELL_WRAPPER_MARKER_END =
  "# <<< ntrallazzu (ntrz) shell integration <<<";

export function buildShellWrapperSnippet(): string {
  return `${SHELL_WRAPPER_MARKER_START}
ntrz() {
  if [ "$1" = "cd" ]; then
    local target
    target=$(command ntrz "$@" --raw)
    if [ -n "$target" ]; then
      cd "$target"
    fi
  else
    command ntrz "$@"
  fi
}
${SHELL_WRAPPER_MARKER_END}
`;
}

export function getShellRcFileName(
  shell: string | undefined,
  home: string = os.homedir(),
): string | null {
  if (!shell) return null;
  const shellName = path.basename(shell);
  if (shellName === "zsh") return path.join(home, ".zshrc");
  if (shellName === "bash") return path.join(home, ".bashrc");
  return null;
}

export function isShellWrapperInstalled(content: string): boolean {
  return content.includes(SHELL_WRAPPER_MARKER_START);
}

export function isGitProjectFolder(folder: string): boolean {
  return Boolean(folder) && fs.existsSync(path.join(folder, ".git"));
}

export function isValidQueryParam(option: string): boolean {
  return ["q", "query"].includes(option);
}

export function l(message: string) {
  // Written to stderr so interactive/informational output is never swallowed
  // by `$(...)` command substitution (used by the shell wrapper to capture
  // the `--raw` path for `ntrz cd`).
  console.error(message);
}

export const col = {
  cg: picocolors.green,
  cr: picocolors.red,
  b: picocolors.bold,
  i: picocolors.italic,
};
