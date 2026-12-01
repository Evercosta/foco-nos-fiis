-- Migração 003 — chave de acesso do Instagram.
--
-- A chave inicial vem do .env (INSTAGRAM_ACCESS_TOKEN). Ela expira em
-- 60 dias; a rotina a renova sozinha e guarda a versão renovada aqui.
-- Se você colar uma chave nova no .env, ela substitui a guardada.
-- Aplicar uma única vez.

CREATE TABLE `instagram_auth` (
  `id` tinyint unsigned NOT NULL,
  `access_token` text COLLATE utf8mb4_unicode_ci NOT NULL,
  -- NULL = validade ainda desconhecida (chave recém-colada do .env).
  `expires_at` datetime DEFAULT NULL,
  -- Hash da chave do .env que originou este registro.
  `seed_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `refreshed_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
