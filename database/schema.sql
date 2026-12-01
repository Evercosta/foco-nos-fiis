-- Esquema completo do banco Foco nos FIIs (estado após a migração 003).
-- Use este arquivo para criar um banco novo do zero.
-- Para atualizar um banco existente, aplique os arquivos de database/migrations
-- em ordem.

CREATE TABLE `news` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `ticker` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_url` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_url_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `content_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `published_at` datetime DEFAULT NULL,
  `status` enum('found','selected','published','discarded') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'found',
  `selected_at` datetime DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_news_url_hash` (`source_url_hash`),
  UNIQUE KEY `uk_news_content_hash` (`content_hash`),
  KEY `idx_news_ticker` (`ticker`),
  KEY `idx_news_published` (`published_at`),
  KEY `idx_news_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `publications` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `news_id` bigint unsigned NOT NULL,
  `ticker` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `headline` varchar(300) COLLATE utf8mb4_unicode_ci NOT NULL,
  `caption` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `image_path` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `instagram_media_id` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `published_at` datetime NOT NULL,
  -- Calculada pelo banco; o índice único impede duas publicações no mesmo dia.
  `publication_date` date GENERATED ALWAYS AS (cast(`published_at` as date)) STORED,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_publication_news` (`news_id`),
  UNIQUE KEY `instagram_media_id` (`instagram_media_id`),
  UNIQUE KEY `uk_publication_date` (`publication_date`),
  KEY `idx_publication_ticker` (`ticker`),
  KEY `idx_publication_date` (`published_at`),
  CONSTRAINT `fk_publication_news` FOREIGN KEY (`news_id`) REFERENCES `news` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Controle mínimo de execução da rotina diária (briefing, seções 6 e 8).
-- Uma linha por execução; sem textos de artigos nem respostas da IA.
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

-- Universo de fundos: os 50 maiores do IFIX, atualizado cerca de uma vez
-- por mês pela rotina diária a partir da carteira do dia da B3.
CREATE TABLE `ifix_composition` (
  `ticker` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `part` decimal(7,3) NOT NULL,
  `ranking` smallint unsigned NOT NULL,
  `reference_date` date NOT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`ticker`),
  KEY `idx_ifix_ranking` (`ranking`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Chave de acesso do Instagram, renovada automaticamente pela rotina.
CREATE TABLE `instagram_auth` (
  `id` tinyint unsigned NOT NULL,
  `access_token` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` datetime DEFAULT NULL,
  `seed_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `refreshed_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
