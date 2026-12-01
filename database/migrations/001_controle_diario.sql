-- Migração 001 — controle de uma publicação por dia e registro de execuções.
-- Aplicar uma única vez, na ordem abaixo.

-- PASSO 1 — Conferência. Deve retornar ZERO linhas.
-- Se retornar alguma, há dias com mais de uma publicação: resolva antes
-- de seguir, senão o índice único do passo 2 não será criado.
SELECT DATE(published_at) AS dia, COUNT(*) AS total
FROM publications
GROUP BY DATE(published_at)
HAVING COUNT(*) > 1;

-- PASSO 2 — Data da publicação calculada pelo banco + índice único.
-- O banco passa a recusar uma segunda publicação no mesmo dia.
ALTER TABLE `publications`
  ADD COLUMN `publication_date` date
    GENERATED ALWAYS AS (cast(`published_at` as date)) STORED
    AFTER `published_at`,
  ADD UNIQUE KEY `uk_publication_date` (`publication_date`);

-- PASSO 3 — Registro mínimo das execuções da rotina diária.
--
-- Status:
--   running     execução em andamento
--   publishing  envio ao Instagram iniciado (se ficar assim, a rotina
--               trava os próximos dias até alguém conferir manualmente)
--   published   publicou com sucesso
--   no_news     nenhuma notícia elegível; nada publicado
--   skipped     não executou (fim de semana, feriado, já publicado hoje...)
--   failed      erro; ver coluna message
CREATE TABLE `job_runs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `run_date` date NOT NULL,
  `status` enum('running','publishing','published','no_news','skipped','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'running',
  `news_id` bigint unsigned DEFAULT NULL,
  `ai_model` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `message` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `started_at` datetime NOT NULL,
  `finished_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_job_runs_date` (`run_date`),
  KEY `idx_job_runs_status` (`status`),
  CONSTRAINT `fk_job_runs_news` FOREIGN KEY (`news_id`) REFERENCES `news` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
