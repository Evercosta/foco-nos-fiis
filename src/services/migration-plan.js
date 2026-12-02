// Decide o que o `npm run migrate` deve fazer (sem tocar no banco).
//
// files      arquivos de database/migrations (ordenados)
// applied    nomes já registrados em schema_migrations
// hasTables  o banco já tem tabelas do projeto?
// baseline   opção --baseline (marcar como aplicadas sem executar)
export function planMigrations({ files, applied, hasTables, baseline = false }) {
    const appliedSet = new Set(applied);
    const pending = files.filter(file => !appliedSet.has(file));

    if (baseline) {
        return { action: 'baseline', files: pending };
    }

    // Banco vazio: cria tudo pelo schema.sql (já no estado final) e
    // registra todas as migrações como aplicadas.
    if (!hasTables && appliedSet.size === 0) {
        return { action: 'schema', files };
    }

    // Tabelas criadas à mão, sem registro: não dá para saber o que já rodou.
    if (hasTables && appliedSet.size === 0) {
        return {
            action: 'refuse',
            files: [],
            reason:
                'O banco já tem tabelas, mas nenhuma migração registrada. Se as migrações ' +
                'já foram aplicadas manualmente, rode: npm run migrate -- --baseline'
        };
    }

    return { action: pending.length > 0 ? 'apply' : 'none', files: pending };
}
