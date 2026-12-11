import "dotenv/config";
import fs from "fs";
import path from "path";
import OpenAI from "openai";
import type { ReasoningEffort } from "openai/resources/shared";
import { frameworkConfig } from "../../config/framework.config.js";
import { FailureAnalysis } from "../../models/ai/AIAnalysis.js";
import { Metadata } from "./Metadata.js";
import { buildPrompt, PreviousAttempt } from "./promptBuilder.js";
import { FAILURE_ANALYSIS_PROMPT as FAILURE_ANALYSIS_PROMPT } from "./prompts/FailureAnalysisPrompt.js";
import MarkdownReport from "./MarkdownReport.js";

if (!process.env.OPEN_API_KEY) {
    throw new Error("OPEN_API_KEY is missing from .env");
}
const client = new OpenAI({ apiKey: process.env.OPEN_API_KEY });

const analysisModel = process.env.OPEN_ANALYSIS_MODEL;
if (!analysisModel) {
    throw new Error("OPEN_ANALYSIS_MODEL is missing from .env");
}

const analysisReasoningEffort = (process.env.OPEN_ANALYSIS_REASONING_EFFORT || "medium") as ReasoningEffort;

export default class FailureAnalyzer {

    public async analyze(folder: string, previousAttempts: PreviousAttempt[] = []): Promise<FailureAnalysis> {
        const metadata: Metadata = JSON.parse(
            fs.readFileSync(
                path.join(folder, frameworkConfig.metadataName),
                "utf8"
            )
        );

        const html = fs.readFileSync(
            path.join(folder, frameworkConfig.domName),
            "utf8"
        );

        const image = fs.readFileSync(
            path.join(folder, frameworkConfig.screenshotName)
        );
        const base64 = image.toString("base64");

        const component = fs.readFileSync(
            path.join(folder, frameworkConfig.componentName),
            "utf8"
        );

        const textPrompt = buildPrompt(metadata, html, component, previousAttempts);

        fs.writeFileSync(
            path.join(folder, frameworkConfig.promtName),
            textPrompt,
            "utf8"
        );

        const response = await client.responses.create({
            model: analysisModel,
            reasoning: { effort: analysisReasoningEffort },
            input: [
                {
                    role: "system",
                    content: [
                        {
                            type: "input_text",
                            text: FAILURE_ANALYSIS_PROMPT
                        }
                    ]
                },
                {
                    role: "user",
                    content: [
                        {
                            type: "input_text",
                            text: textPrompt
                        },
                        {
                            type: "input_image",
                            image_url: `data:image/png;base64,${base64}`,
                            detail: frameworkConfig.imageDetail
                        }
                    ]
                }
            ]
        });

        const analysis: FailureAnalysis = JSON.parse(response.output_text);

        fs.writeFileSync(
            path.join(folder, frameworkConfig.aiResponseName_json),
            JSON.stringify(analysis, null, 4),
            "utf8"
        );

        fs.writeFileSync(
            path.join(folder, frameworkConfig.aiResponseName_md),
            MarkdownReport.generate(analysis),
            "utf8"
        );

        return analysis;
    }
}
