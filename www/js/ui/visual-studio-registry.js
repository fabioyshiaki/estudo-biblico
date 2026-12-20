/**
 * Registro único das abas do Estúdio Visual (lote A24a).
 * Fonte única das abas: id, rótulo, dica e natureza da aba.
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
/**
 * Categorias da 1.ª caixa do Estúdio Visual (lote EE-5): 5 grupos que
 * cobrem as abas exatas, só para organizar o menu —
 * nenhum id, rótulo ou natureza de aba muda.
 */
export const VS_CATEGORIES = Object.freeze([
  { id: 'texto', label: 'Texto, Língua e Discurso' },
  { id: 'referencias', label: 'Referências, Catálogos e Fontes' },
  { id: 'mundo', label: 'Mundo Bíblico, Cultura e História' },
  { id: 'redes', label: 'Redes, Pessoas e Patrística' },
  { id: 'estudo', label: 'Meu Acervo, Estudos e Hábitos' },
]);

export const VS_TABS = Object.freeze([
  { id: 'words', category: 'texto', label: 'Palavras & Nuvem', hint: 'Frequência e nuvem', embedded: true },
  { id: 'macula', category: 'texto', label: 'Texto Original (AT/NT)', hint: 'Originais e sintaxe', plugin: true },
  { id: 'translations', category: 'texto', label: 'Traduções', hint: 'Versículo a versículo', plugin: true },
  { id: 'atlas', category: 'mundo', label: 'Atlas', hint: 'Locais e distâncias', plugin: true },
  { id: 'arcs', category: 'referencias', label: 'Referências', hint: 'Ranking e capítulos', plugin: true },
  { id: 'compare', category: 'texto', label: 'Comparar', hint: 'Vocabulário TF-IDF', embedded: true },
  { id: 'xray', category: 'texto', label: 'Literário', hint: 'Divisões e proporção', embedded: true },
  { id: 'cooc', category: 'texto', label: 'Conexões', hint: 'Rede semântica e Strong', embedded: true },
  { id: 'numq', category: 'texto', label: 'Números & Perguntas', hint: 'Numerais e retórica', embedded: true },
  { id: 'harmony', category: 'referencias', label: 'Harmonia', hint: 'Sinótica dos Evangelhos', plugin: true, staticCurated: true },
  { id: 'harmonia-at', category: 'referencias', label: 'Harmonia do AT', hint: 'Reis × Crônicas e paralelos do AT', plugin: true, staticCurated: true },
  { id: 'parables', category: 'referencias', label: 'Parábolas', hint: 'Mapa das parábolas', plugin: true, staticCurated: true },
  { id: 'miracles', category: 'referencias', label: 'Milagres', hint: 'Catálogo AT e NT', plugin: true, staticCurated: true },
  { id: 'oracoes-canticos', category: 'referencias', label: 'Orações e Cânticos', hint: 'Orações, discursos e hinos', plugin: true, staticCurated: true },
  { id: 'prophecies', category: 'referencias', label: 'Profecias', hint: 'Catálogo e cumprimentos', plugin: true, staticCurated: true },
  { id: 'feasts', category: 'mundo', label: 'Festas', hint: 'Calendário bíblico', plugin: true, staticCurated: true },
  { id: 'converter', category: 'mundo', label: 'Medidas', hint: 'Pesos, moedas e horas', plugin: true, staticCurated: true },
  { id: 'semantic', category: 'referencias', label: 'Tópicos de Nave', hint: 'Índice tópico: passagens por tema', plugin: true, staticCurated: true },
  { id: 'sacrifices', category: 'mundo', label: 'Sacrifícios', hint: 'Tipos, ritos e calculadora', plugin: true, staticCurated: true },
  { id: 'mandamentos', category: 'referencias', label: '613 Mandamentos', hint: 'Conceitos e texto da ARC', plugin: true, staticCurated: true },
  { id: 'marmorto', category: 'referencias', label: 'Mar Morto', hint: 'Rolos, variantes e glosa ARC', plugin: true, staticCurated: true },
  { id: 'consulta', category: 'texto', label: 'Consulta e Alinhamentos', hint: 'JFA11 alinhada e ULT/UST de consulta', plugin: true, staticCurated: true },
  { id: 'sankey', category: 'texto', label: 'Sankey de Seções', hint: 'Perícopes em 20 traduções', plugin: true, staticCurated: true },
  { id: 'epigrafia', category: 'mundo', label: 'Epigrafia Antiga', hint: 'Inscrições IIP e EDH', plugin: true, staticCurated: true },
  { id: 'moedas-fotos', category: 'mundo', label: 'Moedas e Museus', hint: 'Moedas e objetos CC0', plugin: true, staticCurated: true },
  { id: 'estradas', category: 'mundo', label: 'Estradas e Lugares Antigos', hint: 'Itiner-e e Pleiades', plugin: true, staticCurated: true },
  { id: 'christian-pure', category: 'referencias', label: 'Christian Pure', hint: 'Conjuntos com rótulo de modelo', plugin: true, staticCurated: true },
  { id: 'lexicos-ubs', category: 'mundo', label: 'Léxicos da Natureza (UBS)', hint: 'Fauna, flora e realia', plugin: true, staticCurated: true },
  { id: 'grafo', category: 'redes', label: 'Grafo de Conhecimento', hint: 'Ligações com evidência', plugin: true, staticCurated: true },
  { id: 'concordancia-biblioteca', category: 'estudo', label: 'Concordância da Biblioteca', hint: 'Onde o versículo aparece', plugin: true, staticCurated: true },
  { id: 'sentido-citacao', category: 'referencias', label: 'Sentido e Citação', hint: 'Sentido ou eco sem referência', plugin: true, staticCurated: true },
  { id: 'busca-construcao', category: 'texto', label: 'Busca por Construção', hint: 'Ação + objeto + voz + agente', plugin: true, staticCurated: true },
  { id: 'estrutura-retorica', category: 'texto', label: 'Estrutura Retórica', hint: 'Quiasmo, paralelismo e inclusio', plugin: true, staticCurated: true },
  { id: 'linha-teologica', category: 'texto', label: 'Linha Teológica', hint: 'Um tema do Pentateuco ao Apocalipse', plugin: true, staticCurated: true },
  { id: 'mapa-argumento', category: 'texto', label: 'Mapa de Argumento', hint: 'Progressão do livro e roteiro', plugin: true, staticCurated: true },
  { id: 'rede-catena', category: 'redes', label: 'Rede da Catena', hint: 'Patrística × versículo × século', plugin: true, staticCurated: true },
  { id: 'rede-pessoas', category: 'redes', label: 'Rede de Pessoas', hint: 'Pessoas, eventos e caminhos', plugin: true, staticCurated: true },
  { id: 'genealogia-comentarios', category: 'redes', label: 'Genealogia dos Comentários', hint: 'Reutilização e linhagens', plugin: true, staticCurated: true },
  { id: 'agricultura-calendario', category: 'mundo', label: 'Agricultura e Calendário', hint: 'Roda do ano produtivo', plugin: true, staticCurated: true },
  { id: 'demografia-estimada', category: 'mundo', label: 'Demografia Estimada', hint: 'Faixas por período', plugin: true, staticCurated: true },
  { id: 'dinheiro-poder-compra', category: 'mundo', label: 'Dinheiro e Poder de Compra', hint: 'Compra da época, nunca em reais', plugin: true, staticCurated: true },
  { id: 'casa-cotidiano', category: 'mundo', label: 'Casa e Cotidiano', hint: 'Plantas e objetos com foto real', plugin: true, staticCurated: true },
  { id: 'templo-camadas', category: 'mundo', label: 'Templo em Camadas', hint: 'Mesma escala, Ezequiel separado', plugin: true, staticCurated: true },
  { id: 'hapax-exclusivos', category: 'texto', label: 'Hapax e Exclusivos', hint: 'Palavras que só aparecem aqui', plugin: true, staticCurated: true },
  { id: 'ecos-lexicais', category: 'texto', label: 'Ecos Lexicais', hint: 'Alusões por palavra rara', plugin: true, staticCurated: true },
  { id: 'radar-divergencia', category: 'texto', label: 'Radar de Divergência', hint: 'Onde as Bíblias mais diferem', plugin: true, staticCurated: true },
  { id: 'comentarios-paralelos', category: 'referencias', label: 'Comentários Paralelos', hint: 'Lado a lado no versículo', plugin: true, staticCurated: true },
  { id: 'todos-dicionarios', category: 'referencias', label: 'Todos os Dicionários', hint: 'Um termo em todos', plugin: true, staticCurated: true },
  { id: 'mapa-estudos', category: 'estudo', label: 'Mapa dos Meus Estudos', hint: 'Onde você já estudou', plugin: true, staticCurated: true },
  { id: 'planos-leitura', category: 'estudo', label: 'Planos de Leitura', hint: 'Planos flexíveis, sem cobrança', plugin: true, staticCurated: true },
  { id: 'pessoas-lugares', category: 'redes', label: 'Pessoas e Lugares', hint: 'Onde passaram ↔ quem passou', plugin: true, staticCurated: true },
  { id: 'cronologia-paralela', category: 'mundo', label: 'Cronologia Paralela', hint: 'Reis × profetas × impérios', plugin: true, staticCurated: true },
  { id: 'realia-capitulo', category: 'mundo', label: 'Realia do Capítulo', hint: 'Plantas, animais e objetos', plugin: true, staticCurated: true },
]);

export const VS_TAB_IDS = Object.freeze(VS_TABS.map((t) => t.id));
export const VS_PLUGIN_TAB_IDS = new Set(VS_TABS.filter((t) => t.plugin).map((t) => t.id));
export const VS_STATIC_CURATED_TAB_IDS = new Set(VS_TABS.filter((t) => t.staticCurated).map((t) => t.id));
export const VS_EMBEDDED_TAB_IDS = new Set(VS_TABS.filter((t) => t.embedded).map((t) => t.id));

export function getVisualStudioTabMeta(tabId) {
  return VS_TABS.find((t) => t.id === tabId) || VS_TABS[0];
}
