/**
 * Biblioteca centralizada de ícones SVG editoriais (traço fino 1.75px).
 * Substitui emojis e blocos coloridos heterogêneos por um sistema visual coeso.
 */

const ICON_PATHS = Object.freeze({
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  more: '<circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/>',
  bible: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/><path d="M12 7v5"/><path d="M9.8 9.2h4.4"/>',
  commentary: '<path d="M4 5h16v11a2 2 0 0 1-2 2H9l-5 3V5z"/><path d="M8 9.5h8"/><path d="M8 13h5.5"/>',
  dictionary: '<path d="M5 4h11a3 3 0 0 1 3 3v13H6.5A2.5 2.5 0 0 1 4 17.5V5a1 1 0 0 1 1-1z"/><path d="M8.5 13.5 11 7.5l2.5 6"/><path d="M9.3 11.8h3.4"/>',
  maps: '<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5"/><path d="M15 6.5V20"/>',
  photos: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 15-4.5-4.5L9 18"/>',
  timeline: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  visualStudio: '<path d="M4 19h16"/><rect x="6" y="11" width="3" height="8" rx="0.8"/><rect x="10.5" y="7" width="3" height="12" rx="0.8"/><rect x="15" y="4" width="3" height="15" rx="0.8"/>',
  geminiAi: '<path d="M12 3.5c.8 4.4 4.1 7.7 8.5 8.5-4.4.8-7.7 4.1-8.5 8.5-.8-4.4-4.1-7.7-8.5-8.5 4.4-.8 7.7-4.1 8.5-8.5z"/>',
  search: '<circle cx="11" cy="11" r="6.8"/><path d="m20 20-4.2-4.2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .32 1.76l.06.06a1.9 1.9 0 0 1-2.69 2.69l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.97 1.46V21a1.9 1.9 0 0 1-3.8 0v-.09a1.6 1.6 0 0 0-.98-1.46 1.6 1.6 0 0 0-1.76.32l-.06.06a1.9 1.9 0 1 1-2.69-2.69l.06-.06A1.6 1.6 0 0 0 4.6 15a1.6 1.6 0 0 0-1.46-.97H3a1.9 1.9 0 0 1 0-3.8h.09a1.6 1.6 0 0 0 1.46-.98 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.9 1.9 0 1 1 2.69-2.69l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .9-1.45V3a1.9 1.9 0 0 1 3.8 0v.09a1.6 1.6 0 0 0 .97 1.46 1.6 1.6 0 0 0 1.76-.32l.06-.06a1.9 1.9 0 1 1 2.69 2.69l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.45.9H21a1.9 1.9 0 0 1 0 3.8h-.09a1.6 1.6 0 0 0-1.51 1.05z"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/>',
  exportDoc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6"/><path d="m9.5 14.5 2.5 2.5 2.5-2.5"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7.5V12l3 1.8"/>',
  camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.3-2h5l1.3 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.2"/>',
  mic: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M6 11.5a6 6 0 0 0 12 0"/><path d="M12 17.5V21"/><path d="M9 21h6"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.3"/><path d="M15.8 19h4.7a4 4 0 0 0-3.5-4.3"/>',
  xref: '<path d="M10 13a4.5 4.5 0 0 0 6.4 0l2.1-2.1a4.5 4.5 0 0 0-6.4-6.4L10.8 5.8"/><path d="M14 11a4.5 4.5 0 0 0-6.4 0l-2.1 2.1a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2l1.8 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>'
});

export function renderUiIcon(name, { size = 18, strokeWidth = 1.75, className = '' } = {}) {
  const inner = ICON_PATHS[name] || ICON_PATHS.bible;
  const cls = className ? ` class="ui-ic ${className}"` : ' class="ui-ic"';
  return (
    `<svg${cls} width="${Number(size) || 18}" height="${Number(size) || 18}" viewBox="0 0 24 24" ` +
    `fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
      inner +
    '</svg>'
  );
}

export const WORKSPACE_META = Object.freeze({
  bible: { id: 'bible', label: 'Bíblias', shortLabel: 'Bíblia', icon: 'bible' },
  commentary: { id: 'commentary', label: 'Comentários', shortLabel: 'Comentário', icon: 'commentary' },
  dictionary: { id: 'dictionary', label: 'Dicionários', shortLabel: 'Dicionário', icon: 'dictionary' },
  maps: { id: 'maps', label: 'Mapas e Atlas', shortLabel: 'Mapas', icon: 'maps' },
  photos: { id: 'photos', label: 'Fotos e Ilustrações', shortLabel: 'Fotos', icon: 'photos' },
  timeline: { id: 'timeline', label: 'Linha do Tempo', shortLabel: 'Linha do Tempo', icon: 'timeline' },
  visual_studio: { id: 'visual_studio', label: 'Estúdio Visual', shortLabel: 'Estúdio Visual', icon: 'visualStudio' },
  gemini_ai: { id: 'gemini_ai', label: 'IA Gemini', shortLabel: 'IA Gemini', icon: 'geminiAi' },
  search: { id: 'search', label: 'Pesquisa Unificada', shortLabel: 'Pesquisa', icon: 'search' }
});
