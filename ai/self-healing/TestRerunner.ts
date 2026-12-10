import fs from "fs";
import { exec } from "child_process";

export default class TestRerunner {

    public static run(command: string, artifactFolder: string): Promise<void> {

        return new Promise((resolve, reject) => {
            console.log(`Rerunning test: ${command}`);

            // Remove a stale rerun folder so only this rerun's evidence is read afterwards
            fs.rmSync(artifactFolder, { recursive: true, force: true });

            // Pass HEALING_RERUN=true so the child process skips self-healing,
            // preventing recursive healing loops. HEALING_RERUN_ARTIFACT_FOLDER is
            // where the child collects its failure evidence (never the parent's folder).
            const child = exec(command, {
                env: { ...process.env, HEALING_RERUN: "true", HEALING_RERUN_ARTIFACT_FOLDER: artifactFolder }
            });

            // Pipe child output to the parent process console
            child.stdout?.pipe(process.stdout);
            child.stderr?.pipe(process.stderr);

            child.on("close", code => {
                if (code === 0) {
                    console.log("Rerun passed.");
                    resolve();
                } else {
                    reject(
                        new Error(`Rerun failed with exit code ${code}`)
                    );
                }
            });
        });
    }
}
