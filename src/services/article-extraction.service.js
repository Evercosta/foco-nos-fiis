import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';

export async function extractArticle(url) {
    let dom;

    try {
        // Valida o endereço recebido.
        const parsedUrl = new URL(url);

        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            throw new Error('Protocolo de URL não permitido.');
        }

        // Busca o conteúdo da página.
        const response = await fetch(url, {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(20000),
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; FocoNosFiis/1.0)',
                'Accept': 'text/html,application/xhtml+xml'
            }
        });

        if (!response.ok) {
            const messages = {
                403: 'Acesso bloqueado pelo portal.',
                404: 'Notícia não encontrada.',
                429: 'Limite de requisições atingido.',
                500: 'Erro interno no portal.',
                502: 'Portal temporariamente indisponível.',
                503: 'Serviço temporariamente indisponível.'
            };

            throw new Error(
                messages[response.status] ||
                `Erro HTTP: ${response.status}`
            );
        }

        const contentType = response.headers.get('content-type') || '';

        if (!contentType.includes('text/html')) {
            throw new Error('A página não retornou conteúdo HTML.');
        }

        const contentLength = Number(
            response.headers.get('content-length') || 0
        );

        if (contentLength > 5 * 1024 * 1024) {
            throw new Error('Página excede o limite de 5 MB.');
        }

        const html = await response.text();

        // Cria o documento DOM.
        dom = new JSDOM(html, {
            url: response.url
        });

        const document = dom.window.document;

        // Tenta identificar a data de publicação.
        const publishedAt =
            document.querySelector('meta[property="article:published_time"]')?.content ||
            document.querySelector('meta[name="date"]')?.content ||
            document.querySelector('time[datetime]')?.getAttribute('datetime') ||
            null;

        // Extrai o conteúdo principal.
        const reader = new Readability(document);

        const article = reader.parse();

        if (!article || !article.textContent?.trim()) {
            throw new Error('Não foi possível extrair o conteúdo do artigo.');
        }

        return {
            success: true,

            originalUrl: url,
            finalUrl: response.url,

            title: article.title,
            byline: article.byline,
            siteName: article.siteName,
            excerpt: article.excerpt,

            publishedAt,

            content: article.textContent.trim(),
            contentLength: article.textContent.trim().length
        };

    } catch (error) {
        console.error(
            'Erro na extração do artigo:',
            error.message
        );

        return {
            success: false,
            originalUrl: url,
            error: error.message
        };

    } finally {
        if (dom) {
            dom.window.close();
        }
    }
}