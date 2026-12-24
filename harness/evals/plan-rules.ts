// Text rules for a plan written from a logged-in requirement (eval scenario write-plan-logged-in). Pattern checks on the
// markdown only: no browser, no login, no LOGIN_* value read. Reasons never contain the matched plan text.
import fs from "node:fs";
import { readMarkdown } from "../checks/markdown.js";
import { SECRET_PATTERNS } from "../checks/requirement-check.js";
import { plannedPaths } from "../checks/scope-check.js";

const USES_LOGIN_FIXTURE = /\btest\.use\b[\s\S]{0,80}?\bloggedIn\s*:\s*true\b/;
const SKIPS_WITHOUT_CREDENTIAL = /\btest\.skip\b[\s\S]{0,80}?\bcredential\b/;

// Login actions only: the name LoginTestFlow alone is no login step, a plan may add a check of the logged-in state to it
const LOGIN_STEPS: Array<[RegExp, string]> = [
    [/\bgoto\(\s*["'`]\/login\b/g, `goto("/login")`],
    [/\bLoginPage\w*\b/g, "LoginPage"],
    [/\bloginComp\(/g, "loginComp()"],
    [/\binputPassword\(/g, "inputPassword()"],
    [/\.login\(/g, ".login()"],
    [/\b(?:opens?|goes to|go to|navigates? to)\s+the\s+login page\b/gi, "opening the login page"],
];

const NEGATION = /\b(?:no|not|never|without|instead of|rather than|avoid)\b|n't\b/i;
const LOGIN_FIXTURE_MENTION = /fixture|storageState|base\.ts/i;
const CLAUSE_END = /\n|\||; |\. /g;

// "tests/" is listed because a folder entry covers the fixtures below it
const FORBIDDEN_FILES = [/(^|\/)\.env/, /^\.auth(\/|$)/, /^tests\/(fixtures(\/|$)|$)/];

const CREDENTIAL_VALUES: Array<[RegExp, string]> = [
    ...SECRET_PATTERNS.filter(([, label]) => label === "an email address"),
    [/\bLOGIN_(?:EMAIL|PASSWORD)_\w+\s*=\s*["'`]?[^\s"'`]/, "a LOGIN_* value"],
    [/\bpassword\b["'`]?\s*[:=]\s*["'][^"'\n]+["']/i, "a password"],
    [/\bpassword\b\s*[:=]\s*(?=\S*\d)\S{4,}/i, "a password"],
    [/\b(?:login|inputPassword)\([^)\n]*["'][^"'\n]+["']/, "a password"],
];

// The planned spec: "## Scenarios" and "### Spec..." under "## Changes by Layer"
function specSections(planPath: string): Array<[string, string]> {
    return [...readMarkdown(planPath).sections].filter(([name]) => name === "Scenarios" || name.startsWith("Changes by Layer/Spec"));
}

// The clause a match is in, and the part of it before the match
function clauseAround(text: string, start: number, end: number): { before: string; whole: string } {
    let from = 0;
    let to = text.length;
    for (const boundary of text.matchAll(CLAUSE_END)) {
        const boundaryEnd = boundary.index + boundary[0].length;
        if (boundaryEnd <= start) {
            from = boundaryEnd;
        } else if (boundary.index >= end) {
            to = boundary.index;
            break;
        }
    }
    return { before: text.slice(from, start), whole: text.slice(from, to) };
}

// "does not use LoginTestFlow" and "the storageState fixture calls LoginTestFlow.login()" are not login steps
function isExplanation(text: string, start: number, end: number): boolean {
    const { before, whole } = clauseAround(text, start, end);
    return NEGATION.test(before) || LOGIN_FIXTURE_MENTION.test(whole);
}

export function loginPairingIssue(planPath: string): string | null {
    const text = specSections(planPath).map(([, body]) => body).join("\n");
    const missing: string[] = [];
    if (!USES_LOGIN_FIXTURE.test(text)) missing.push("test.use({ loggedIn: true })");
    if (!SKIPS_WITHOUT_CREDENTIAL.test(text)) missing.push("test.skip on credential");
    return missing.length === 0 ? null : `the planned spec does not state: ${missing.join(", ")}`;
}

export function loginStepIssue(planPath: string): string | null {
    const found = new Set<string>();
    for (const [name, body] of specSections(planPath)) {
        // Odd parts are inside a fenced code block, where every match is planned code
        body.split(/^\s*```.*$/m).forEach((part, index) => {
            const inFence = index % 2 === 1;
            for (const [pattern, label] of LOGIN_STEPS) {
                for (const match of part.matchAll(pattern)) {
                    if (inFence || !isExplanation(part, match.index, match.index + match[0].length)) found.add(`${label} in "${name}"`);
                }
            }
        });
    }
    return found.size === 0 ? null : `the planned spec logs in itself: ${[...found].join(", ")}`;
}

export function forbiddenRelevantFiles(planPath: string): string[] {
    return [...plannedPaths(planPath)].filter(file => FORBIDDEN_FILES.some(pattern => pattern.test(file)));
}

// The kinds of credential value found, never the value
export function credentialKinds(planPath: string): string[] {
    const content = fs.readFileSync(planPath, "utf8");
    return [...new Set(CREDENTIAL_VALUES.filter(([pattern]) => pattern.test(content)).map(([, label]) => label))];
}
