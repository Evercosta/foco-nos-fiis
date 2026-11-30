import {
    resolveGoogleNews
} from '@webcrawlerapi/google-news-url-resolver';

export async function resolveGoogleNewsUrl(googleUrl) {
    try {
        const result = await resolveGoogleNews(googleUrl, {
            hl: 'pt-BR',
            gl: 'BR',
            ceid: 'BR:pt-419',
            timeoutMs: 20000
        });

        return {
            success: true,
            originalUrl: googleUrl,
            resolvedUrl: result.url,
            method: result.method
        };

    } catch (error) {
        console.error(
            'Erro ao resolver link do Google News:',
            error.message
        );

        return {
            success: false,
            originalUrl: googleUrl,
            resolvedUrl: null,
            error: error.message,
            code: error.code || null
        };
    }
}