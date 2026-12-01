import { GoogleGenAI } from '@google/genai';

// Provedor Gemini. Interface comum a todos os provedores (ver src/ai/index.js):
//   name, model, generateJson({ system, prompt, schema, temperature })
export function createGeminiProvider() {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
        throw new Error('GEMINI_API_KEY não configurada.');
    }

    const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
    const client = new GoogleGenAI({ apiKey });

    return {
        name: 'gemini',
        model,

        async generateJson({ system, prompt, schema, temperature = 0.2 }) {
            const response = await client.models.generateContent({
                model,
                contents: prompt,
                config: {
                    systemInstruction: system,
                    temperature,
                    responseMimeType: 'application/json',
                    responseJsonSchema: schema
                }
            });

            const text = response.text;

            if (!text) {
                throw new Error('O Gemini retornou uma resposta vazia.');
            }

            return JSON.parse(text);
        }
    };
}
