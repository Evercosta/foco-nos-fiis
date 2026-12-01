// Diagnóstico da integração com o Instagram. NÃO publica nada.
// Confere a chave de acesso (e a renova se preciso), a conta, a cota de
// publicações e a configuração do endereço público das artes.
//
//   npm run instagram-check

import 'dotenv/config';

import pool from '../src/config/database.js';
import { getInstagramToken, getTokenInfo } from '../src/services/instagram-auth.service.js';
import { getAccount, getPublishingLimit } from '../src/services/instagram.service.js';
import { isPublishEnabled, buildPublicImageUrl } from '../src/services/publication.service.js';
import { getSaoPauloDateTime } from '../src/utils/calendar.js';

try {
    const token = await getInstagramToken();
    const account = await getAccount(token);

    console.log(`Conta: @${account.username} (id ${account.userId})`);

    const info = await getTokenInfo();

    const type = info?.flavor === 'instagram'
        ? 'IG (Instagram Login, renovação automática)'
        : 'EAA (login unificado; gerar nova no painel quando expirar)';

    let validity;

    if (info?.neverExpires) {
        validity = 'sem prazo de validade';
    } else if (info?.expiresAt) {
        validity = `válida até ${getSaoPauloDateTime(info.expiresAt)}`;
    } else if (info?.flavor === 'facebook') {
        validity = 'validade não conferida (para conferir, configure META_APP_ID e META_APP_SECRET)';
    } else {
        validity = 'validade ainda desconhecida (será renovada automaticamente após 24h de uso)';
    }

    console.log(`Chave de acesso: tipo ${type}; ${validity}`);

    const limit = await getPublishingLimit(token, account.userId).catch(error => {
        console.log(`Cota de publicações: não consultada (${error.message})`);
        return null;
    });

    if (limit) {
        console.log(
            `Cota de publicações (24h): ${limit.quota_usage} usada(s)` +
            (limit.config?.quota_total ? ` de ${limit.config.quota_total}` : '')
        );
    }

    try {
        console.log(`Endereço das artes: ${buildPublicImageUrl('exemplo.jpg')}`);
    } catch (error) {
        console.log(`Endereço das artes: ${error.message}`);
    }

    console.log(
        `Publicação real: ${isPublishEnabled() ? 'LIGADA' : 'desligada (somente simulação)'}`
    );

} catch (error) {
    console.error(`Falha: ${error.message}`);
    process.exitCode = 1;

} finally {
    await pool.end();
}
