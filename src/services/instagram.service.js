// Cliente mínimo da API oficial do Instagram. Sem automação de navegador e
// sem senha (briefing, seção 4, passo 9).
//
// Aceita os dois tipos de chave que o painel da Meta gera:
//   'IG...'   Instagram Login          -> graph.instagram.com, conta via /me
//   'EAA...'  Login do Facebook para   -> graph.facebook.com, conta pelo
//             Empresas (login unificado)   INSTAGRAM_USER_ID do .env
//
// Publicação de imagem = 2 passos (iguais nos dois tipos):
//   1. POST /{ig-user-id}/media          cria o contêiner (image_url + caption)
//   2. POST /{ig-user-id}/media_publish  publica o contêiner

const HOSTS = {
    instagram: 'https://graph.instagram.com',
    facebook: 'https://graph.facebook.com'
};

const REQUEST_TIMEOUT_MS = 30000;

function apiVersion() {
    return process.env.INSTAGRAM_API_VERSION || 'v27.0';
}

// Tipo da chave pelo prefixo.
export function getTokenFlavor(token) {
    return String(token ?? '').startsWith('IG') ? 'instagram' : 'facebook';
}

export class InstagramApiError extends Error {
    constructor(message, { status = null, code = null, subcode = null } = {}) {
        super(message);
        this.name = 'InstagramApiError';
        this.status = status;
        this.code = code;
        this.subcode = subcode;
    }
}

// A chave vai no corpo (POST) ou na query (GET), nunca em log.
async function request(method, path, params, token, { versioned = true } = {}) {
    const host = HOSTS[getTokenFlavor(token)];
    const url = new URL(versioned ? `${host}/${apiVersion()}/${path}` : `${host}/${path}`);
    const query = new URLSearchParams({ ...params, access_token: token });
    const init = { method, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) };

    if (method === 'GET') {
        url.search = query.toString();
    } else {
        init.body = query;
    }

    // Falha de rede lança TypeError/AbortError: resultado desconhecido.
    const response = await fetch(url, init);
    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.error) {
        throw new InstagramApiError(
            data.error?.error_user_msg || data.error?.message || `HTTP ${response.status}`,
            {
                status: response.status,
                code: data.error?.code ?? null,
                subcode: data.error?.error_subcode ?? null
            }
        );
    }

    return data;
}

// Conta do Instagram que será usada: { userId, username }.
export async function getAccount(token) {
    if (getTokenFlavor(token) === 'instagram') {
        const data = await request('GET', 'me', { fields: 'user_id,username' }, token);

        return { userId: String(data.user_id), username: data.username };
    }

    const userId = String(process.env.INSTAGRAM_USER_ID ?? '').trim();

    if (!/^\d+$/.test(userId)) {
        throw new Error(
            'INSTAGRAM_USER_ID não configurado no .env (número da conta do Instagram, ' +
            'mostrado no painel da Meta abaixo do nome da conta).'
        );
    }

    const data = await request('GET', userId, { fields: 'id,username' }, token);

    return { userId: String(data.id), username: data.username };
}

export async function createImageContainer(token, userId, { imageUrl, caption }) {
    const data = await request('POST', `${userId}/media`, { image_url: imageUrl, caption }, token);

    return String(data.id);
}

// IN_PROGRESS, FINISHED, PUBLISHED, ERROR ou EXPIRED.
export async function getContainerStatus(token, containerId) {
    const data = await request('GET', containerId, { fields: 'status_code' }, token);

    return data.status_code;
}

export async function publishContainer(token, userId, containerId) {
    const data = await request('POST', `${userId}/media_publish`, { creation_id: containerId }, token);

    return String(data.id);
}

// Id da publicação mais recente do perfil (recuperação após erro ambíguo).
export async function getLatestMediaId(token, userId) {
    const data = await request('GET', `${userId}/media`, { fields: 'id', limit: '1' }, token);

    return data.data?.[0]?.id ?? null;
}

// Uso da cota de publicações via API nas últimas 24 horas.
export async function getPublishingLimit(token, userId) {
    const data = await request(
        'GET',
        `${userId}/content_publishing_limit`,
        { fields: 'quota_usage,config' },
        token
    );

    return data.data?.[0] ?? null;
}

// Chave 'IG': renova a de longa duração (precisa ter mais de 24h e não ter
// expirado). Retorna { accessToken, expiresIn } (segundos).
export async function refreshAccessToken(token) {
    if (getTokenFlavor(token) !== 'instagram') {
        throw new Error('Este tipo de chave não é renovado automaticamente.');
    }

    const data = await request(
        'GET',
        'refresh_access_token',
        { grant_type: 'ig_refresh_token' },
        token,
        { versioned: false }
    );

    return { accessToken: data.access_token, expiresIn: Number(data.expires_in) };
}

// Data em que uma validade da Meta termina (segundos Unix; 0 = nunca).
// Considera a mais próxima entre a da chave e a do acesso aos dados.
export function computeTokenExpiry({ expires_at: expiresAt, data_access_expires_at: dataAccess }) {
    const limits = [expiresAt, dataAccess]
        .map(Number)
        .filter(value => Number.isFinite(value) && value > 0);

    return limits.length > 0 ? new Date(Math.min(...limits) * 1000) : null;
}

// Chave do app ("ID|chave secreta"), exigida pela Meta para consultar a
// validade de chaves do login unificado. Opcional: null se não configurada.
export function getAppAccessToken() {
    const appId = String(process.env.META_APP_ID ?? '').trim();
    const appSecret = String(process.env.META_APP_SECRET ?? '').trim();

    return appId && appSecret ? `${appId}|${appSecret}` : null;
}

// Chave 'EAA': consulta validade e permissões no próprio Facebook.
// Retorna { isValid, expiresAt (Date ou null = sem prazo), scopes }.
export async function inspectToken(token, appAccessToken) {
    const data = await request('GET', 'debug_token', { input_token: token }, appAccessToken);
    const info = data.data ?? {};

    return {
        isValid: Boolean(info.is_valid),
        expiresAt: computeTokenExpiry(info),
        scopes: info.scopes ?? []
    };
}

export const instagramApi = {
    getAccount,
    createImageContainer,
    getContainerStatus,
    publishContainer,
    getLatestMediaId
};
