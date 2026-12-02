# Foco nos FIIs

Agente editorial do perfil [@foconosfiis](https://www.instagram.com/foconosfiis/):
em cada dia útil, por volta das 19h (Brasília), escolhe **no máximo uma** notícia
relevante sobre os 50 maiores fundos do IFIX, gera a arte e publica no Instagram
pela API oficial. Sem notícia elegível, não publica nada.

## Como funciona

O Cron da hospedagem roda `scripts/daily-run.js` uma vez por dia útil:

1. **Trava e verificações** — impede execução simultânea; pula fim de semana,
   feriado da B3, dia que já teve publicação ou execução anterior pendente.
2. **Universo** — 50 maiores fundos do IFIX, baixados da B3 (~1 vez por mês).
3. **Coleta** — Google News por ticker, últimos 5 dias úteis; só títulos
   centrados no fundo; deduplicação por título e URL.
4. **Seleção por IA** (Gemini) — janela progressiva (24h → até 5 dias úteis);
   triagem pelos títulos e decisão com o texto completo dos artigos.
5. **Validação no backend** — ticker, janela, diversidade (sem repetir fundo
   em 5 dias úteis sem justificativa), evidências literais e **todo número
   conferido no artigo**, sem linguagem de recomendação.
6. **Arte** 1080×1080 e **legenda** (fonte, aviso educativo e até 5 hashtags).
7. **Publicação** no Instagram e registro em `publications`.

Cada execução fica registrada em `job_runs`.

## Instalação

Requisitos: Node.js 22+, MySQL 8 (ou MariaDB 10.6+).

```bash
npm install
cp .env.example .env      # preencher (ver comentários no arquivo)
npm run migrate           # cria as tabelas num banco vazio
npm test
```

## Comandos

| Comando | O que faz |
|---|---|
| `npm run daily-run` | Rotina completa (é o que o Cron chama) |
| `npm run select` | Testa a seleção por IA e gera a arte **sem gravar nada no banco** |
| `npm run art-preview -- TICKER "manchete"` | Gera uma arte de exemplo |
| `npm run update-ifix` | Atualiza na hora a lista dos 50 maiores do IFIX |
| `npm run instagram-check` | Diagnóstico da conta/chave do Instagram (não publica) |
| `npm run migrate` | Aplica migrações pendentes (`-- --baseline` marca as atuais como aplicadas) |
| `npm start` / `npm run dev` | Site: serve as artes em `/arts` e as rotas administrativas |
| `npm test` | Testes automatizados |

## Operação

### Ligar a publicação real
Por segurança, `INSTAGRAM_PUBLISH_ENABLED=false` faz a rotina apenas **simular**
a publicação. Rode alguns dias assim, confira `job_runs` e as artes, e só então
mude para `true`.

### Execução travada em `publishing`
Acontece quando não foi possível confirmar se o post saiu (ex.: queda de conexão)
ou quando saiu mas não foi registrado no banco. A rotina **não publica de novo**
até alguém conferir:

1. Veja a mensagem: `SELECT * FROM job_runs WHERE status = 'publishing';`
2. Confira no Instagram se o post saiu.
3. Libere a rotina:
   - **Não saiu:** `UPDATE job_runs SET status = 'failed' WHERE id = <id>;`
   - **Saiu:** registre em `publications` (news_id, ticker, headline, caption,
     image_path, instagram_media_id, published_at) e depois
     `UPDATE job_runs SET status = 'published' WHERE id = <id>;`

### Chave do Instagram
- Gerada no painel da Meta (Casos de uso → Instagram → Personalizar →
  Configuração da API com login unificado → Gerar token) e colada em
  `INSTAGRAM_ACCESS_TOKEN`. Chaves `EAA...` exigem também `INSTAGRAM_USER_ID`.
- Para trocar, basta colar a nova no `.env`: ela substitui a guardada no banco.
- `npm run instagram-check` mostra conta, tipo e validade.

### Histórico
```sql
SELECT published_at, ticker, headline, instagram_media_id FROM publications ORDER BY published_at DESC;
SELECT run_date, status, message FROM job_runs ORDER BY id DESC LIMIT 20;
```

### Manutenção anual
- Conferir os feriados em `src/config/b3-holidays.js` com o calendário oficial
  da B3 (exceções vão em `EXTRA_CLOSED_DAYS` / `EXTRA_OPEN_DAYS`).

### Retenção
Notícias nunca publicadas e artes não publicadas são apagadas após 30 dias.
Publicações ficam para sempre.

## Rotas do site

| Rota | Acesso |
|---|---|
| `/health` | pública |
| `/arts/<arquivo>.jpg` | pública (o Instagram baixa a arte daqui) |
| `/health/database`, `/news`, `/publications`, `/agents/*` | `Authorization: Bearer <ADMIN_TOKEN>`; desligadas sem `ADMIN_TOKEN` |

## Estrutura

```
scripts/            pontos de entrada (daily-run, select, migrate, ...)
src/ai/             camada de IA independente do provedor + prompts editoriais
src/config/         regras editoriais, feriados da B3, estilo da arte, banco
src/services/       coleta, seleção, validação, arte, Instagram, retenção
src/routes/         rotas administrativas/de teste
database/           schema.sql (banco novo) e migrations/ (bancos existentes)
assets/             fonte Inter (licença OFL) e logotipos
storage/arts/       artes geradas (fora do Git)
tests/              testes (node --test)
```
