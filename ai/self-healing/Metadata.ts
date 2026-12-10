import path from "path";

export type FailureSource = "ACTION" | "ASSERTION";

// Single record of a failure, written as metadata.json by the collectors
export interface Metadata {
    failureSource: FailureSource;
    testName: string;
    testFile: string;
    browser: string;
    error: string;
    stackTrace: string;
    url: string;
    failedLocator: string;
    sourceFile: string;   // project-relative, "/" separators, "" when unknown
    timestamp: string;
}

// One path form for metadata sourceFile, so the same file always has the same string
export function toMetadataPath(file: string): string {
    if (!file) return "";
    return path.relative(process.cwd(), file).split(path.sep).join("/");
}
