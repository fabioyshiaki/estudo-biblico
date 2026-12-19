/**
 * Registro único das abas do Estúdio Visual (lote A24a).
 * Fonte única das 50 abas: id, rótulo, dica e natureza da aba.
 * Antes eram cinco listas duplicadas (ferramentas da barra superior,
 * botões de navegação, abas válidas, abas de plugin e abas estáticas
 * curadas) que podiam divergir a cada aba nova.
 * - plugin: aba montada por renderizador próprio com contrato de
 *   controles da 2ª caixa (registerTopControls/syncTopControls/cleanup);
 * - staticCurated: conteúdo curado estático (sem botão Atualizar no
 *   cabeçalho não acoplado; ver comentário em visual-studio-modal.js);
 * - embedded: aba embutida no modal (words/compare/xray/cooc/numq).
 * Entrada: id da aba. Saída: metadados ou conjuntos derivados.
 * Erro: id desconhecido devolve a primeira aba (comportamento anterior
 * de getVisualStudioToolMeta), nunca exceção.
 */
export const VS_TABS = Object.freeze([
  { id: 'words', label: 'Palavras & Nuvem', hint: 'Frequência e nuvem', embedded: true },
  { id: 'macula', label: 'Texto Original (AT/NT)', hint: 'Originais e sintaxe', plugin: true },
  { id: 'translations', label: 'Traduções', hint: 'Versículo a versículo', plugin: true },
  { id: 'atlas', label: 'Atlas', hint: 'Locais e distâncias', plugin: true },
  { id: 'arcs', label: 'Referências', hint: 'Ranking e capítulos', plugin: true },
  { id: 'compare', label: 'Comparar', hint: 'Vocabulário TF-IDF', embedded: true },
  { id: 'xray', label: 'Literário', hint: 'Divisões e proporção', embedded: true },
  { id: 'cooc', label: 'Conexões', hint: 'Rede semântica e Strong', embedded: true },
  { id: 'numq', label: 'Números & Perguntas', hint: 'Numerais e retórica', embedded: true },
  { id: 'harmony', label: 'Harmonia', hint: 'Sinótica dos Evangelhos', plugin: true, staticCurated: true },
  { id: 'parables', label: 'Parábolas', hint: 'Mapa das parábolas', plugin: true, staticCurated: true },
  { id: 'miracles', label: 'Milagres', hint: 'Catálogo AT e NT', plugin: true, staticCurated: true },
  { id: 'prophecies', label: 'Profecias', hint: 'Catálogo e cumprimentos', plugin: true, staticCurated: true },
  { id: 'feasts', label: 'Festas', hint: 'Calendário bíblico', plugin: true, staticCurated: true },
  { id: 'converter', label: 'Medidas', hint: 'Pesos, moedas e horas', plugin: true, staticCurated: true },
  { id: 'semantic', label: 'Tópicos de Nave', hint: 'Índice tópico: passagens por tema', plugin: true, staticCurated: true },
  { id: 'sacrifices', label: 'Sacrifícios', hint: 'Tipos, ritos e calculadora', plugin: true, staticCurated: true },
  { id: 'mandamentos', label: '613 Mandamentos', hint: 'Conceitos e texto da ARC', plugin: true, staticCurated: true },
  { id: 'marmorto', label: 'Mar Morto', hint: 'Rolos, variantes e glosa ARC', plugin: true, staticCurated: true },
  { id: 'consulta', label: 'Consulta e Alinhamentos', hint: 'JFA11 alinhada e ULT/UST de consulta', plugin: true, staticCurated: true },
  { id: 'sankey', label: 'Sankey de Seções', hint: 'Perícopes em 20 traduções', plugin: true, staticCurated: true },
  { id: 'epigrafia', label: 'Epigrafia Antiga', hint: 'Inscrições IIP e EDH', plugin: true, staticCurated: true },
  { id: 'moedas-fotos', label: 'Moedas e Museus', hint: 'Moedas e objetos CC0', plugin: true, staticCurated: true },
  { id: 'estradas', label: 'Estradas e Lugares Antigos', hint: 'Itiner-e e Pleiades', plugin: true, staticCurated: true },
  { id: 'christian-pure', label: 'Christian Pure', hint: 'Conjuntos com rótulo de modelo', plugin: true, staticCurated: true },
  { id: 'lexicos-ubs', label: 'Léxicos da Natureza (UBS)', hint: 'Fauna, flora e realia', plugin: true, staticCurated: true },
  { id: 'grafo', label: 'Grafo de Conhecimento', hint: 'Ligações com evidência', plugin: true, staticCurated: true },
  { id: 'concordancia-biblioteca', label: 'Concordância da Biblioteca', hint: 'Onde o versículo aparece', plugin: true, staticCurated: true },
  { id: 'sentido-citacao', label: 'Sentido e Citação', hint: 'Sentido ou eco sem referência', plugin: true, staticCurated: true },
  { id: 'busca-construcao', label: 'Busca por Construção', hint: 'Ação + objeto + voz + agente', plugin: true, staticCurated: true },
  { id: 'estrutura-retorica', label: 'Estrutura Retórica', hint: 'Quiasmo, paralelismo e inclusio', plugin: true, staticCurated: true },
  { id: 'mapa-argumento', label: 'Mapa de Argumento', hint: 'Progressão do livro e roteiro', plugin: true, staticCurated: true },
  { id: 'rede-catena', label: 'Rede da Catena', hint: 'Patrística × versículo × século', plugin: true, staticCurated: true },
  { id: 'rede-pessoas', label: 'Rede de Pessoas', hint: 'Pessoas, eventos e caminhos', plugin: true, staticCurated: true },
  { id: 'genealogia-comentarios', label: 'Genealogia dos Comentários', hint: 'Reutilização e linhagens', plugin: true, staticCurated: true },
  { id: 'agricultura-calendario', label: 'Agricultura e Calendário', hint: 'Roda do ano produtivo', plugin: true, staticCurated: true },
  { id: 'demografia-estimada', label: 'Demografia Estimada', hint: 'Faixas por período', plugin: true, staticCurated: true },
  { id: 'dinheiro-poder-compra', label: 'Dinheiro e Poder de Compra', hint: 'Compra da época, nunca em reais', plugin: true, staticCurated: true },
  { id: 'casa-cotidiano', label: 'Casa e Cotidiano', hint: 'Plantas e objetos com foto real', plugin: true, staticCurated: true },
  { id: 'templo-camadas', label: 'Templo em Camadas', hint: 'Mesma escala, Ezequiel separado', plugin: true, staticCurated: true },
  { id: 'hapax-exclusivos', label: 'Hapax e Exclusivos', hint: 'Palavras que só aparecem aqui', plugin: true, staticCurated: true },
  { id: 'ecos-lexicais', label: 'Ecos Lexicais', hint: 'Alusões por palavra rara', plugin: true, staticCurated: true },
  { id: 'radar-divergencia', label: 'Radar de Divergência', hint: 'Onde as Bíblias mais diferem', plugin: true, staticCurated: true },
  { id: 'comentarios-paralelos', label: 'Comentários Paralelos', hint: 'Lado a lado no versículo', plugin: true, staticCurated: true },
  { id: 'todos-dicionarios', label: 'Todos os Dicionários', hint: 'Um termo em todos', plugin: true, staticCurated: true },
  { id: 'mapa-estudos', label: 'Mapa dos Meus Estudos', hint: 'Onde você já estudou', plugin: true, staticCurated: true },
  { id: 'planos-leitura', label: 'Planos de Leitura', hint: 'Planos flexíveis, sem cobrança', plugin: true, staticCurated: true },
  { id: 'pessoas-lugares', label: 'Pessoas e Lugares', hint: 'Onde passaram ↔ quem passou', plugin: true, staticCurated: true },
  { id: 'cronologia-paralela', label: 'Cronologia Paralela', hint: 'Reis × profetas × impérios', plugin: true, staticCurated: true },
  { id: 'realia-capitulo', label: 'Realia do Capítulo', hint: 'Plantas, animais e objetos', plugin: true, staticCurated: true },
]);

export const VS_TAB_IDS = Object.freeze(VS_TABS.map((t) => t.id));
export const VS_PLUGIN_TAB_IDS = new Set(VS_TABS.filter((t) => t.plugin).map((t) => t.id));
export const VS_STATIC_CURATED_TAB_IDS = new Set(VS_TABS.filter((t) => t.staticCurated).map((t) => t.id));
export const VS_EMBEDDED_TAB_IDS = new Set(VS_TABS.filter((t) => t.embedded).map((t) => t.id));

export function getVisualStudioTabMeta(tabId) {
  return VS_TABS.find((t) => t.id === tabId) || VS_TABS[0];
}
