/**
 * Conjunto unificado de ícones SVG editoriais (traço fino 1.75px)
 * e metadados de todos os workspaces exibidos no #topbar e menus.
 */

export const UI_ICONS = Object.freeze({
  bible:
    '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"></path>' +
    '<path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"></path>',

  commentary:
    '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"></path>' +
    '<path d="M8 7h8"></path>' +
    '<path d="M8 11h8"></path>' +
    '<path d="M8 15h5"></path>',

  dictionary:
    '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"></path>' +
    '<path d="M9.5 13.5 12 7.5l2.5 6"></path>' +
    '<path d="M10.3 11.7h3.4"></path>',

  library:
    '<path d="M4 19.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 9 5v14.5"></path>' +
    '<path d="M9 19.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14 5v14.5"></path>' +
    '<path d="M14.5 6.2 18.2 5l2.3 13.8-3.7 1.2z"></path>' +
    '<line x1="3" y1="20" x2="21" y2="20"></line>',

  exegesis:
    '<rect x="3" y="4" width="18" height="16" rx="2"></rect>' +
    '<path d="M12 4v16"></path>' +
    '<path d="M6 8.5h3.5"></path>' +
    '<path d="M6 12h3.5"></path>' +
    '<path d="M6 15.5h2.5"></path>' +
    '<circle cx="16.2" cy="11.2" r="2.2"></circle>' +
    '<path d="m17.9 13 1.4 1.4"></path>',

  maps:
    '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"></polygon>' +
    '<line x1="9" y1="3" x2="9" y2="18"></line>' +
    '<line x1="15" y1="6" x2="15" y2="21"></line>',

  photos:
    '<rect x="3" y="4" width="18" height="16" rx="2"></rect>' +
    '<circle cx="8.5" cy="9.5" r="1.5"></circle>' +
    '<path d="m21 16-5-5L6 20"></path>',

  timeline:
    '<circle cx="12" cy="12" r="9"></circle>' +
    '<polyline points="12 7 12 12 15.5 14"></polyline>',

  people:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>' +
    '<circle cx="9" cy="7" r="4"></circle>' +
    '<path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>' +
    '<path d="M16 3.13a4 4 0 0 1 0 7.75"></path>',

  visualStudio:
    '<line x1="4" y1="20" x2="20" y2="20"></line>' +
    '<rect x="5.5" y="11" width="3" height="9" rx="0.8"></rect>' +
    '<rect x="10.5" y="6" width="3" height="14" rx="0.8"></rect>' +
    '<rect x="15.5" y="9" width="3" height="11" rx="0.8"></rect>',

  sacrifices:
    '<path d="M12 3c1.5 1.9 2.3 3.2 2.3 4.5a2.3 2.3 0 1 1-4.6 0C9.7 6.2 10.5 4.9 12 3z"></path>' +
    '<path d="M5 10.5V13h14v-2.5"></path>' +
    '<path d="M6.5 13v7"></path>' +
    '<path d="M17.5 13v7"></path>' +
    '<path d="M4 20h16"></path>',

  harpa:
    '<path d="M6 3v18"></path>' +
    '<path d="M6 3c6 1 10 4 11.5 9C19 17 15 21 6 21"></path>' +
    '<path d="M10 4.2v15.6"></path>' +
    '<path d="M13.5 6.2v12.4"></path>' +
    '<path d="M16.5 9.2v7.6"></path>',

  geminiAi:
    '<path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"></path>',

  tools:
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>',

  notebook:
    '<path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19a1 1 0 0 1 1 1v17a1 1 0 0 1-1 1H7.5A2.5 2.5 0 0 1 5 18.5z"></path>' +
    '<path d="M9 2v19"></path>' +
    '<path d="M12.5 7h4.5"></path>' +
    '<path d="M12.5 11h4.5"></path>' +
    '<path d="M12.5 15h3"></path>',

  search:
    '<circle cx="11" cy="11" r="7"></circle>' +
    '<line x1="20" y1="20" x2="16.2" y2="16.2"></line>',

  settings:
    '<circle cx="12" cy="12" r="3"></circle>' +
    '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>',

  chevronLeft:
    '<path d="m15 6-6 6 6 6"></path>',

  chevronRight:
    '<path d="m9 6 6 6-6 6"></path>',

  menu:
    '<path d="M4 7h16"></path>' +
    '<path d="M4 12h16"></path>' +
    '<path d="M4 17h16"></path>',

  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>',

  refresh:
    '<path d="M21 12a9 9 0 1 1-2.64-6.36"></path>' +
    '<polyline points="21 3 21 9 15 9"></polyline>',

  plus:
    '<line x1="12" y1="5" x2="12" y2="19"></line>' +
    '<line x1="5" y1="12" x2="19" y2="12"></line>',

  history:
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path>' +
    '<polyline points="3 3 3 8 8 8"></polyline>' +
    '<polyline points="12 7 12 12 15 14"></polyline>',

  exportDoc:
    '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path>' +
    '<polyline points="14 3 14 9 20 9"></polyline>' +
    '<path d="M12 12v6"></path>' +
    '<path d="m9.5 15.5 2.5 2.5 2.5-2.5"></path>',

  camera:
    '<path d="M4 8a2 2 0 0 1 2-2h2.2l1.5-2h4.6l1.5 2H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"></path>' +
    '<circle cx="12" cy="13" r="3.5"></circle>',

  mic:
    '<rect x="9" y="3" width="6" height="11" rx="3"></rect>' +
    '<path d="M5 11a7 7 0 0 0 14 0"></path>' +
    '<line x1="12" y1="18" x2="12" y2="21"></line>' +
    '<line x1="9" y1="21" x2="15" y2="21"></line>',

  more:
    '<circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"></circle>' +
    '<circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"></circle>' +
    '<circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"></circle>',

  close:
    '<line x1="18" y1="6" x2="6" y2="18"></line>' +
    '<line x1="6" y1="6" x2="18" y2="18"></line>'
});

export const WORKSPACE_META = Object.freeze({
  bible: { id: 'bible', label: 'Bíblias', icon: 'bible' },
  commentary: { id: 'commentary', label: 'Comentários', icon: 'commentary' },
  dictionary: { id: 'dictionary', label: 'Dicionários', icon: 'dictionary' },
  library: { id: 'library', label: 'Biblioteca', icon: 'library' },
  exegesis: { id: 'exegesis', label: 'Exegese', icon: 'exegesis' },
  maps: { id: 'maps', label: 'Mapas e Fotos', icon: 'maps' },
  photos: { id: 'photos', label: 'Mapas e Fotos', icon: 'photos' },
  timeline: { id: 'timeline', label: 'Linha do Tempo', icon: 'timeline' },
  people: { id: 'people', label: 'Personagens', icon: 'people' },
  visual_studio: { id: 'visual_studio', label: 'Estúdio Visual', icon: 'visualStudio' },
  sacrifices: { id: 'sacrifices', label: 'Sistema Sacrificial', icon: 'sacrifices' },
  gemini_ai: { id: 'gemini_ai', label: 'Assistente IA', icon: 'geminiAi' },
  tools: { id: 'tools', label: 'Ferramentas', icon: 'tools' },
  search: { id: 'search', label: 'Busca Global', icon: 'search' },
  harpa: { id: 'harpa', label: 'Harpa Cristã', icon: 'harpa' }
});

export function renderUiIcon(name, { size = 18, className = '' } = {}) {
  const s = Number(size) || 18;
  const body = UI_ICONS[name] || UI_ICONS.bible;
  const cls = className ? `ui-ic ${className}` : 'ui-ic';
  return (
    `<svg class="${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" ` +
    'fill="none" stroke="currentColor" stroke-width="1.75" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    `${body}</svg>`
  );
}

// FIM ui-icons.js
