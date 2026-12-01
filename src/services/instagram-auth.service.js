// Chave de acesso do Instagram: semente no .env, estado no banco.
//
// Chave 'IG...'  (Instagram Login): renovada automaticamente pela rotina.
// Chave 'EAA...' (login unificado/Facebook): a validade é consultada na Meta
//                e a rotina avisa quando estiver perto de expirar; a renovação
//                é feita gerando uma nova chave no painel.

import { createHash } from 'node:crypto';

import pool from '../config/database.js';
import { getSaoPauloDateTime } from '../utils/calendar.js';

import {
    getTokenFlavor,
    refreshAccessToken,
    inspectToken,
    getAppAccessToken
} from './instagram.service.js';

// Renova (IG) ou avisa (EAA) quando faltarem menos dias que isto.
const WARN_OR_REFRESH_DAYS_LEFT = 10;

// Chave sem prazo de validade.
const NEVER_EXPIRES = new Date('9999-12-31T00:00:00Z');

function hash(value) {
    return createHash('sha256').update(value).digest('hex');
}

async function seedFromEnv(envToken) {
    await pool.execute(`
        INSERT INTO instagram_auth (id, access_token, expires_at, seed_hash, refreshed_at, updated_at)
        VALUES (1, ?, NULL, ?, NULL, NOW())
        ON DUPLICATE KEY UPDATE
            access_token = VALUES(access_token),
            expires_at = NULL,
            seed_hash = VALUES(seed_hash),
            refreshed_at = NULL,
            updated_at = NOW()
    `, [envToken, hash(envToken)]);
}

async function saveExpiry(expiresAt) {
    await pool.execute(
        'UPDATE instagram_auth SET expires_at = ?, updated_at = NOW() WHERE id = 1',
        [expiresAt]
    );
}

function daysUntil(date) {
    return Math.floor((date.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}

// Chave 'EAA': confere validade na Meta (quando ainda desconhecida) e
// avisa/bloqueia conforme o prazo. A consulta exige a chave do app
// (META_APP_ID + META_APP_SECRET); sem ela, segue sem conferir.
async function checkFacebookToken(token, storedExpiresAt) {
    let expiresAt = storedExpiresAt;

    if (!expiresAt) {
        const appAccessToken = getAppAccessToken();

        if (!appAccessToken) {
            return token;
        }

        let info;

        try {
            info = await inspectToken(token, appAccessToken);
        } catch (error) {
            console.warn(`Aviso: não foi possível conferir a validade da chave do Instagram (${error.message}).`);
            return token;
        }

        if (!info.isValid) {
            throw new Error(
                'A chave do Instagram é inválida ou foi revogada. ' +
                'Gere uma nova no painel da Meta e cole em INSTAGRAM_ACCESS_TOKEN.'
            );
        }

        expiresAt = info.expiresAt ?? NEVER_EXPIRES;
        await saveExpiry(expiresAt);
    }

    const daysLeft = daysUntil(expiresAt);

    if (daysLeft < 0) {
        throw new Error(
            'A chave do Instagram expirou. Gere uma nova no painel da Meta ' +
            'e cole em INSTAGRAM_ACCESS_TOKEN.'
        );
    }

    if (daysLeft < WARN_OR_REFRESH_DAYS_LEFT) {
        console.warn(
            `Aviso: a chave do Instagram expira em ${getSaoPauloDateTime(expiresAt)} ` +
            `(${daysLeft} dia(s)). Gere uma nova no painel da Meta.`
        );
    }

    return token;
}

// Chave 'IG': renova se estiver perto de expirar ou com validade desconhecida.
async function refreshInstagramToken(token, { needsRefresh, expired }) {
    if (!needsRefresh) {
        return token;
    }

    try {
        const refreshed = await refreshAccessToken(token);

        await pool.execute(`
            UPDATE instagram_auth
            SET access_token = ?,
                expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
                refreshed_at = NOW(),
                updated_at = NOW()
            WHERE id = 1
        `, [refreshed.accessToken, refreshed.expiresIn]);

        return refreshed.accessToken;

    } catch (error) {
        if (expired) {
            throw new Error(
                'A chave do Instagram expirou e não pôde ser renovada. ' +
                'Gere uma nova no painel da Meta e cole em INSTAGRAM_ACCESS_TOKEN.'
            );
        }

        // Ex.: chave com menos de 24h ainda não pode ser renovada.
        console.warn(`Aviso: não foi possível renovar a chave do Instagram agora (${error.message}).`);

        return token;
    }
}

// Chave válida para usar agora.
export async function getInstagramToken() {
    const envToken = process.env.INSTAGRAM_ACCESS_TOKEN?.trim() || null;

    const [[row]] = await pool.execute(`
        SELECT
            access_token,
            seed_hash,
            expires_at,
            (expires_at IS NULL OR expires_at < DATE_ADD(NOW(), INTERVAL ? DAY)) AS needs_refresh,
            (expires_at IS NOT NULL AND expires_at < NOW()) AS expired
        FROM instagram_auth
        WHERE id = 1
    `, [WARN_OR_REFRESH_DAYS_LEFT]);

    let token;
    let state;

    // Primeira vez, ou chave nova colada no .env: ela passa a valer.
    if (!row || (envToken && row.seed_hash !== hash(envToken))) {
        if (!envToken) {
            throw new Error('INSTAGRAM_ACCESS_TOKEN não configurado no .env.');
        }

        await seedFromEnv(envToken);

        token = envToken;
        state = { expiresAt: null, needsRefresh: true, expired: false };

    } else {
        token = row.access_token;
        state = {
            expiresAt: row.expires_at,
            needsRefresh: Boolean(row.needs_refresh),
            expired: Boolean(row.expired)
        };
    }

    return getTokenFlavor(token) === 'instagram'
        ? refreshInstagramToken(token, state)
        : checkFacebookToken(token, state.expiresAt);
}

// Validade registrada da chave (para diagnóstico).
export async function getTokenInfo() {
    const [[row]] = await pool.execute(
        'SELECT access_token, expires_at, refreshed_at FROM instagram_auth WHERE id = 1'
    );

    if (!row) return null;

    return {
        flavor: getTokenFlavor(row.access_token),
        expiresAt: row.expires_at,
        neverExpires: row.expires_at?.getUTCFullYear?.() === 9999,
        refreshedAt: row.refreshed_at
    };
}
