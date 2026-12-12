import { buildAppContextSnapshot } from './gemini-app-bridge.js';
import { callGeminiGenerateContent } from './gemini-client.js';
import { getGeminiConfig, hasGeminiApiKey } from './gemini-config.js';
import { resolveGeminiRoute } from './gemini-router.js';
import { FEATURE_HELP_CATALOG } from '../ui/feature-help-popover.js';
import { detectActiveScreenContext } from './gemini-screen-translator.js';

const SCREEN_GUIDE_MAP = Object.freeze({
  bible: {
    name: 'Leitor de Bíblias',
    whatItDoes: 'Exibe o texto bíblico das suas traduções instaladas (.bbl.mybible), incluindo Bíblias simples, multi-versão, interlineares, reversas e linguísticas (Strong, Morfologia, Lema, Transliteração, Glosa, TOTHT, SHEBANQ e OpenText).',
    offers: [
      'Troca rápida de livro, capítulo, versículo e tradução na barra superior, com favoritos e busca de módulos.',
      'Ficha introdutória do livro no capítulo 1 e selos interativos no final de cada versículo (Referências Cruzadas, Mapa, Pessoas, Eventos, Animais, Plantas e Objetos).',
      'Toque em palavras para abrir menu contextual (dicionário, busca na Bíblia/comentários, Strong, morfologia, pessoa ou local).',
      'Menu de três pontos para mudar tema (Papel, Claro, Sépia, Noturno), tamanho da fonte, ordenação e camadas de informação nas palavras.'
    ],
    aiCanDeliver: [
      'Traduzir capítulos inteiros de Bíblias estrangeiras para Português do Brasil preservando grego, hebraico, aramaico e Strong.',
      'Explicar passagens difíceis, comparar traduções instaladas, analisar palavras no original e cruzar com comentários e referências.',
      'Montar esboços, dossiês de capítulo, quiasmos, contexto histórico-geográfico e checagem exegética.'
    ]
  },
  commentary: {
    name: 'Comentários Bíblicos',
    whatItDoes: 'Exibe comentários bíblicos (.cmt.mybible) sincronizados com a passagem aberta na Bíblia, cobrindo notas de versículo, perícopes, capítulos inteiros e introduções de livros.',
    offers: [
      'Lista inteligente de comentários que prioriza no topo os módulos que realmente cobrem a passagem atual.',
      'Navegação por seções (Anterior/Próxima seção) e chips de introdução/seções do capítulo.',
      'Referências bíblicas clicáveis dentro do texto do comentário com salto direto e botão de retorno.'
    ],
    aiCanDeliver: [
      'Traduzir comentários em inglês, espanhol, alemão ou outros idiomas para Português do Brasil sem traduzir termos gregos, hebraicos ou citações técnicas.',
      'Salvar a tradução para reler depois e alternar instantaneamente entre o texto traduzido e o original.',
      'Resumir argumentos do comentarista, confrontar com outros comentários instalados (Mesa Redonda) e explicar termos teológicos citados.'
    ]
  },
  dictionary: {
    name: 'Dicionários e Léxicos',
    whatItDoes: 'Consulta dicionários bíblicos, enciclopédias e léxicos Strong/morfologia (.dct.mybible e dicionários internos), filtrando automaticamente os módulos que possuem o verbete pesquisado.',
    offers: [
      'Busca por palavra, código Strong (H/G), morfologia ou lema, com lista de termos e navegação anterior/próximo verbete.',
      'Filtros de correspondência (exata, início, no texto, sinônimos, favoritos) e histórico de verbetes.',
      'Priorização automática dos seus dicionários Principal e Secundário definidos em Configurações → Prioridades.'
    ],
    aiCanDeliver: [
      'Traduzir verbetes técnicos (ex.: Thayer, BDB, Louw-Nida, enciclopédias em inglês/alemão) para Português do Brasil preservando raízes gregas, hebraicas e abreviações lexicais.',
      'Salvar a tradução do verbete localmente sem modificar o módulo original.',
      'Explicar nuances semânticas, resumir definições extensas e mostrar como o termo é usado em diferentes livros bíblicos.'
    ]
  },
  exegesis: {
    name: 'Exegese (Catálogo & Etiquetas)',
    whatItDoes: 'Organiza e classifica todo o seu acervo de Bíblias e Dicionários por idioma principal, idioma original embutido, escopo (AT/NT), perfil da obra e sistemas de catalogação (Strong, Morfologia, Louw-Nida, TWOT, BDB, GK/HGK, Figuras FS e SHEBANQ).',
    offers: [
      'Análise automática em modo somente leitura SQLite com detecção de capacidades e recursos embutidos.',
      'Filtros combinados por idioma, perfil, escopo e catalogações, além de edição manual travada com leitura de 5 amostras reais.',
      'Abertura direta de qualquer Bíblia ou Dicionário filtrado no leitor principal.'
    ],
    aiCanDeliver: [
      'Recomendar quais Bíblias e léxicos do seu acervo combinam melhor para estudar um livro do AT ou do NT.',
      'Explicar o significado de cada etiqueta (Strong, Louw-Nida, TWOT, BDB, GK/HGK, SHEBANQ, Figuras FS).',
      'Traduzir descrições de módulos estrangeiros exibidas na tela.'
    ]
  },
  maps: {
    name: 'Mapas e Atlas',
    whatItDoes: 'Reúne mapa interativo offline/online de localidades bíblicas com GPS real (OpenBible + Theographic), rotas históricas, épocas políticas e sobreposição de mapas locais (.bok.mybible).',
    offers: [
      '18 rotas bíblicas (9 AT + 9 NT), 5 épocas políticas, 6 cidades de refúgio, 8 estradas antigas e corpos d’água.',
      'Filtro de locais por versículo, capítulo ou pesquisa geral, com nível de confiança e sítio arqueológico moderno.',
      'Conexão direta dos locais com Fotos Aéreas de 1925, Eventos da Linha do Tempo, Personagens e passagens bíblicas.'
    ],
    aiCanDeliver: [
      'Explicar a relevância geográfica, militar, comercial ou teológica dos locais visíveis no mapa.',
      'Relacionar rotas bíblicas (como Êxodo ou viagens de Paulo) com o texto que você está lendo e traduzir notas geográficas.',
      'Sugerir comparações de relevo com as Fotos Aéreas de 1925.'
    ]
  },
  photos: {
    name: 'Fotos e Ilustrações',
    whatItDoes: 'Exibe imagens de sítios bíblicos provenientes de coleções locais (.bok.mybible), fotos OpenBible/Wikimedia e as 101 pranchas de Fotos Aéreas Históricas da Palestina (Gustaf Dalman, 1917–1925).',
    offers: [
      'Alternância entre pranchas restauradas e originais de 1925, com regiões clicáveis marcadas sobre o terreno.',
      'Legendas históricas, links para o local no mapa, rotas relacionadas, eventos e versículos bíblicos.'
    ],
    aiCanDeliver: [
      'Traduzir legendas e descrições históricas em inglês ou alemão das fotos e pranchas aéreas para Português do Brasil, salvando a tradução.',
      'Explicar a topografia visível na fotografia e como vales, montes e caminhos iluminam a narrativa bíblica.'
    ]
  },
  timeline: {
    name: 'Linha do Tempo',
    whatItDoes: 'Apresenta cerca de 500 eventos bíblicos em ordem cronológica (4004 a.C. a 100 d.C.) em dois modos: Detalhes do evento (com gráfico proporcional rolável) e Linha do Tempo completa por eras.',
    offers: [
      'Gráfico de barras proporcional comparando o evento selecionado no topo com eventos anteriores, posteriores e contemporâneos.',
      'Pesquisa por evento, personagem, local ou passagem e filtro pelas 8 grandes eras bíblicas.',
      'Acesso direto às passagens bíblicas, às fichas dos personagens envolvidos e aos locais no mapa.'
    ],
    aiCanDeliver: [
      'Explicar o contexto mundial contemporâneo ("Enquanto Isso no Mundo": impérios, reis e arqueologia da mesma época).',
      'Esclarecer diferenças entre cronologia tradicional e outras propostas acadêmicas para o evento aberto.',
      'Traduzir títulos originais ou resumos exibidos na tela.'
    ]
  },
  people: {
    name: 'Personagens',
    whatItDoes: 'Explora mais de 3.000 personagens bíblicos e 23 grupos (tribos, apóstolos, profetas, sacerdotes, povos), com árvore genealógica, faixas de vida e distribuição de menções por livro.',
    offers: [
      'Aba Árvore: ficha completa do personagem (pais, cônjuges, filhos, irmãos, homônimos, nascimento/morte no mapa, grupos e passagens).',
      'Aba Grupos: fichas detalhadas de tribos, ofícios e grupos do AT/NT com membros, passagens e eventos ligados.',
      'Aba Tempo e Aba Buscar: linha do tempo de faixas de vida e pesquisa com filtros de grupo, gênero e nomes próprios/anônimos.'
    ],
    aiCanDeliver: [
      'Traçar perfis biográficos e teológicos completos do personagem ou grupo aberto, cruzando com comentários e dicionários locais.',
      'Diferenciar homônimos bíblicos (ex.: vários Zacarias, Marias, Tiagos ou Herodes) e explicar alianças e linhagens.',
      'Traduzir eventuais descrições em inglês que apareçam na ficha.'
    ]
  },
  visual_studio: {
    name: 'Estúdio Visual',
    whatItDoes: 'Reúne 14 ferramentas analíticas e visuais sobre o texto bíblico: Palavras & Nuvem, Traduções, Atlas Estatístico, Referências Cruzadas, Comparar (TF-IDF), Biblioteca (Raio-X), Conexões, Números & Perguntas, Harmonia, Parábolas, Milagres, Profecias (Payne), Calendário & Festas e Medidas/Moedas/Horários.',
    offers: [
      'Análises quantitativas reais sobre a sua Bíblia instalada (frequências, Strong, TF-IDF, coocorrência, perguntas e numerais).',
      'Catálogos temáticos interativos (Harmonia, Parábolas, Milagres, Profecias, Festas e Medidas) com leitura das passagens dentro da própria página.',
      'Toque repetido em qualquer aba ativa abre um resumo rápido daquela ferramenta.'
    ],
    aiCanDeliver: [
      'Interpretar teológica e literariamente os padrões estatísticos, gráficos ou comparações exibidos na aba atual.',
      'Sugerir recortes inteligentes de estudo (quais livros comparar, quais termos investigar na rede semântica) e explicar detalhes de profecias, festas ou parábolas.',
      'Traduzir qualquer conteúdo estrangeiro exibido nos painéis.'
    ]
  },
  search: {
    name: 'Pesquisa Unificada',
    whatItDoes: 'Pesquisa palavras, frases ou referências em todas as suas Bíblias, Comentários e Dicionários instalados.',
    offers: [
      'Alternância entre busca em Bíblias, Comentários e Dicionários, com opção de buscar no módulo ativo ou em todo o acervo.',
      'Histórico de buscas recentes, filtro por livro/testamento e abertura direta do resultado encontrado.'
    ],
    aiCanDeliver: [
      'Sugerir sinônimos, radicais, termos em inglês/original ou códigos Strong para melhorar sua pesquisa.',
      'Sintetizar os resultados encontrados na tela e traduzir trechos retornados de módulos estrangeiros.'
    ]
  },
  gemini_ai: {
    name: 'IA (Chat e Notebook)',
    whatItDoes: 'Central de inteligência artificial gratuita com duas abas principais: Chat de pesquisa bíblica conectado aos bancos locais offline e Notebook para criar cadernos ancorados em fontes do acervo com citações [Fonte N].',
    offers: [
      'Aba Chat: três modos de estudo (Pesquisa, Socrático e Documentário), motor gratuito (Auto, Forte, Médio, Simples), voz, imagem, histórico salvo, exportação .md e 10 atalhos prontos.',
      'Aba Notebook: cadernos locais (IndexedDB) com importação somente leitura de Texto/.txt/.md, Bíblia, Comentários, Dicionários e Biblioteca (PDF/EPUB), chat ancorado [Fonte N], 5 geradores no Estúdio & Notas e botão "Gemini Notebook ↗".'
    ],
    aiCanDeliver: [
      'Explicar a diferença entre a aba Chat (pesquisa livre com 13 ferramentas) e a aba Notebook (respostas estritamente presas às fontes marcadas do caderno).',
      'Ajudar a montar cadernos eficientes e formular prompts melhores para extrair o máximo do seu acervo local.'
    ]
  },
  xrefs: {
    name: 'Referências Cruzadas',
    whatItDoes: 'Lista as conexões intertextuais do versículo atual (base OpenBible.info) ordenadas por relevância (votos) ou ordem canônica, com prévia do texto bíblico.',
    offers: [
      'Filtros por Testamento (AT/NT) e abertura imediata da passagem relacionada no leitor.',
      'Visualização do versículo de origem fixo no topo para comparação direta.'
    ],
    aiCanDeliver: [
      'Classificar as ligações exibidas (citação direta, alusão, eco temático, tipologia ou cumprimento profético).',
      'Traduzir prévias caso a Bíblia ativa esteja em outro idioma.'
    ]
  },
  settings: {
    name: 'Configurações',
    whatItDoes: 'Central de ajustes gerais do aplicativo, organizada em 7 abas: Leitura, Fontes, Prioridades, IA, Dados & Offline, Sistema e Manual.',
    offers: [
      'Aba Leitura: tema visual (Papel, Claro, Sépia, Noturno), tamanho/família da fonte, espaçamento, justificação, exibição de Strong/Morfologia/Lema/Transliteração/Glosa/Notas, ficha do livro e selos nos versículos.',
      'Aba Fontes: permissão de arquivos do Android, adição/remoção em lista branca somente leitura de Bíblias (.bbl), Comentários (.cmt), Dicionários (.dct), banco de Pessoas (peopledata) e pasta de Mapas/Fotos (.bok), além de reindexação de busca.',
      'Aba Prioridades: escolha do dicionário Principal e Secundário para cada categoria (Strong Hebraico, Grego, Morfologia, Pessoas, Geral etc.) ao tocar na Bíblia.',
      'Aba IA: cadastro local da chave gratuita do Google AI Studio, teste de conexão, monitoramento de consumo diário gratuito e limpeza de estudos salvos.',
      'Aba Dados & Offline: controle e limpeza do cache offline de mapas/fotos aéreas, limpeza de históricos de pesquisa e restauração da memória de telas.',
      'Aba Sistema: versão instalada, histórico do que mudou em cada compilação, resumo dos bancos embutidos e logs de diagnóstico com verificação automática.'
    ],
    aiCanDeliver: [
      'Explicar em linguagem simples o que faz cada opção ou botão da aba de Configurações aberta agora.',
      'Orientar passo a passo como adicionar pastas de módulos MySword, configurar prioridades de dicionários, gerar a chave gratuita da IA ou resolver erros nos logs.'
    ],
    subTabs: {
      reading: 'Aba Leitura: controla aparência (Papel, Claro, Sépia, Noturno), tipografia (tamanho 14–32px, Serifa/Sem serifa, espaçamento, justificação), camadas lexicais empilhadas sob as palavras (Strong, Morfologia, Lema, Transliteração, Glosa, outros códigos e notas de rodapé), ordenação dos módulos e exibição da ficha do livro e selos nos versículos.',
      sources: 'Aba Fontes: gerencia permissões de leitura do Android, lista branca somente leitura de pastas/arquivos (.bbl, .cmt, .dct, peopledata), pasta de mapas/fotos (.bok.mybible), reverificação de fontes e reindexação rápida da busca.',
      priorities: 'Aba Prioridades: define o dicionário Principal e o Secundário para cada categoria de consulta ao tocar em palavras ou códigos na Bíblia (com fallback automático para outros módulos compatíveis).',
      gemini: 'Aba IA: guarda localmente sua chave gratuita do Google AI Studio (Free Tier), testa a conexão com o modelo leve, acompanha o consumo diário aproximado de requisições/tokens e limpa conversas salvas da IA.',
      data: 'Aba Dados & Offline: mostra o espaço usado pelos pacotes geográficos offline e fotos aéreas de 1925 em cache, permite limpar esse cache, limpar históricos da Pesquisa Unificada e restaurar a memória de telas sem apagar fontes nem chave de API.',
      system: 'Aba Sistema: mostra a versão/compilação instalada, histórico de mudanças, contagem dos bancos embutidos e registro de logs de diagnóstico (copiar, verificar erros já resolvidos e limpar).'
    }
  }
});

function getGuideEntryForContext(ctx) {
  const base = SCREEN_GUIDE_MAP[ctx.screenId] || {
    name: ctx.screenLabel || 'Tela atual',
    whatItDoes: 'Exibe conteúdo ou controles auxiliares do aplicativo Bíblia de Estudo Digital.',
    offers: ['Navegação e visualização do conteúdo atualmente aberto na tela.'],
    aiCanDeliver: [
      'Traduzir o conteúdo visível para Português do Brasil preservando termos bíblicos originais.',
      'Explicar os elementos visíveis nesta tela e responder perguntas sobre o texto exibido.'
    ]
  };

  let extraHelp = null;
  if (ctx.screenId === 'visual_studio' && ctx.subId && FEATURE_HELP_CATALOG[`vs_${ctx.subId}`]) {
    extraHelp = FEATURE_HELP_CATALOG[`vs_${ctx.subId}`];
  } else if (ctx.screenId === 'timeline' && ctx.subId) {
    extraHelp = FEATURE_HELP_CATALOG[ctx.subId === 'detail' ? 'timeline_detail' : 'timeline_view'] || null;
  } else if (ctx.screenId === 'exegesis') {
    extraHelp = FEATURE_HELP_CATALOG.exegesis_catalog || null;
  }

  let subTabDetail = '';
  if (ctx.screenId === 'settings' && base.subTabs && ctx.subId && base.subTabs[ctx.subId]) {
    subTabDetail = base.subTabs[ctx.subId];
  }

  return { base, extraHelp, subTabDetail };
}

function captureVisiblePreview(rootEl, maxChars = 1600) {
  if (!rootEl) return '';
  try {
    const raw = (rootEl.innerText || rootEl.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    return raw.slice(0, maxChars);
  } catch (err) {
    return '';
  }
}

export function buildOfflineGuideAnswer(questionKind, workspaceHint = '') {
  const ctx = detectActiveScreenContext(workspaceHint);
  const { base, extraHelp, subTabDetail } = getGuideEntryForContext(ctx);
  const title = extraHelp ? `${base.name} — ${extraHelp.title}` : (ctx.title || base.name);

  if (questionKind === 'offers') {
    const items = extraHelp && Array.isArray(extraHelp.features)
      ? extraHelp.features
      : base.offers;
    return [
      `### O que "${title}" disponibiliza`,
      subTabDetail ? `**Foco da aba atual:** ${subTabDetail}\n` : '',
      items.map((it) => `- ${it}`).join('\n'),
      extraHelp && extraHelp.tip ? `\n> **Dica:** ${extraHelp.tip}` : ''
    ].filter(Boolean).join('\n');
  }

  if (questionKind === 'ai_deliver') {
    return [
      `### O que a IA pode te entregar em "${title}"`,
      base.aiCanDeliver.map((it) => `- ${it}`).join('\n'),
      '\n> **Tradução rápida:** use a aba **Traduzir (→ PT-BR)** acima para traduzir o conteúdo desta página para Português do Brasil sem alterar o original e preservando palavras em grego, hebraico, aramaico e termos teológicos.'
    ].join('\n');
  }

  // 'how' (o que faz e como usar)
  const desc = extraHelp ? extraHelp.summary : base.whatItDoes;
  return [
    `### O que faz "${title}"`,
    desc,
    subTabDetail ? `\n**Nesta aba específica:** ${subTabDetail}` : '',
    '\n**Principais recursos disponíveis aqui:**',
    (extraHelp && extraHelp.features ? extraHelp.features : base.offers).map((it) => `- ${it}`).join('\n'),
    extraHelp && extraHelp.tip ? `\n> **Dica de uso:** ${extraHelp.tip}` : ''
  ].filter(Boolean).join('\n');
}

export async function askContextualScreenAssistant({
  question = '',
  presetKind = '',
  workspaceHint = '',
  signal = null
} = {}) {
  const ctx = detectActiveScreenContext(workspaceHint);

  // Se não houver chave configurada e for um dos 3 atalhos de guia, responde imediatamente offline!
  if (!hasGeminiApiKey()) {
    if (presetKind) {
      return {
        text: buildOfflineGuideAnswer(presetKind, workspaceHint) +
          '\n\n*Nota: resposta gerada pelo guia interno offline. Configure sua chave gratuita em Configurações → IA Gemini para fazer perguntas livres ou traduzir páginas com a IA.*',
        modelId: 'Guia local offline',
        ctx
      };
    }
    throw new Error('Nenhuma chave da API Gemini configurada. Cadastre sua chave gratuita em Configurações → IA Gemini.');
  }

  const { base, extraHelp, subTabDetail } = getGuideEntryForContext(ctx);
  const appSnapshot = buildAppContextSnapshot();
  const visiblePreview = captureVisiblePreview(ctx.rootEl, 1800);

  const systemInstruction = [
    'Você é o Assistente Contextual Integrado do aplicativo "Bíblia de Estudo Digital" (Android/tablet).',
    'Responda sempre em Português do Brasil (pt-BR), de forma clara, objetiva, prática e fiel ao que existe de verdade no aplicativo.',
    'NUNCA invente botões, menus ou recursos que não estejam listados no contexto abaixo.',
    'Quando o usuário perguntar sobre termos bíblicos ou teológicos na tela, preserve palavras em grego, hebraico, aramaico, siríaco e códigos Strong sem corrompê-los.',
    '',
    '=== ESTADO ATUAL DO APLICATIVO ===',
    appSnapshot,
    '',
    '=== TELA ABERTA NESTE EXATO MOMENTO ===',
    `- Identificador da tela: ${ctx.screenId}${ctx.subId ? ` (sub-aba/recorte: ${ctx.subId})` : ''}`,
    `- Título da tela: ${ctx.title}`,
    `- Descrição oficial do recurso: ${extraHelp ? extraHelp.summary : base.whatItDoes}`,
    subTabDetail ? `- Detalhe específico da aba aberta: ${subTabDetail}` : '',
    `- O que este recurso disponibiliza:\n${(extraHelp && extraHelp.features ? extraHelp.features : base.offers).map((x) => `  * ${x}`).join('\n')}`,
    `- O que a IA pode entregar nesta página:\n${base.aiCanDeliver.map((x) => `  * ${x}`).join('\n')}`,
    visiblePreview ? `- Amostra do conteúdo visível agora na tela:\n"""${visiblePreview}"""` : ''
  ].filter(Boolean).join('\n');

  const cfg = getGeminiConfig();
  const excluded = [];
  let lastErr = null;
  const userPrompt = String(question || '').trim() || 'Explique o que esta tela faz, o que disponibiliza e como a IA pode me ajudar aqui.';

  for (let attempt = 0; attempt < 3; attempt++) {
    const route = resolveGeminiRoute({
      userText: userPrompt,
      forceTier: presetKind ? 'fast' : 'balanced',
      excludedModels: excluded
    });
    if (!route || !route.modelId) break;

    try {
      const res = await callGeminiGenerateContent({
        modelId: route.modelId,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        thinkingLevel: presetKind ? 'LOW' : 'MEDIUM',
        maxOutputTokens: 2048,
        signal
      });
      return {
        text: res.text || buildOfflineGuideAnswer(presetKind || 'how', workspaceHint),
        modelId: res.modelId,
        ctx
      };
    } catch (err) {
      lastErr = err;
      if (err && err.code === 'ABORTED') throw err;
      if (err && err.status === 429 && cfg.fallbackCascade) {
        excluded.push(route.modelId);
        continue;
      }
      if (presetKind) {
        return {
          text: buildOfflineGuideAnswer(presetKind, workspaceHint) +
            `\n\n*Guia local exibido porque a API retornou: ${err && err.message ? err.message : 'indisponível'}.*`,
          modelId: 'Guia local offline',
          ctx
        };
      }
      throw err;
    }
  }

  if (presetKind) {
    return {
      text: buildOfflineGuideAnswer(presetKind, workspaceHint),
      modelId: 'Guia local offline',
      ctx
    };
  }
  throw lastErr || new Error('Não foi possível consultar a IA agora.');
}

// FIM gemini-screen-guide.js
