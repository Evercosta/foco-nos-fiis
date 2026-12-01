// Identidade visual da arte 1080x1080 (briefing, seção 7), com cores e
// medidas tiradas de um post publicado do @foconosfiis.

import { fileURLToPath } from 'node:url';

const asset = path => fileURLToPath(new URL(`../../assets/${path}`, import.meta.url));

export const ART_SIZE = 1080;

export const COLORS = {
    background: '#0E3F2C', // verde-escuro
    yellow: '#F1C94D',     // etiqueta do ticker e números em destaque
    white: '#FFFFFF',      // manchete
    handle: '#71D5A1'      // @foconosfiis
};

export const FONT = {
    file: asset('fonts/Inter-ExtraBold.ttf'),
    family: 'Inter ExtraBold'
};

export const LOGOS = {
    // Provisórios: recortados de um post existente. Substituir pelos
    // arquivos originais (PNG com fundo transparente) mantendo os nomes.
    icon: asset('logo-icon.png'),
    footer: asset('logo-footer.png')
};

export const LAYOUT = {
    margin: 64,

    // Topo: ícone + @foconosfiis
    icon: { left: 62, top: 64, size: 68 },
    handle: { text: '@foconosfiis', left: 146, centerY: 98, fontSize: 33 },

    // Etiqueta amarela com o ticker
    tag: { top: 250, height: 98, paddingX: 41, fontSize: 57 },

    // Manchete: tenta do maior para o menor tamanho até caber na área
    headline: { top: 402, maxHeight: 440, fontSizes: [64, 58, 52, 46], lineSpacingRatio: 0 },

    // Rodapé: logotipo centralizado
    footerLogo: { top: 870, size: 150 }
};

export const JPEG_QUALITY = 90;
