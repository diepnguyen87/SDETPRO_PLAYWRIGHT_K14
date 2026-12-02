import OpenAI from "openai";

const BATCH_SIZE = 100;

export default class EmbeddingService {

    private readonly client: OpenAI;
    private readonly model: string;

    constructor() {
        if (!process.env.OPEN_API_KEY) throw new Error("OPEN_API_KEY is missing from .env");
        const model = process.env.OPEN_EMBEDDING_MODEL;
        if (!model) throw new Error("OPEN_EMBEDDING_MODEL is missing from .env");
        this.client = new OpenAI({ apiKey: process.env.OPEN_API_KEY });
        this.model = model;
    }

    public async embed(texts: string[]): Promise<number[][]> {
        const vectors: number[][] = [];
        for (let start = 0; start < texts.length; start += BATCH_SIZE) {
            const response = await this.client.embeddings.create({ model: this.model, input: texts.slice(start, start + BATCH_SIZE) });
            vectors.push(...response.data.sort((a, b) => a.index - b.index).map(item => item.embedding));
        }
        return vectors;
    }
}
