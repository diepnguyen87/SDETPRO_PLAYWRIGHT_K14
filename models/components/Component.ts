import { Locator, Page, TestInfo } from "@playwright/test";
import SelfHealingSuccess from "../../ai/self-healing/SelfHealingSuccess.js";
import HealingEngine from "../../ai/self-healing/HealingEngine.js";
import ComponentFailureCollector from "../../ai/self-healing/collectors/ComponentFailureCollector.js";

export type ComponentConstructor<T extends Component> = new (component: Locator) => T
export default class Component {

    declare static selectorValue: string;

    protected sourceFile!: string;

    constructor(protected page: Page, protected componentLocator: Locator, protected testInfo: TestInfo) {
        this.page = page;
        this.componentLocator = componentLocator;
    }

    /*** COMMON ACTION ***/
    protected async withHealing<T>(
        selectorStr: string,
        action: (locator: Locator) => Promise<T>
    ): Promise<T> {
        const locator = this.componentLocator.locator(selectorStr);
        try {
            return await action(locator);
        } catch (e) {
            // Rerun child without an evidence folder: report pass/fail only
            if (HealingEngine.skipsCollection()) throw e;
            let result;
            try {
                const folder = await ComponentFailureCollector.collect(
                    {
                        page:               this.page,
                        componentLocator:   this.componentLocator,
                        testInfo:           this.testInfo,
                        componentClassName: this.constructor.name
                    },
                    selectorStr,
                    e
                );
                // Rerun child: evidence written to its own folder, the parent heals from it
                result = HealingEngine.isRerunProcess() ? null : await HealingEngine.handle(folder, this.testInfo);
            } catch (healingError) {
                console.error("[Component] Healing engine error:", healingError);
                throw e;
            }
            if (result?.status === "HEALED") throw new SelfHealingSuccess();
            throw e;
        }
    }
}
