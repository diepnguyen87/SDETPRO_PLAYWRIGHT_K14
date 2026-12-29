// Exports the manual test cases in knowledge-base/test-cases/*.md for people to read and execute.
//   yarn testcases:export
// Writes test-cases.html (all areas) and one <area>.xlsx per area to harness-results/testcases/. Writes nothing and
// exits 1 when a test case is malformed or its Automation Mapping does not match the tagged tests (spec, title, suite)
// Playwright lists. A test that is not in the code yet is exported as "Planned" until the plan of its REQ is Implemented.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { TAG } from "../../constant/Tag.js";
import { PLANS_DIR, readStatus } from "../agent/runner.js";
import { PROJECT_ROOT, readMarkdown } from "../checks/markdown.js";
import { STATUSES } from "../checks/plan-check.js";
import { toXlsx } from "./xlsx.js";

const SOURCE_DIR = path.join(PROJECT_ROOT, "knowledge-base", "test-cases");
const OUTPUT_DIR = path.join(PROJECT_ROOT, "harness-results", "testcases");
const LIST_COLUMNS = ["#", "Summary", "Steps", "Test data", "Expected"];
const MAPPING_COLUMNS = ["#", "Spec", "Test title", "Suite", "Requirement"];
const RESULT_COLUMNS = ["Actual", "Pass/Fail", "Tester", "Date"];

type TestCase = { id: string; summary: string; steps: string; data: string; expected: string; spec: string; title: string; suite: string; requirement: string; planned: boolean };
type Area = { title: string; notes: string[]; cases: TestCase[] };
type ListedSuite = { title: string; specs?: Array<{ title: string }>; suites?: ListedSuite[] };

const issues: string[] = [];

function readTable(file: string, body: string | undefined, columns: string[]): string[][] {
    const rows = (body ?? "").split("\n").filter(line => line.startsWith("|"))
        .map(line => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim()));
    if (rows.length === 0 || rows[0].join("|") !== columns.join("|")) {
        issues.push(`${file}: expected a table with the columns ${columns.join(" | ")}`);
        return [];
    }
    return rows.slice(2).filter(row => {
        const valid = row.length === columns.length && row.every(cell => cell !== "");
        if (!valid) issues.push(`${file}: ${row[0]} needs ${columns.length} non-empty cells`);
        return valid;
    });
}

function readArea(fileName: string): Area {
    const { title, preamble, sections } = readMarkdown(path.join(SOURCE_DIR, fileName));
    const mapping = new Map<string, string[]>();
    for (const row of readTable(fileName, sections.get("Automation Mapping"), MAPPING_COLUMNS)) {
        if (mapping.has(row[0])) issues.push(`${fileName}: ${row[0]} is mapped twice`);
        mapping.set(row[0], row);
    }

    const cases: TestCase[] = [];
    for (const [id, summary, steps, data, expected] of readTable(fileName, sections.get("Test Case List"), LIST_COLUMNS)) {
        const mapped = mapping.get(id);
        mapping.delete(id);
        if (!mapped) {
            issues.push(`${fileName}: ${id} has no Automation Mapping row`);
            continue;
        }
        if (stepNumbers(steps) !== stepNumbers(expected)) issues.push(`${fileName}: ${id} Expected numbers do not match the step numbers`);
        const [, spec, testTitle, suite, requirement] = mapped.map(cell => cell.replace(/`/g, ""));
        cases.push({ id, summary, steps, data, expected, spec, title: testTitle, suite, requirement, planned: false });
    }
    for (const id of mapping.keys()) issues.push(`${fileName}: ${id} is mapped but not in the Test Case List`);

    const notes = preamble.split("\n").filter(line => line.startsWith("- ")).map(line => line.slice(2));
    return { title: title.replace(/^Test Cases:\s*/, ""), notes, cases };
}

function stepNumbers(cell: string): string {
    return cell.split("<br>").map(line => /^(\d+)\. /.exec(line)?.[1]).filter(Boolean).join(",");
}

// "spec | title | suite" of every test whose title starts with a TAG
function listTaggedTests(): Set<string> {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "testcases-"));
    const listFile = path.join(tempDir, "list.json");
    try {
        execFileSync("yarn", ["playwright", "test", "--list", "--reporter=json", "--config=playwright.config.web.js"], {
            cwd: PROJECT_ROOT, stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: listFile },
        });
        const tests = new Set<string>();
        const visit = (suite: ListedSuite, spec: string): void => {
            for (const { title } of suite.specs ?? []) {
                const tag = Object.values(TAG).find(value => title.startsWith(`${value} | `));
                if (tag) tests.add(testKey(spec, title.slice(tag.length + 3), tag.slice(1)));
            }
            for (const child of suite.suites ?? []) visit(child, spec);
        };
        // The top-level suite title is the spec path; a test's own "file" is tests/fixtures/base.ts because of its wrapper
        for (const suite of JSON.parse(fs.readFileSync(listFile, "utf8")).suites as ListedSuite[]) visit(suite, suite.title);
        return tests;
    } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
    }
}

function testKey(spec: string, title: string, suite: string): string {
    return `${spec} | ${title} | ${suite}`;
}

// True while the plan of a REQ the test case cites has not reached Implemented
function isPlanned(requirement: string): boolean {
    const plans = fs.readdirSync(path.join(PROJECT_ROOT, PLANS_DIR));
    return (requirement.match(/REQ-\d+/g) ?? []).some(req => {
        const plan = plans.find(file => file.startsWith(`${req}-`) && file.endsWith(".md"));
        const status = plan ? readStatus(path.join(PROJECT_ROOT, PLANS_DIR, plan)) : null;
        const index = (STATUSES as readonly string[]).indexOf(status ?? "");
        return index !== -1 && index < STATUSES.indexOf("Implemented");
    });
}

function checkMapping(cases: TestCase[]): void {
    const tests = listTaggedTests();
    const ids = new Set<string>();
    const covered = new Set<string>();
    for (const testCase of cases) {
        const { id, spec, title, suite, requirement } = testCase;
        const key = testKey(spec, title, suite);
        if (ids.has(id)) issues.push(`${id} is used more than once`);
        if (covered.has(key)) issues.push(`${id}: test already covered by another test case: ${key}`);
        if (!tests.has(key)) {
            testCase.planned = isPlanned(requirement);
            if (!testCase.planned) issues.push(`${id}: no such test in the code: ${key}`);
        }
        ids.add(id);
        covered.add(key);
    }
    for (const key of tests) if (!covered.has(key)) issues.push(`Test without a test case: ${key}`);
}

function toText(markdown: string): string {
    return markdown.replace(/<br>/g, "\n").replace(/&nbsp;/g, " ").replace(/\*\*|`/g, "");
}

function toWorkbook({ title, notes, cases }: Area): Buffer {
    return toXlsx({
        name: title,
        notes: notes.map(toText),
        header: [...LIST_COLUMNS, ...RESULT_COLUMNS, "Suite", "Requirement", "Automated by"],
        rows: cases.map(c => [c.id, c.summary, c.steps, c.data, c.expected, ...RESULT_COLUMNS.map(() => ""), c.suite, c.requirement, c.planned ? "Planned" : `${c.spec} > ${c.title}`].map(toText)),
        widths: [18, 28, 50, 40, 55, 30, 11, 14, 12, 12, 24, 40],
    });
}

function toHtml(markdown: string): string {
    return markdown.split("<br>").map(line => {
        const indented = line.startsWith("&nbsp;");
        const text = line.replace(/&nbsp;/g, "").trim()
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
        return `<div${indented ? ' class="sub"' : ""}>${text}</div>`;
    }).join("");
}

function toPage(areas: Area[]): string {
    const total = areas.reduce((sum, area) => sum + area.cases.length, 0);
    const suites = [...new Set(areas.flatMap(area => area.cases.map(c => c.suite)))];
    const sections = areas.map(({ title, notes, cases }) => `
<section>
<h2>${toHtml(title)}</h2>
<ul>${notes.map(note => `<li>${toHtml(note)}</li>`).join("")}</ul>
<table>
<thead><tr>${[...LIST_COLUMNS, "Suite"].map(column => `<th>${column}</th>`).join("")}</tr></thead>
<tbody>${cases.map(c => `
<tr data-suite="${c.suite}"><td class="id">${c.id}</td>${[c.summary, c.steps, c.data, c.expected, c.suite].map(cell => `<td>${toHtml(cell)}</td>`).join("")}</tr>`).join("")}
</tbody>
</table>
</section>`).join("\n");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Test Cases</title>
<style>
body { font: 14px/1.5 system-ui, sans-serif; margin: 24px; color: #1f2328; background: #fff; }
.filters { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; }
.filters input, .filters select { font: inherit; padding: 6px 8px; }
.filters input { width: 280px; }
section { overflow-x: auto; }
table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 1100px; }
th:nth-child(1) { width: 145px; } th:nth-child(2) { width: 13%; } th:nth-child(3) { width: 25%; } th:nth-child(4) { width: 20%; } th:nth-child(6) { width: 80px; }
th, td { border: 1px solid #d0d7de; padding: 8px; text-align: left; vertical-align: top; }
th { background: #f6f8fa; }
.id { white-space: nowrap; font-weight: 600; }
.sub { padding-left: 20px; }
code { background: #eff1f3; padding: 1px 4px; border-radius: 4px; }
li div { display: inline; }
[hidden] { display: none; }
@media print { .filters { display: none; } body { margin: 0; font-size: 10px; } table { min-width: 0; } tr { break-inside: avoid; } @page { size: landscape; } }
</style>
</head>
<body>
<h1>Test Cases</h1>
<div class="filters">
<input id="text" type="search" placeholder="Search" aria-label="Search">
<select id="suite" aria-label="Suite"><option value="">All suites</option>${suites.map(suite => `<option>${suite}</option>`).join("")}</select>
<span id="count">${total} of ${total}</span>
</div>
${sections}
<script>
const text = document.getElementById("text"), suite = document.getElementById("suite"), rows = [...document.querySelectorAll("tbody tr")];
function filter() {
    const query = text.value.trim().toLowerCase();
    for (const row of rows) row.hidden = !(row.textContent.toLowerCase().includes(query) && (!suite.value || row.dataset.suite === suite.value));
    for (const section of document.querySelectorAll("section")) section.hidden = !section.querySelector("tbody tr:not([hidden])");
    document.getElementById("count").textContent = rows.filter(row => !row.hidden).length + " of " + rows.length;
}
text.addEventListener("input", filter);
suite.addEventListener("change", filter);
</script>
</body>
</html>
`;
}

const files = fs.readdirSync(SOURCE_DIR).filter(file => file.endsWith(".md") && file !== "_TEMPLATE.md").sort();
const areas = files.map(readArea);
const allCases = areas.flatMap(area => area.cases);
checkMapping(allCases);

if (issues.length > 0) {
    console.log(`FAILED testcases:export — ${issues.length} issue(s), nothing exported:`);
    for (const issue of issues) console.log(`  - ${issue}`);
    process.exitCode = 1;
} else {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const outputs: Array<[string, string | Buffer]> = [["test-cases.html", toPage(areas)]];
    areas.forEach((area, index) => outputs.push([files[index].replace(/\.md$/, ".xlsx"), toWorkbook(area)]));
    for (const [name, content] of outputs) {
        fs.writeFileSync(path.join(OUTPUT_DIR, name), content);
        console.log(`Wrote ${path.relative(PROJECT_ROOT, path.join(OUTPUT_DIR, name))}`);
    }
    const planned = allCases.filter(c => c.planned).map(c => c.id);
    console.log(`${allCases.length} test cases, ${planned.length === 0 ? "all matching the tagged tests" : `planned (no test yet): ${planned.join(", ")}`}`);
}
