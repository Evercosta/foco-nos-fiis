// Geração da arte 1080x1080 (briefing, seção 7): fundo verde-escuro,
// @foconosfiis no topo, ticker em etiqueta amarela, manchete em branco com
// números em amarelo e logotipo centralizado no rodapé. Saída em JPEG,
// formato exigido pela API do Instagram.

import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import {
    ART_SIZE,
    COLORS,
    FONT,
    LOGOS,
    LAYOUT,
    JPEG_QUALITY
} from '../config/art-style.js';

// Valores em reais, percentuais e números com unidade ("R$ 1,17", "22,3%",
// "205,4 milhões"). Anos e inteiros soltos ficam em branco.
const HIGHLIGHT_PATTERN =
    /(?:R\$\s?\d+(?:[.,]\d+)*(?:\s(?:mil|milhão|milhões|bilhão|bilhões|bi|mi)(?![\p{L}]))?|\d+(?:[.,]\d+)*\s?%|\d+(?:[.,]\d+)*\s(?:mil|milhão|milhões|bilhão|bilhões)(?![\p{L}]))/gu;

// Pasta das artes geradas (fora do Git), servida pelo site em /arts para o
// Instagram baixar a imagem: storage/arts/AAAA-MM-DD-TICKER.jpg
export const ARTS_DIR = fileURLToPath(new URL('../../storage/arts/', import.meta.url));

export function getArtPath(runDate, ticker, prefix = '') {
    return join(ARTS_DIR, `${prefix}${runDate}-${ticker}.jpg`);
}

function escapeMarkup(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function span(text, color) {
    return `<span foreground="${color}">${escapeMarkup(text)}</span>`;
}

// Manchete em marcação Pango: números em amarelo, resto em branco.
export function buildHeadlineMarkup(headline) {
    const parts = [];
    let last = 0;

    for (const match of headline.matchAll(HIGHLIGHT_PATTERN)) {
        if (match.index > last) {
            parts.push(span(headline.slice(last, match.index), COLORS.white));
        }

        parts.push(span(match[0], COLORS.yellow));
        last = match.index + match[0].length;
    }

    if (last < headline.length) {
        parts.push(span(headline.slice(last), COLORS.white));
    }

    return parts.join('');
}

async function renderText({ markup, fontSize, width, spacing = 0 }) {
    const { data, info } = await sharp({
        text: {
            text: markup,
            font: `${FONT.family} ${fontSize}`,
            fontfile: FONT.file,
            rgba: true,
            dpi: 72,
            ...(width ? { width, wrap: 'word' } : {}),
            ...(spacing ? { spacing } : {})
        }
    }).png().toBuffer({ resolveWithObject: true });

    return { input: data, width: info.width, height: info.height };
}

// Manchete no maior tamanho que caiba na área disponível.
async function renderHeadline(headline) {
    const { fontSizes, maxHeight, lineSpacingRatio } = LAYOUT.headline;
    const width = ART_SIZE - LAYOUT.margin * 2;
    const markup = buildHeadlineMarkup(headline);

    let rendered;

    for (const fontSize of fontSizes) {
        rendered = await renderText({
            markup,
            fontSize,
            width,
            spacing: Math.round(fontSize * lineSpacingRatio)
        });

        if (rendered.height <= maxHeight) {
            return rendered;
        }
    }

    throw new Error('A manchete é longa demais para caber na arte.');
}

// Gera a arte e grava em outputPath (.jpg). Retorna o caminho.
export async function renderArt({ ticker, headline, outputPath }) {
    const { margin, icon, handle, tag, footerLogo } = LAYOUT;

    // Topo: @foconosfiis centralizado verticalmente com o ícone.
    const handleText = await renderText({
        markup: span(handle.text, COLORS.handle),
        fontSize: handle.fontSize
    });

    // Etiqueta: largura acompanha o ticker.
    const tagText = await renderText({
        markup: span(ticker, COLORS.background),
        fontSize: tag.fontSize
    });

    const tagWidth = tagText.width + tag.paddingX * 2;

    const tagShape = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${tagWidth}" height="${tag.height}">` +
        `<rect width="${tagWidth}" height="${tag.height}" rx="${tag.height / 2}" fill="${COLORS.yellow}"/>` +
        '</svg>'
    );

    const headlineText = await renderHeadline(headline);

    const [iconImage, footerImage] = await Promise.all([
        sharp(LOGOS.icon).resize(icon.size, icon.size).toBuffer(),
        sharp(LOGOS.footer).resize(footerLogo.size, footerLogo.size).toBuffer()
    ]);

    await mkdir(dirname(outputPath), { recursive: true });

    await sharp({
        create: {
            width: ART_SIZE,
            height: ART_SIZE,
            channels: 3,
            background: COLORS.background
        }
    })
        .composite([
            { input: iconImage, left: icon.left, top: icon.top },
            {
                input: handleText.input,
                left: handle.left,
                top: Math.round(handle.centerY - handleText.height / 2)
            },
            { input: tagShape, left: margin, top: tag.top },
            {
                input: tagText.input,
                left: margin + tag.paddingX,
                top: Math.round(tag.top + (tag.height - tagText.height) / 2)
            },
            { input: headlineText.input, left: margin, top: LAYOUT.headline.top },
            {
                input: footerImage,
                left: Math.round((ART_SIZE - footerLogo.size) / 2),
                top: footerLogo.top
            }
        ])
        .jpeg({ quality: JPEG_QUALITY, chromaSubsampling: '4:4:4' })
        .toFile(outputPath);

    return outputPath;
}
