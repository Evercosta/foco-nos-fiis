// Aviso de execução para um serviço de monitoramento de Cron
// (healthchecks.io ou compatível), configurado em HEALTHCHECK_URL.
//
//   <url>/start  a rotina começou (mede a duração; detecta travamentos)
//   <url>        terminou bem
//   <url>/fail   falhou ou precisa de atenção
//
// Se nenhum aviso chegar no horário esperado, o próprio serviço manda o
// alerta: assim também se descobre quando o Cron nem chegou a rodar.
// O corpo enviado traz só o status e o motivo, nada de chaves ou senhas.
// Falhas aqui nunca interrompem a rotina.

import { randomUUID } from 'node:crypto';

const PING_TIMEOUT_MS = 10_000;
const PING_ATTEMPTS = 2;
const BODY_MAX_LENGTH = 10_000;

const SUFFIX = { start: '/start', success: '', fail: '/fail' };

function getHealthcheckUrl() {
    const raw = process.env.HEALTHCHECK_URL?.trim();

    if (!raw) return null;

    try {
        const url = new URL(raw);
        return url.protocol === 'https:' ? url : null;
    } catch {
        return null;
    }
}

export function isHealthcheckConfigured() {
    return getHealthcheckUrl() !== null;
}

// Endereço do aviso. O rid liga o /start ao aviso final da mesma execução.
export function buildPingUrl(base, kind, runId) {
    if (!(kind in SUFFIX)) {
        throw new Error(`Tipo de aviso desconhecido: ${kind}`);
    }

    const url = new URL(base);

    url.pathname = url.pathname.replace(/\/+$/, '') + SUFFIX[kind];

    if (runId) url.searchParams.set('rid', runId);

    return url.toString();
}

// Cria o avisador de uma execução. Sem HEALTHCHECK_URL, não faz nada.
export function createMonitor({ fetchImpl = fetch, log = console.warn } = {}) {
    const base = getHealthcheckUrl();
    const runId = randomUUID();

    if (!base && process.env.HEALTHCHECK_URL?.trim()) {
        log('Aviso: HEALTHCHECK_URL inválido (precisa começar com https://). Monitoramento desligado.');
    }

    async function ping(kind, body = '') {
        if (!base) return false;

        const url = buildPingUrl(base, kind, runId);

        for (let attempt = 1; attempt <= PING_ATTEMPTS; attempt++) {
            try {
                const response = await fetchImpl(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                    body: String(body).slice(0, BODY_MAX_LENGTH),
                    signal: AbortSignal.timeout(PING_TIMEOUT_MS)
                });

                if (response.ok) return true;

                log(`Aviso: monitoramento respondeu HTTP ${response.status}.`);

            } catch (error) {
                log(`Aviso: falha ao avisar o monitoramento (${error.message}).`);
            }
        }

        return false;
    }

    return {
        enabled: Boolean(base),
        start: () => ping('start'),
        success: body => ping('success', body),
        fail: body => ping('fail', body)
    };
}

// Texto do aviso final.
export function buildReport({ runDate, status, message, attention = [] }) {
    const lines = [`${runDate}: ${status}`];

    if (message) lines.push(message);

    if (attention.length > 0) {
        lines.push('', 'Precisa de atenção:', ...attention.map(item => `- ${item}`));
    }

    return lines.join('\n');
}
