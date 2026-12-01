// Gera uma arte de exemplo para conferir o visual (não usa banco nem IA).
//
//   npm run art-preview
//   npm run art-preview -- HGRE11 "Fundo adquire imóveis em SP e RJ por R$ 205,4 milhões"

import { fileURLToPath } from 'node:url';
import { renderArt } from '../src/services/art.service.js';

const ticker = process.argv[2] || 'HGLG11';
const headline = process.argv[3] ||
    'Resultado sobe 22,3% em outubro e dividendo de R$ 1,17 por cota é mantido';

const outputPath = fileURLToPath(
    new URL(`../storage/arts/preview-${ticker}.jpg`, import.meta.url)
);

await renderArt({ ticker, headline, outputPath });

console.log(`Arte gerada: ${outputPath}`);
