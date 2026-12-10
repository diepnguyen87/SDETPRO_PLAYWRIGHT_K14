import { LocatorPatch } from "./LocatorPatch.js";

export type HealingStatus = "HEALED" | "MANUAL" | "FAILED" | "SKIPPED";

export interface HealingPatch extends LocatorPatch {
    sourceFile: string;
}

export interface HealingResult {
    status:                HealingStatus;
    rootCause?:            string;
    patchType?:            string;
    rootCauseConfidence?:  number;
    patchConfidence?:      number;
    patches?:              HealingPatch[];
    reason?:               string;
    retryCount:            number;
}
