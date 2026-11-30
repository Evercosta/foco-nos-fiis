import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY
});

const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite';

const responseSchema = {
    type: 'object',
    properties: {
        approved: {
            type: 'boolean'
        },
        ticker: {
            type: 'string'
        },
        relevance: {
            type: 'string',
            enum: ['alta', 'media', 'baixa']
        },
        category: {
            type: 'string',
            enum: [
                'resultado',
                'dividendos',
                'aquisicao',
                'venda',
                'emissao',
                'gestao',
                'mercado',
                'outros'
            ]
        },
        headline: {
            type: 'string'
        },
        caption: {
            type: 'string'
        },
        key_facts: {
            type: 'array',
            items: {
                type: 'string'
            }
        },
        rejection_reason: {
            type: 'string'
        }
    },
    required: [
        'approved',
        'ticker',
        'relevance',
        'category',
        'headline',
        'caption',
        'key_facts',
        'rejection_reason'
    ]
};

export async function analyzeNews({ news, article }) {
    try {
        if (!process.env.GEMINI_API_KEY) {
            throw new Error('GEMINI_API_KEY não configurada.');
        }

        const content = article?.content || article?.excerpt || '';

        if (!content.trim()) {
            throw new Error('A notícia não possui conteúdo para análise.');
        }

        const prompt = `
Você é o agente editorial do perfil Foco nos FIIs (@foconosfiis).

Sua função é analisar notícias sobre Fundos de Investimento Imobiliário
e preparar conteúdo informativo para publicação no Instagram.

DADOS DA NOTÍCIA:

Ticker cadastrado: ${news.ticker}
Título original: ${news.title}
Fonte: ${news.source}
Data de publicação: ${article.publishedAt || 'Não informada'}

CONTEÚDO:
${content}

REGRAS EDITORIAIS:

1. Analise se a notícia é realmente relevante para investidores de FIIs.

2. Verifique se o conteúdo corresponde ao ticker informado.
Não aprove notícias que tratem exclusivamente de outro fundo.

3. Priorize informações financeiras, resultados, dividendos,
aquisições, vendas, emissões e fatos relevantes.

4. Não invente valores, datas, percentuais ou acontecimentos.

5. Utilize somente informações presentes no conteúdo fornecido.

6. Se houver informações contraditórias, conteúdo insuficiente
ou dúvidas relevantes, não aprove a notícia.

7. Notícias antigas não devem ser aprovadas para publicação
atual sem uma justificativa editorial excepcional.

8. Crie uma manchete objetiva e uma legenda informativa.

9. A legenda deve apresentar os fatos, contextualizar sua
importância e terminar com um aviso educativo.

10. Não transforme opiniões em fatos.

11. Se rejeitar a notícia, explique o motivo em rejection_reason.

Retorne exclusivamente os campos definidos no JSON solicitado.
`;

        const response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
                temperature: 0.2,
                responseMimeType: 'application/json',
                responseJsonSchema: responseSchema
            }
        });

        const result = JSON.parse(response.text);

        return {
            success: true,
            provider: 'gemini',
            model,
            analysis: result
        };

    } catch (error) {
        console.error('Erro na análise com IA:', error);

        return {
            success: false,
            provider: 'gemini',
            error: error.message
        };
    }
}