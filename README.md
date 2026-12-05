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

Cada execução fica registrada em `job_runs` e, com `HEALTHCHECK_URL`
configurado, avisa o monitoramento (ver **Monitoramento**).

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
| `npm run status` | Situação do sistema: pontos de atenção, últimas execuções e publicações |
| `npm run migrate` | Aplica migrações pendentes (`-- --baseline` marca as atuais como aplicadas) |
| `npm start` / `npm run dev` | Site: serve as artes em `/arts` e o painel `/admin/status` |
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
A rotina limpa sozinha, a cada execução:

| Dado | Prazo |
|---|---|
| Notícias nunca publicadas e artes não publicadas | 30 dias |
| Histórico de execuções (`job_runs`) | 1 ano |
| Publicações (e suas notícias e artes) | para sempre |

Execuções travadas em `publishing` (e a notícia ligada a elas) nunca são
apagadas: esperam a conferência manual.

### Migrações em banco montado à mão
`npm run migrate` registra o que já foi aplicado na tabela `schema_migrations`.
Num banco criado à mão com `database/schema.sql` (ex.: pelo phpMyAdmin), rode
**uma única vez** o SQL abaixo para marcar as migrações atuais como aplicadas:

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  name varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  applied_at datetime NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (name, applied_at) VALUES
  ('001_controle_diario.sql', NOW()),
  ('002_ifix_composition.sql', NOW()),
  ('003_instagram_auth.sql', NOW());
```

Migrações futuras (`database/migrations/004_...`) que não puderem rodar pelo
`npm run migrate` são aplicadas no phpMyAdmin e registradas com o mesmo
`INSERT`.

## Monitoramento

### Alerta da rotina (healthchecks.io)
Com `HEALTHCHECK_URL` configurado, a rotina avisa o serviço no início e no
fim. O serviço manda **e-mail** quando:

- o aviso **não chega** no horário (Cron parado, servidor fora, erro antes de
  começar);
- a rotina **falha** ou fica travada em `publishing`;
- algo **precisa de atenção**: 3 dias úteis seguidos sem publicar, chave do
  Instagram perto de expirar, lista do IFIX sem atualizar há mais de 44 dias.

O aviso leva só o status e o motivo (sem chaves ou senhas). Configuração do
check: agenda Cron `0 22 * * 1-5`, fuso **UTC**, tolerância de 30 minutos.

### Disponibilidade do site
Um monitor externo gratuito (ex.: UptimeRobot) consultando `/health` a cada
2 horas avisa se o site cair. É um aviso antecipado: no horário da publicação a
própria rotina confere se a arte está acessível e, se não estiver, falha e o
healthchecks.io manda o alerta.

### Painel
`GET /admin/status` (com `Authorization: Bearer <ADMIN_TOKEN>`) ou
`npm run status` mostram os pontos de atenção, as últimas execuções e
publicações, a lista do IFIX, a chave do Instagram e os totais do banco.

```powershell
Invoke-RestMethod https://<site>/admin/status -Headers @{ Authorization = "Bearer <ADMIN_TOKEN>" }
```

## Rotas do site

| Rota | Acesso |
|---|---|
| `/health` | pública |
| `/arts/<arquivo>.jpg` | pública (o Instagram baixa a arte daqui) |
| `/admin/status` | `Authorization: Bearer <ADMIN_TOKEN>`; desligada sem `ADMIN_TOKEN` |

## Estrutura

```
scripts/            pontos de entrada (daily-run, select, migrate, ...)
src/ai/             camada de IA independente do provedor + prompts editoriais
src/config/         regras editoriais, feriados da B3, estilo da arte, banco
src/services/       coleta, seleção, validação, arte, Instagram, retenção, status
src/routes/         /health e /admin/status
database/           schema.sql (banco novo) e migrations/ (bancos existentes)
assets/             fonte Inter (licença OFL) e logotipos
storage/arts/       artes geradas (fora do Git)
tests/              testes (node --test)
```
