/**
 * Ícones das etiquetas de fim de versículo no desenho D3 aprovado
 * pelo Fabio em 18/12/2026: monocromáticos do tema, traço fino e
 * compacto, contagem pequena ao lado quando houver. As palavras das
 * etiquetas vivem na seção Etiquetas do menu ⋮ do versículo, sem
 * bolinha colorida. Grade 24×24, traço consistente, pontas redondas
 * — mesmos desenhos do mockup aprovado (pata, folha, jarro, régua,
 * elo diagonal, alfinete, duas pessoas, calendário, documento,
 * livro aberto, árvore sintática, duas páginas divergentes, altar
 * com chama e balão de fala).
 */

const ICON_PATHS = Object.freeze({
  animals:
    '<ellipse cx="12" cy="15.8" rx="5.2" ry="4.3" fill="currentColor" stroke="none"/>' +
    '<ellipse cx="4.6" cy="10.6" rx="2" ry="2.5" fill="currentColor" stroke="none"/>' +
    '<ellipse cx="8.4" cy="7.4" rx="2.2" ry="2.75" fill="currentColor" stroke="none"/>' +
    '<ellipse cx="15.6" cy="7.4" rx="2.2" ry="2.75" fill="currentColor" stroke="none"/>' +
    '<ellipse cx="19.4" cy="10.6" rx="2" ry="2.5" fill="currentColor" stroke="none"/>',
  plants:
    '<path d="M19.5 4.5C11 4.2 5.2 9.5 4.8 19.5 13.5 19.8 19.2 13.5 19.5 4.5Z"/>' +
    '<path d="M5.2 19.2 17.8 6.2"/>',
  objects:
    '<path d="M8.6 3h6.8"/>' +
    '<path d="M9.4 3c0 3.2-3.5 5.2-3.3 9.6.2 5 2.3 8.3 3.5 8.3"/>' +
    '<path d="M14.6 3c0 3.2 3.5 5.2 3.3 9.6-.2 5-2.3 8.3-3.5 8.3"/>' +
    '<path d="M9.6 20.9h4.8"/><path d="M7.4 10.6h9.2"/>',
  measures:
    '<rect x="2.4" y="7.4" width="19.2" height="9.2" rx="1.6"/>' +
    '<path d="M6 7.4v3.4M9.5 7.4v2.2M13 7.4v3.4M16.5 7.4v2.2M19.5 7.4v3"/>',
  references:
    '<rect x="2.6" y="9.9" width="12.8" height="6.2" rx="3.1" transform="rotate(-45 9 13)"/>' +
    '<rect x="8.6" y="7.9" width="12.8" height="6.2" rx="3.1" transform="rotate(-45 15 11)"/>',
  places:
    '<path d="M12 21.5C5.5 15.5 4.2 12.2 4.2 9.6 4.2 5.3 7.7 2.6 12 2.6s7.8 2.7 7.8 7c0 2.6-1.3 5.9-7.8 11.9Z"/>' +
    '<circle cx="12" cy="9.4" r="2.9"/>',
  people:
    '<circle cx="9" cy="7.4" r="3.7"/>' +
    '<path d="M2.6 21.2v-.8a6.4 6.8 0 0 1 12.8 0v.8"/>' +
    '<path d="M15.9 4.9a3.1 3.1 0 0 1 0 6"/>' +
    '<path d="M17.6 15.2a4.4 5.6 0 0 1 3.8 3.4v2.6"/>',
  events:
    '<rect x="3.4" y="5.2" width="17.2" height="15.2" rx="2.2"/>' +
    '<path d="M3.4 10h17.2M8 3v4.2M16 3v4.2"/>' +
    '<circle cx="7.6" cy="13.6" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="12" cy="13.6" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="16.4" cy="13.6" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="7.6" cy="17.2" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="12" cy="17.2" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="16.4" cy="17.2" r="0.95" fill="currentColor" stroke="none"/>',
  notes:
    '<path d="M6 2.8h8.5L18.4 6.8v14.4H6Z"/>' +
    '<path d="M14.5 2.8v4h3.9M9 11.4h6.4M9 15.2h6.4"/>',
  palavra:
    '<path d="M12 6.4C9.2 4.6 5.6 4.2 3.2 4.8v14.4c2.6-.6 6.2-.2 8.8 1.4"/>' +
    '<path d="M12 6.4c2.8-1.8 6.4-2.2 8.8-1.6v14.4c-2.6-.6-6.2-.2-8.8 1.4"/>' +
    '<path d="M12 6.4v14.2M6.2 8.6l3.4-.6M6.2 12l3.4-.6M14.4 8l3.4.6M14.4 11.4l3.4.6"/>',
  frase:
    '<circle cx="12" cy="4.2" r="2.4"/>' +
    '<path d="M12 6.6 4.8 11.8M12 6.6v5.2M12 6.6l7.2 5.2"/>' +
    '<circle cx="4.8" cy="13.9" r="2.1"/><circle cx="12" cy="13.9" r="2.1"/>' +
    '<circle cx="19.2" cy="13.9" r="2.1"/>' +
    '<path d="M4.8 16v2.6M19.2 16v2.6"/>' +
    '<circle cx="4.8" cy="20.2" r="1.6"/><circle cx="19.2" cy="20.2" r="1.6"/>',
  variantes:
    '<rect x="2.8" y="4.6" width="8.4" height="15.2" rx="1.4"/>' +
    '<rect x="12.8" y="4.6" width="8.4" height="15.2" rx="1.4"/>' +
    '<path d="M5.4 8.6h3.2M5.4 12.2h3.2M15.4 8.6h3.2M15.4 15.6h3.2"/>',
  biblical_sacrifices:
    '<path d="M12 2.4c2.6 3.2 3.4 5.2 2.2 7.4-.8 1.4-3.6 1.4-4.4 0C8.6 7.8 9.8 5.4 12 2.4Z"/>' +
    '<path d="M3.4 13.6h17.2M3.4 13.6v-1.8M20.6 13.6v-1.8' +
    'M6.2 13.6v7.2M17.8 13.6v7.2M4.6 20.8h14.8"/>',
  speaker:
    '<rect x="3" y="4.2" width="18" height="12.2" rx="3.4"/>' +
    '<path d="M8.2 16.4v4.4l5.2-4.4"/>' +
    '<circle cx="8.2" cy="10.3" r="1.05" fill="currentColor" stroke="none"/>' +
    '<circle cx="12" cy="10.3" r="1.05" fill="currentColor" stroke="none"/>' +
    '<circle cx="15.8" cy="10.3" r="1.05" fill="currentColor" stroke="none"/>'
});

export function verseTagIconSvg(key) {
  const paths = ICON_PATHS[key] || ICON_PATHS.notes;
  return (
    '<svg class="verse-tag-icon" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.45" stroke-linecap="round" ' +
    `stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
  );
}

export function verseTagCountHtml(count) {
  const n = Number(count);
  return Number.isFinite(n) && n > 0
    ? `<span class="verse-tag-count">${n}</span>`
    : '';
}
