import { Metadata } from "./Metadata.js";
import { frameworkConfig } from "../../config/framework.config.js";

// A failed attempt on the same failure folder, sent back to the AI on the next attempt
export interface PreviousAttempt {
    attempt: number;
    proposal?: { field: string; oldValue: string; newValue: string; patchConfidence: number };
    failure: string;
}

export function buildPrompt(
    metadata: Metadata,
    html: string,
    component: string,
    previousAttempts: PreviousAttempt[] = []
): string {
    const prompt = `
        You are a Senior Automation Engineer.
        The following Playwright locator failed.
        ====================================
        Test Name:
        ${metadata.testName}

        ====================================
        Component Source:
        The locator is declared inside this component.
        Find the locator variable that should be updated.
        ${component}
        ====================================

        Browser:
        ${metadata.browser}

        Current Locator:
        ${metadata.failedLocator}

        Error:
        ${metadata.error}

        Stack Trace:
        ${metadata.stackTrace}
        ====================================
        Below is the page DOM.
        ${html}
        ====================================
        Your task:
        1. Explain why the locator failed.
        2. Suggest the best Playwright locator.
        3. Explain why.
        4. Return confidence (0-100%).
        `;
    return previousAttempts.length > 0 ? prompt + formatPreviousAttempts(previousAttempts) : prompt;
}

function formatPreviousAttempts(previousAttempts: PreviousAttempt[]): string {
    const max = frameworkConfig.healingFeedbackMaxChars;
    const lines = ["", "        ====================================", "        Previous attempts on this failure (all failed):"];
    for (const { attempt, proposal, failure } of previousAttempts) {
        const bounded = failure.length > max ? failure.slice(0, max) + " … [truncated]" : failure;
        lines.push(`        Attempt ${attempt}:`);
        if (proposal) {
            lines.push(
                `          field: ${proposal.field}`,
                `          oldValue: ${proposal.oldValue}`,
                `          newValue: ${proposal.newValue}`,
                `          patchConfidence: ${proposal.patchConfidence}`
            );
        } else {
            lines.push("          No proposal (the analysis failed).");
        }
        lines.push(`          Failure: ${bounded}`);
    }
    lines.push(
        "        ====================================",
        "        Do not repeat any proposal listed above.",
        "        Do not raise patchConfidence for a listed proposal without new evidence from the DOM or the screenshot.",
        "        If there is no other credible candidate, return patchType MANUAL.",
        ""
    );
    return lines.join("\n");
}