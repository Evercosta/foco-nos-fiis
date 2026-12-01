-- Migração 002 — universo de fundos: os 50 maiores do IFIX.
-- A rotina diária preenche e atualiza esta tabela (cerca de uma vez por mês)
-- a partir da carteira do dia publicada pela B3. Aplicar uma única vez.

CREATE TABLE `ifix_composition` (
  `ticker` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  -- Participação no índice, em %.
  `part` decimal(7,3) NOT NULL,
  -- 1 = maior participação.
  `ranking` smallint unsigned NOT NULL,
  -- Data da carteira informada pela B3.
  `reference_date` date NOT NULL,
  -- Quando o projeto baixou a lista.
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`ticker`),
  KEY `idx_ifix_ranking` (`ranking`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
