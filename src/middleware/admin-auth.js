import { createHash, timingSafeEqual } from 'node:crypto';

// Mínimo de caracteres do ADMIN_TOKEN para as rotas administrativas ligarem.
const MIN_TOKEN_LENGTH = 24;

function digest(value) {
    return createHash('sha256').update(value).digest();
}

// Protege rotas administrativas/de teste com o cabeçalho
//   Authorization: Bearer <ADMIN_TOKEN>
// Sem ADMIN_TOKEN (ou curto demais) no .env, as rotas ficam desligadas (404).
export function requireAdmin(req, res, next) {
    const expected = String(process.env.ADMIN_TOKEN ?? '').trim();

    if (expected.length < MIN_TOKEN_LENGTH) {
        return res.status(404).json({ error: 'Não encontrado.' });
    }

    const header = req.get('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

    // Comparação em tempo constante (hashes têm o mesmo tamanho).
    if (!provided || !timingSafeEqual(digest(provided), digest(expected))) {
        return res.status(401).json({ error: 'Não autorizado.' });
    }

    return next();
}
