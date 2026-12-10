export const frameworkConfig = {
    artifactFolder: "artifacts",
    authFolder: ".auth",
    screenshotName: "screenshot.png",
    domName: "dom.html",
    metadataName: "metadata.json",
    promtName: "prompt.txt",
    aiResponseName_md: "ai-response.md",
    aiResponseName_json: "ai-response.json",
    componentName: "component.ts",
    locatorPath_json: "locator.patch.json",
    maxHealingRetries: 2,
    healingTimeoutPerRetryMs: 60_000,
    healingRerunOutputFolder: "test-results/healing-rerun",
    healingRerunArtifactFolderPrefix: "rerun-attempt-",
    healingAttemptFileSuffix: ".attempt-",
    imageDetail: "high" as const
};