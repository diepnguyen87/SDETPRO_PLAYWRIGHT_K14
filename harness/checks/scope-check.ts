// Scope gate: every file changed vs HEAD must be planned.
//   yarn harness:check-scope implementation-plans/<plan>.md [--base <rev>] [--json]
// --base <rev> also counts the commits since the branch left <rev> (on a pull request everything is committed, so
// a comparison with HEAD finds nothing).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { PROJECT_ROOT, isMainModule, readMarkdown, relative } from "./markdown.js";

const ALWAYS_ALLOWED_PREFIXES = ["implementation-review/"];

const USAGE = "Usage: yarn harness:check-scope implementation-plans/<plan>.md [--base <rev>] [--json]";

function git(args: string[], root: string): string[] {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split("\n").filter(Boolean);
}

// The commit where HEAD left base, so newer commits on base are not counted as changes of this branch
function mergeBase(base: string, root: string): string {
    try {
        return git(["merge-base", "--end-of-options", base, "HEAD"], root)[0];
    } catch {
        throw new Error(`No common commit of "${base}" and HEAD: unknown revision, or a shallow clone (fetch the full history)`);
    }
}

// Changed, added or deleted vs HEAD (or since HEAD left base), including untracked (not ignored) files
export function changedPaths(base?: string, root: string = PROJECT_ROOT): string[] {
    // --no-renames: a file moved in a commit also lists its old path
    const diff = base === undefined ? ["diff", "--name-only", "HEAD"] : ["diff", "--name-only", "--no-renames", mergeBase(base, root)];
    return [...new Set([...git(diff, root), ...git(["ls-files", "--others", "--exclude-standard"], root)])].sort();
}

// Only "## Relevant Files" puts a file in scope; "## Files Read" entries never do
export function plannedPaths(planPath: string): Set<string> {
    const body = readMarkdown(planPath).sections.get("Relevant Files") ?? "";
    const paths = body
        .split("\n")
        // The path before any trailing "(new)" / "(deleted)" marker, so a deleted file listed exactly is covered
        .map(line => /^\s*[-*]\s+`?([^`\s]+)`?/.exec(line)?.[1])
        .filter((entry): entry is string => entry !== undefined);
    return new Set([...paths, relative(planPath)]);
}

export function outOfScope(planPath: string, changed: string[] = changedPaths()): string[] {
    const planned = plannedPaths(planPath);
    // An entry ending with "/" covers every file under that folder
    const plannedFolders = [...planned].filter(entry => entry.endsWith("/"));
    return changed.filter(file =>
        !planned.has(file) &&
        !plannedFolders.some(folder => file.startsWith(folder)) &&
        !ALWAYS_ALLOWED_PREFIXES.some(prefix => file.startsWith(prefix))
    );
}

function main(): void {
    let planPath: string;
    let json: boolean;
    let changed: string[];
    try {
        const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: "string" }, json: { type: "boolean", default: false } } });
        planPath = path.resolve(PROJECT_ROOT, positionals[0] ?? "");
        if (positionals.length !== 1 || !fs.existsSync(planPath)) throw new Error("Give one existing plan file");
        json = values.json;
        changed = changedPaths(values.base);
    } catch (error) {
        console.error(`${error instanceof Error ? error.message : error}\n${USAGE}`);
        process.exit(2);
    }

    const extra = outOfScope(planPath, changed);

    if (json) {
        console.log(JSON.stringify({ plan: relative(planPath), changed, outOfScope: extra }, null, 2));
    } else if (extra.length === 0) {
        console.log(`PASSED scope-check — ${changed.length} changed file(s), all in ${relative(planPath)} Relevant Files`);
    } else {
        console.log(`FAILED scope-check — ${extra.length} file(s) changed outside ${relative(planPath)} Relevant Files:`);
        for (const file of extra) console.log(`  - ${file}`);
    }
    process.exit(extra.length === 0 ? 0 : 1);
}

if (isMainModule(import.meta.url)) main();
