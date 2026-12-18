/**
 * Popup explicativo padronizado para funcionalidades do aplicativo.
 * Acionado ao tocar novamente em uma aba/modo já selecionado em:
 * Exegese (Catálogo), Linha do Tempo, Estúdio Visual (14 abas) e IA Gemini (3 modos).
 */

import { renderUiIcon } from './ui-icons.js';

let activeHelpCleanup = null;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureFeatureHelpStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('app-feature-help-styles')) return;

  const style = document.createElement('style');
  style.id = 'app-feature-help-styles';
  style.textContent = `
    .fhp-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1560;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
      background: rgba(15, 18, 24, 0.48);
      backdrop-filter: blur(2px);
      font-family: var(--font-ui, system-ui, sans-serif);
    }
    .fhp-card {
      width: min(100%, 540px);
      max-height: min(82dvh, 660px);
      display: flex;
      flex-direction: column;
      border-radius: var(--ui-radius-lg, 14px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-elevated, #fdfcf9);
      color: var(--text-main, #1f2328);
      box-shadow: 0 18px 44px rgba(15, 20, 28, 0.28);
      overflow: hidden;
    }
    .fhp-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      background: var(--bg-surface, #fbf9f4);
      border-bottom: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      flex-shrink: 0;
    }
    .fhp-head-text {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
      flex: 1;
    }
    .fhp-cat {
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--accent, #274c77);
    }
    .fhp-title {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      line-height: 1.25;
      color: var(--text-main, #1f2328);
    }
    .fhp-close {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.14));
      background: var(--bg-app, #f5f1e8);
      color: var(--text-main, #1f2328);
      cursor: pointer;
      flex-shrink: 0;
    }
    .fhp-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 13px;
      -webkit-overflow-scrolling: touch;
    }
    .fhp-summary {
      margin: 0;
      font-size: 15px;
      line-height: 1.56;
      color: var(--text-main, #1f2328);
    }
    .fhp-sec-lbl {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted, #5a616a);
      margin-bottom: 6px;
    }
    .fhp-list {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      font-size: 14.5px;
      line-height: 1.5;
      color: var(--text-main, #1f2328);
    }
    .fhp-tip {
      padding: 11px 13px;
      border-radius: var(--v3-radius-card, 10px);
      border: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      border-left: 3.5px solid var(--accent, #274c77);
      background: var(--bg-app, #f5f1e8);
      font-size: 13.8px;
      line-height: 1.48;
      color: var(--text-main, #1f2328);
    }
    .fhp-tip strong {
      color: var(--accent, #274c77);
    }
    .fhp-foot {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 10px 16px;
      background: var(--bg-surface, #fbf9f4);
      border-top: 1px solid var(--border, rgba(31, 35, 40, 0.12));
      flex-shrink: 0;
    }
    .fhp-ok-btn {
      min-height: 36px;
      padding: 0 16px;
      border-radius: var(--v3-radius-ctrl, 8px);
      border: 1px solid var(--accent, #274c77);
      background: var(--accent, #274c77);
      color: var(--accent-text, #ffffff);
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

export const FEATURE_HELP_CATALOG = Object.freeze({
  // ==================== EXEGESE (CATÁLOGO) ====================
  exegesis_catalog: {
    category: 'Exegese',
    title: 'Catálogo & Etiquetas de Módulos',
    summary: 'Central para organizar, filtrar e classificar todas as suas Bíblias e Dicionários, separando idioma do texto, perfil da obra, idiomas originais e sistemas de catalogação.',
    features: [
      'Análise automática por amostragem (somente leitura SQLite): escaneia o acervo e detecta idioma principal, escopo (AT+NT, AT ou NT), idiomas originais (Hebraico, Grego, Aramaico, Siríaco), Strong, Morfologia, Louw-Nida, TWOT, BDB, GK/HGK, Figuras FS e SHEBANQ.',
      'Filtros por caixinhas de marcar agrupadas por categoria, permitindo cruzar múltiplos critérios ao mesmo tempo.',
      'Etiquetas padronizadas em cor única sempre na mesma ordem: 1º idioma principal do texto, 2º idioma original/lema e, em seguida, perfil/escopo e catalogações.',
      'Edição manual travada com botão "Ler 5 amostras reais" para conferir registros do banco antes de salvar — suas marcações manuais nunca são apagadas por novas varreduras.',
      'Botão direto para abrir qualquer Bíblia ou Dicionário encontrado no leitor normal do aplicativo.'
    ],
    tip: 'Defina seus dicionários Principal e Secundário de cada categoria em Configurações → Prioridades para que cada clique na Bíblia abra automaticamente o seu recurso preferido.'
  },

  // ==================== LINHA DO TEMPO ====================
  timeline_detail: {
    category: 'Linha do Tempo',
    title: 'Modo Detalhes',
    summary: 'Exibe a ficha cronológica completa do evento selecionado, conectando data estimada, duração, passagens bíblicas, pessoas, locais e acontecimentos paralelos.',
    features: [
      'Faixa superior fixa com gráfico proporcional rolável horizontalmente: o evento escolhido fica travado no topo e todos os eventos relacionados aparecem abaixo em ordem cronológica.',
      'Passagens bíblicas clicáveis que saltam diretamente para o texto no leitor.',
      'Integração direta com a árvore genealógica das pessoas envolvidas e com o mapa dos locais do evento.',
      'Blocos de contexto histórico: Antes deste evento, Depois deste evento e Na mesma época (contemporâneos).',
      'Botões Anterior e Próximo para avançar passo a passo na história bíblica sem sair da ficha.'
    ],
    tip: 'Arraste o gráfico de barras para os lados para ler nomes longos sem cortes e toque em qualquer barra para trocar o evento em foco.'
  },
  timeline_view: {
    category: 'Linha do Tempo',
    title: 'Modo Linha do Tempo',
    summary: 'Mostra todos os ~500 eventos bíblicos em sequência cronológica contínua (de 4004 a.C. a 100 d.C.), divididos por grandes eras históricas.',
    features: [
      'Pesquisa instantânea por título de evento, personagem, lugar ou referência bíblica.',
      'Filtros por era bíblica (Patriarcas, Êxodo, Juízes, Reino Unido, Reino Dividido, Exílio, Vida de Jesus e Igreja Primitiva).',
      'Gráfico proporcional rolável horizontalmente mostrando a duração relativa de cada evento filtrado.',
      'Lista completa logo abaixo com ano tradicional, duração e quantidade de versículos ligados.',
      'Botão "Ir ao atual" para localizar rapidamente o evento em foco dentro da cronologia completa.'
    ],
    tip: 'Toque em qualquer linha da lista ou barra do gráfico para abrir a ficha completa no modo Detalhes.'
  },

  // ==================== ESTÚDIO VISUAL (14 ABAS) ====================
  vs_words: {
    category: 'Estúdio Visual',
    title: 'Palavras & Nuvem',
    summary: 'Analisa a frequência real de palavras ou códigos Strong diretamente na Bíblia instalada, revelando a ênfase temática de um capítulo, livro, coleção ou seleção livre.',
    features: [
      'Escopo flexível: Capítulo, Livro, Conjunto de livros (ex.: Evangelhos, Paulinas) ou Seleção livre de múltiplos livros.',
      'Filtros de palavras vazias (artigos e preposições), Foco temático e alternância para Modo Strong (H/G) quando a tradução possuir códigos.',
      'Três visualizações: Nuvem de Palavras (Centro, Frequência ou A–Z), Gráfico de Barras e Tabela Completa.',
      'Ao tocar em uma palavra, abre o painel de ocorrências reais com prévia dos versículos, botão para consultar no dicionário e opção para ocultar termos repetitivos.'
    ],
    tip: 'Use "Seleção livre" para cruzar o vocabulário de dois ou mais livros específicos (por exemplo, Daniel e Apocalipse).'
  },
  vs_translations: {
    category: 'Estúdio Visual',
    title: 'Comparador de Traduções',
    summary: 'Coloca lado a lado até três Bíblias instaladas no seu aparelho, versículo por versículo, destacando automaticamente as diferenças lexicais entre elas.',
    features: [
      'Escolha uma tradução base e até duas traduções para comparar no mesmo capítulo ou em um versículo específico.',
      'Destaque visual automático das palavras que mudam entre a tradução base e as demais.',
      'Cálculo do percentual médio de divergência lexical no capítulo e em cada versículo individual.',
      'Botão "Abrir" em cada versículo para saltar direto para o leitor principal.'
    ],
    tip: 'Ideal para comparar uma tradução formal (como ARA ou ACF) com uma tradução mais dinâmica (como NVI ou NTLH).'
  },
  vs_atlas: {
    category: 'Estúdio Visual',
    title: 'Atlas Estatístico',
    summary: 'Mapeia todos os locais geográficos citados no recorte escolhido, contabiliza quantas vezes cada lugar aparece no texto e calcula distâncias reais por GPS.',
    features: [
      'Classificação automática em 6 categorias: Cidades, Regiões & Povos, Montes & Colinas, Rios/Lagos/Mares, Vales & Desertos e Portas/Marcos.',
      'Calculadora de Distância Bíblica (GPS real): calcula distância em linha reta, rota terrestre estimada e dias de caminhada (~30 km/dia) entre quaisquer dois locais.',
      'Ao tocar em "Abrir" em um local, lista os versículos exatos onde ele aparece e permite ler a passagem dentro da própria página.'
    ],
    tip: 'Filtre por "Livro" (por exemplo, Atos ou Josué) para enxergar rapidamente os principais centros geográficos daquela narrativa.'
  },
  vs_arcs: {
    category: 'Estúdio Visual',
    title: 'Referências Cruzadas',
    summary: 'Explora a rede de conexões entre livros e capítulos da Bíblia usando a base OpenBible.info, mostrando como o Antigo e o Novo Testamento dialogam entre si.',
    features: [
      'Escopo bilateral: escolha a Origem (toda a Bíblia, coleção, livro, capítulo ou versículo) e o Destino das conexões.',
      'Ranking de blocos bíblicos, livros e capítulos mais conectados, além de pesquisa instantânea por passagem.',
      'Comparação direta entre dois livros (conexões diretas e fontes em comum) e explorador por capítulos.'
    ],
    tip: 'Experimente colocar "Apocalipse" ou "Hebreus" na Origem e "Antigo Testamento" no Destino para mapear todas as alusões veterotestamentárias.'
  },
  vs_compare: {
    category: 'Estúdio Visual',
    title: 'Comparar (Assinatura TF-IDF)',
    summary: 'Compara estatisticamente o vocabulário de dois livros ou coleções (Lado A × Lado B), revelando quais termos são exclusivos de cada autor e quais formam ponte entre eles.',
    features: [
      'Atalhos prontos (ex.: João × Sinóticos, Romanos × Tiago, Salmos × Provérbios) e seleção livre de qualquer Livro ou Conjunto nos dois lados.',
      'Cálculo do índice de similaridade (Jaccard) entre os dois escopos.',
      'Colunas de assinatura distintiva destacando as palavras mais características de cada lado e tabela de vocabulário compartilhado.',
      'Suporte ao Modo Strong para comparar termos no original hebraico/grego.'
    ],
    tip: 'Toque em qualquer palavra das colunas para ver os versículos correspondentes ou abrir diretamente no dicionário.'
  },
  vs_xray: {
    category: 'Estúdio Visual',
    title: 'Biblioteca (Raio-X Canônico)',
    summary: 'Apresenta os 66 livros da Bíblia como uma estante proporcional ao seu tamanho, com distribuição por gênero literário e divisões narrativas oficiais de cada livro.',
    features: [
      'Filtros por Testamento (AT/NT), Gênero Literário e ordenação por Ordem Canônica, Versículos, Capítulos ou Locais citados.',
      'Estante visual onde a largura de cada livro reflete a quantidade de versículos ou de topônimos mapeados.',
      'Ao tocar em um livro, exibe sua arquitetura literária completa e todas as divisões narrativas com botão "Abrir" para ler cada seção dentro da página.',
      'Atalhos diretos para abrir o livro em Palavras & Nuvem, Referências Cruzadas ou no leitor.'
    ],
    tip: 'Alterne a métrica superior entre "Versículos" e "Locais" para ver quais livros concentram mais geografia bíblica.'
  },
  vs_cooc: {
    category: 'Estúdio Visual',
    title: 'Conexões (Rede Semântica & Strong)',
    summary: 'Mostra quais palavras costumam caminhar juntas ao redor de um conceito bíblico e mapeia como um código Strong é traduzido em português ao longo da Bíblia.',
    features: [
      'Rede Semântica: informe uma palavra ou grupo (ex.: "graça, fé" ou "fé + obras") e ajuste o raio de proximidade (mesmo versículo até ±5 versículos).',
      'Traduções Strong: digite um código (ex.: H7307 ou G5485) para ver todas as formas em português usadas na sua Bíblia, com percentuais e exemplos.',
      'Toque em qualquer nó ou barra para inspecionar os versículos exatos e recentralizar a rede em outro termo.'
    ],
    tip: 'Na Rede Semântica, use "+" (ex.: "fé + obras") para encontrar apenas trechos onde ambos os termos aparecem próximos.'
  },
  vs_numq: {
    category: 'Estúdio Visual',
    title: 'Números & Perguntas',
    summary: 'Dois radares automáticos sobre o texto da sua Bíblia: levantamento de numerais bíblicos (com simbolismo) e mapeamento de perguntas retóricas.',
    features: [
      'Números Bíblicos: detecta cardinais, ordinais (1º, 2º, terceiro...) e frações/multiplicativos (dobro, metade, dízimo) no livro ou coleção escolhida.',
      'Ao tocar em um número, mostra seu uso recorrente, explicação simbólica/histórica e lista de versículos.',
      'Radar de Perguntas: encontra todas as perguntas no texto, classifica por tipo (Quem, Por que, O que, Como, Onde...) e mede a concentração por capítulo.'
    ],
    tip: 'Teste o Radar de Perguntas em Jó, Romanos ou nos Evangelhos para ver onde se concentram os diálogos mais intensos.'
  },
  vs_harmony: {
    category: 'Estúdio Visual',
    title: 'Harmonia dos Evangelhos',
    summary: 'Organiza a vida e o ministério de Jesus em ordem cronológica comparando os relatos paralelos em Mateus, Marcos, Lucas e João.',
    features: [
      'Modo Detalhado (78 eventos) e Essencial (33 marcos principais), com busca e filtros por período ou por tipo (4 Evangelhos, Sinóticos ou Exclusivos).',
      'Fluxo Visual paralelo mostrando quais Evangelhos registram cada evento e onde as narrativas convergem.',
      'Modo Tabela para consulta rápida das referências paralelas lado a lado.'
    ],
    tip: 'Toque em qualquer linha do fluxo para abrir o cartão com as referências exatas de cada Evangelho.'
  },
  vs_parables: {
    category: 'Estúdio Visual',
    title: 'Parábolas de Jesus',
    summary: 'Catálogo temático completo das parábolas ensinadas por Jesus nos Evangelhos, com síntese da lição central e leitura das passagens paralelas dentro da página.',
    features: [
      'Filtros por tema teológico (Reino de Deus, Graça e Perdão, Discipulado, Mordomia, Vigilância e Oração) e por Evangelho (Mt, Mc, Lc, Jo).',
      'Busca rápida por título ou assunto.',
      'Botão "Abrir" em cada cartão carrega a passagem bíblica aqui dentro com abas para todos os Evangelhos que relatam aquela parábola.'
    ],
    tip: 'Use o filtro de Evangelho (ex.: "Lc") para identificar rapidamente as parábolas exclusivas de Lucas.'
  },
  vs_miracles: {
    category: 'Estúdio Visual',
    title: 'Milagres da Bíblia',
    summary: 'Matriz estruturada dos milagres do Antigo e do Novo Testamento, filtrável por domínio, realizador, livro e coleção.',
    features: [
      'Contadores automáticos por categoria: Curas Físicas, Natureza & Provisão, Libertação & Juízo e Ressurreições.',
      'Filtros combinados por Testamento/Coleção/Livro, Realizador (Jesus, Moisés, Elias, Eliseu, Pedro, Paulo, Deus diretamente) e busca por local.',
      'Cada referência abre o texto bíblico dentro da própria página no painel padrão.'
    ],
    tip: 'Combine "AT" + realizador "Eliseu" ou "Elias" para comparar diretamente o ciclo de sinais dos dois profetas.'
  },
  vs_prophecies: {
    category: 'Estúdio Visual',
    title: 'Profecias Bíblicas (Base Payne)',
    summary: 'Explorador completo do catálogo de profecias bíblicas com status de cumprimento, referências cruzadas, notas arqueológicas e comparação entre tradições.',
    features: [
      'Dois modos de navegação: Modo C (todas as profecias individuais) e Modo B (agrupadas por tema e subtema).',
      'Filtros combinados por Testamento, Status (Cumpridas, Parciais, Futuras, Debatidas), Categoria, Livro, Profeta e busca por palavra-chave ou código Payne.',
      'Seção expansível "Estudo detalhado" com termo original, arqueologia, quatro visões escatológicas e leitura em diversas tradições.',
      'Todas as referências (profecia e cumprimento) abrem a passagem diretamente dentro da página.'
    ],
    tip: 'Use o Modo B quando quiser estudar um grande bloco temático (como Profecias Messiânicas) sem se perder em itens soltos.'
  },
  vs_aquifer: {
    category: 'Estúdio Visual',
    title: 'Dicionário Aquifer',
    summary: '6.130 verbetes do Aquifer Open Bible Dictionary em português (padrão ARC), embutidos no aplicativo (CC BY-SA 4.0).',
    features: [
      'Busca por título e texto do verbete, sem acento.',
      'Passagens e remissivas ("ver também") dentro do texto são tocáveis e abrem na Bíblia pela regra do painel.',
      'Categorias e fonte/licença visíveis ao fim de cada verbete.'
    ],
    tip: 'Busque "aliança" ou "Anjo do Senhor" e siga as remissivas entre verbetes.'
  },
  vs_acai: {
    category: 'Estúdio Visual',
    title: 'Entidades ACAI',
    summary: 'Fauna, flora, objetos e costumes, deidades e termos-chave do ACAI em português (padrão ARC, CC BY-SA 4.0), com referentes e falas do versículo atual.',
    features: [
      'Busca e filtro por tipo, com descrição, lemas no original e referências tocáveis.',
      'Referentes pronominais/de sujeito e falas atribuídas do versículo atual (também em Frase e Discurso).',
      'Pessoas, lugares e grupos só como complemento marcado, sem duplicar as bases atuais.'
    ],
    tip: 'Abra em Rm 16:22 para ver o "eu" resolvido para Tércio.'
  },
  vs_mandamentos: {
    category: 'Estúdio Visual',
    title: 'Os 613 Mandamentos',
    summary: 'Enumeração tradicional dos 613 mandamentos (248 positivos, 365 negativos), conceitos em português e texto exato da ARC (CC BY 4.0).',
    features: [
      'Busca por conceito, categoria, parashá, Mishneh Torah ou texto do versículo.',
      'Filtro por polaridade (fazer/não fazer) e por livro do Pentateuco.',
      'Referência tocável abre o versículo na Bíblia pela regra do painel.'
    ],
    tip: 'Filtre "Negativos" + "Êxodo" para revisar as proibições do Êxodo.'
  },
  vs_feasts: {
    category: 'Estúdio Visual',
    title: 'Calendário & Festas Bíblicas',
    summary: 'Integra o calendário religioso e civil judaico, o ciclo agrícola e climático da Palestina, todas as datas festivas e um buscador de meses direto na Bíblia.',
    features: [
      'Roda interativa dos 12 meses bíblicos: toque em qualquer mês para ver estação, clima, colheita, festas, eventos históricos e eco no Novo Testamento.',
      'Buscador no texto bíblico por mês e escopo (Livro, Coleção ou Toda a Bíblia).',
      'Lista completa dos ciclos sagrados (Semanal, Mensal, Anuais e Plurianuais — Ano Sabático e Jubileu).',
      'Todas as referências bíblicas abrem a passagem dentro da própria página.'
    ],
    tip: 'Ao tocar em um mês na roda, o buscador textual abaixo já se ajusta automaticamente para pesquisar menções àquele mês.'
  },
  vs_converter: {
    category: 'Estúdio Visual',
    title: 'Medidas, Moedas & Horários',
    summary: 'Conversor instantâneo de medidas bíblicas antigas para unidades modernas, acompanhado da tabela de horas do dia e vigílias da noite.',
    features: [
      'Cinco categorias de conversão numérica: Comprimento, Área, Pesos, Volumes e Moedas (equivalente em dias/anos de salário).',
      'Aba "Horários & Vigílias" com correspondência entre horas judaicas, as 3 vigílias hebraicas do AT e as 4 vigílias romanas do NT.',
      'Referências bíblicas clicáveis em cada unidade abrindo o texto diretamente dentro da página.'
    ],
    tip: 'Digite qualquer quantidade no campo numérico (por exemplo, 300 côvados ou 10.000 talentos) para visualizar a escala real no texto bíblico.'
  },

  // ==================== IA GEMINI (3 MODOS DE ESTUDO) ====================
  ai_mode_research: {
    category: 'IA Gemini • Modo de Estudo',
    title: 'Modo Pesquisa',
    summary: 'Modo exegético completo e autônomo: a IA consulta seus bancos locais em paralelo e entrega análises estruturadas, comparativos e componentes visuais.',
    features: [
      'Lê suas Bíblias SQLite (inclusive múltiplas traduções com Strong), comentários locais, dicionários/léxicos, genealogias, cronologia, referências cruzadas, mapas, fotos aéreas de 1925 e profecias de Payne.',
      'Pode acionar os motores matemáticos do Estúdio Visual para obter contagens e comparações exatas sem chutes.',
      'Separa claramente o que veio de fonte local instalada, estatística do aplicativo, fonte externa (Wikipedia) e síntese própria.',
      'Renderiza tabelas comparativas, quiasmos coloridos, grafos relacionais, dossiês e chips clicáveis de versículo.'
    ],
    tip: 'Melhor escolha para estudos aprofundados, preparação de aulas, checagem de traduções e cruzamento de vários comentários.'
  },
  ai_mode_socratic: {
    category: 'IA Gemini • Modo de Estudo',
    title: 'Modo Socrático',
    summary: 'Modo tutor de estudo bíblico indutivo: em vez de entregar a interpretação pronta, a IA conduz você por perguntas progressivas a partir do texto bíblico.',
    features: [
      'Lê a passagem diretamente na sua Bíblia ativa, mas segura os comentários bíblicos até você construir suas próprias observações.',
      'Guia o estudo nas etapas clássicas: Observação do texto → Contexto literário/histórico → Conexões bíblicas → Interpretação → Aplicação.',
      'Faz de 1 a 3 perguntas objetivas por turno, adaptando o próximo passo às suas respostas.',
      'Ao final (ou assim que você pedir para "liberar os comentários"), confronta suas conclusões com os comentários locais instalados.'
    ],
    tip: 'Ideal para estudo devocional profundo ou treino de observação bíblica antes de consultar autores.'
  },
  ai_mode_documentary: {
    category: 'IA Gemini • Modo de Estudo',
    title: 'Modo Documentário',
    summary: 'Modo imersivo histórico-geográfico: transforma a passagem em um roteiro vivo integrando texto bíblico, mapa, relevo em fotos aéreas de 1925 e cronologia mundial.',
    features: [
      'Identifica os locais da narrativa, calcula distâncias reais em quilômetros e dias de viagem e pode abrir o mapa interativo sincronizado.',
      'Busca fotos aéreas históricas de 1925 (coleção Gustaf Dalman) e inspeciona visualmente vales, montes e caminhos antigos.',
      'Situa a passagem na linha do tempo local e cruza com impérios, governantes e descobertas arqueológicas da mesma época.',
      'Apresenta o cenário em blocos narrativos claros, com referências clicáveis para acompanhar o texto.'
    ],
    tip: 'Funciona especialmente bem em narrativas históricas como o Êxodo, campanhas de Davi, cercos de Jerusalém e viagens missionárias de Paulo.'
  }
});

export function closeFeatureHelpPopup() {
  if (typeof activeHelpCleanup === 'function') {
    const fn = activeHelpCleanup;
    activeHelpCleanup = null;
    fn();
  }
}

export function openFeatureHelpPopup(featureKey) {
  const entry = FEATURE_HELP_CATALOG[featureKey];
  if (!entry || typeof document === 'undefined') return false;

  closeFeatureHelpPopup();
  ensureFeatureHelpStyles();

  const backdrop = document.createElement('div');
  backdrop.className = 'fhp-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', entry.title);
  backdrop.setAttribute('data-bref-skip', '1');

  const listHtml = Array.isArray(entry.features) && entry.features.length
    ? `
      <div>
        <div class="fhp-sec-lbl">O que você pode fazer aqui</div>
        <ul class="fhp-list">
          ${entry.features.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
        </ul>
      </div>
    `
    : '';

  const tipHtml = entry.tip
    ? `<div class="fhp-tip"><strong>Dica de uso:</strong> ${escapeHtml(entry.tip)}</div>`
    : '';

  backdrop.innerHTML = `
    <div class="fhp-card">
      <header class="fhp-head">
        <div class="fhp-head-text">
          <span class="fhp-cat">${escapeHtml(entry.category || 'Funcionalidade')}</span>
          <h2 class="fhp-title">${escapeHtml(entry.title)}</h2>
        </div>
        <button type="button" class="fhp-close" id="fhp-btn-close" aria-label="Fechar explicação">
          ${renderUiIcon('close', { size: 17 })}
        </button>
      </header>
      <div class="fhp-body">
        <p class="fhp-summary">${escapeHtml(entry.summary || '')}</p>
        ${listHtml}
        ${tipHtml}
      </div>
      <footer class="fhp-foot">
        <button type="button" class="fhp-ok-btn" id="fhp-btn-ok">Entendi</button>
      </footer>
    </div>
  `;

  const close = () => {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeHelpCleanup === close) activeHelpCleanup = null;
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      close();
    }
  };

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  backdrop.querySelector('#fhp-btn-close')?.addEventListener('click', close);
  backdrop.querySelector('#fhp-btn-ok')?.addEventListener('click', close);
  window.addEventListener('keydown', onKeyDown);

  document.body.appendChild(backdrop);
  activeHelpCleanup = close;
  return true;
}
