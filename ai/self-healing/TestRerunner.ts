import fs from "fs";
import { exec } from "child_process";
import { frameworkConfig } from "../../config/framework.config.js";

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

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

            // Keep a bounded tail of the child output so a failed rerun carries its reason
            const tailChars = frameworkConfig.healingRerunOutputTailChars;
            let output = "";
            const keep = (chunk: string | Buffer) => {
                output = (output + chunk.toString()).slice(-2 * tailChars);
            };
            child.stdout?.on("data", keep);
            child.stderr?.on("data", keep);

            child.on("close", code => {
                if (code === 0) {
                    console.log("Rerun passed.");
                    resolve();
                } else {
                    const tail = output.replace(ANSI, "").slice(-tailChars).trim();
                    reject(
                        new Error(
                            `Rerun failed with exit code ${code}` +
                            (tail ? `\n--- rerun output (last ${tailChars} chars) ---\n${tail}` : "")
                        )
                    );
                }
            });
        });
    }
}
