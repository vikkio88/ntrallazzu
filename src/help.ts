import { col, getConfigFileName, l } from "./helpers.js";

export function printHelp() {
  l(`
    ${col.b(col.cg("Ntrallazzu"))}
    ${col.i("ntrz")}
    
    ${col.i("Help")}
    a small utility to launch/manage your projects folders.
    ${col.b("source")}: https://github.com/vikkio88/ntrallazzu

    ${col.b("Actions:")}

    ${col.b(". ntrz l")}
        alias: list, ls
        This command will list your projects.
        ntrz l s - will show a simpler list (omitting the date).
        ntrz l q TERM - will show a filtered list with projects containing TERM
                         and it will copy the first result folder to your clipboard.

    ${col.b(". ntrz o [TERM] (--no-cp)")}
        alias: open, --open
        This command will open your last opened project.
        "ntrz o" without any param will open the last project you were working on.
        - This also copies to your clipboard the command to switch to the project folder.
        If you specify a TERM, it will open the project that closest matches that string.
        - If --no-cp is specified (with or without the search term), it will not copy
            the folder to the clipboard. (alias: '-nocp', '-ncp', '--ncp')

    ${col.b(". ntrz cd [TERM]")}
        This command will copy your project folder to your clipboard
        (the index is the order given by the list).
        "ntrz cd" without any param will copy the folder of the last project you were working on.
        If you specify a TERM, it will open the project that closest matches that string.
        - If --raw is specified, it will print only the bare folder path (no colors,
            no clipboard copy), intended to be used by a shell wrapper function so that
            "ntrz cd TERM" can actually change the current shell's directory.
            (alias: '-raw', '-r')
    
    ${col.b(". ntrz url [TERM] (--no-cp) (--pr) (--prs)")}
        alias: u
        This command will print the git url of your last opened project.
        "ntrz u" without any param will print the url of the last project you were working on.
        - This also copies to your clipboard the same url.
        If you specify a TERM, it will open the project that closest matches that string.
        - If --no-cp is specified (with or without the search term), it will not copy
            the folder to the clipboard. (alias: '-nocp', '-ncp', '--ncp')
        - If --pr is specified, it will also print the pull/merge request url for the
            currently checked out branch (e.g. a github "compare" url to open/create a
            PR for that branch) and copy it to your clipboard.
            If the host is not supported, or the current branch cannot be detected,
            only the git url is shown and copied. (alias: '-pr')
            If you are on the repo's default branch (e.g. main/master), there is
            nothing to compare, so it falls back to showing the pull requests list
            url instead (same as --prs) with a hint that you may have meant --prs.
        - If --prs is specified, it will also print the pull/merge requests list url of the
            project (when the git host supports it) and copy that url to your clipboard.
            If the host does not support it, only the git url is shown and copied.
            (alias: '-prs')

    ${col.b(". ntrz r")}
        alias: refresh
        This command will refresh the list.

    ${col.b(". ntrz rm")}
        This command will remove the config file and allow you to restart fresh.

    ${col.b(". ntrz h")}
        alias: help, -h, --help
        Will print this help.

    ${col.b(". ntrz v")}
        alias: version, --v, --version
        Will print the version.

    ${col.b(". ntrz i")}
        alias: info
        Will print config info.

    ${col.b(". ntrz . <method>")}
        Runs "o/open", "cd" or "url/u" against the current folder instead of
        looking up a project from the list (the current folder must contain
        a ".git" folder).
        Example: ${col.i("ntrz . u --pr")} prints/copies the PR url for the
        git repo in the folder you are currently in.
        Any other method (e.g. "l", "r", "rm"...) is not supported with ".".

    ${col.b(". ntrz install")}
        Will append a shell wrapper function to your ~/.zshrc (zsh) or ~/.bashrc (bash)
        so that "ntrz cd [TERM]" actually changes the directory of your current shell,
        instead of just copying the folder/command to your clipboard.
        Restart your terminal (or source the rc file) after running it.
        Errors if your shell is not zsh or bash.
    
    If the config file (${getConfigFileName()}) does not exist yet, the script will use the argument(s) as a folder(s) to set up ntrallazzu.

    ${col.b("Example:")}
    
    ${col.i("ntrz ~/code [../otherfolder, ...]")}
    
    This will index all the source folders in the ~/code folder (and any other folder specified), ordering them by date (last commit).
    `);
}
