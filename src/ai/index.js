import { createGeminiProvider } from './providers/gemini.provider.js';

// Para adicionar outro provedor: criar src/ai/providers/<nome>.provider.js
// com a mesma interface e registrá-lo aqui. Escolha via AI_PROVIDER no .env.
const PROVIDERS = {
    gemini: createGeminiProvider
};

let provider = null;

export function getAiProvider() {
    if (!provider) {
        const name = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
        const factory = PROVIDERS[name];

        if (!factory) {
            throw new Error(`Provedor de IA desconhecido: "${name}".`);
        }

        provider = factory();
    }

    return provider;
}
