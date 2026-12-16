/**
 * Humanizador das "Passagens em camadas" (Structured Scripture for AI).
 *
 * A fonte anota 8 passagens em notação simbólica inglesa
 * (::STATE{universe, EXISTS:FALSE}, @SYSTEM{divine}, ∀ ¬ ∧ ⇒ ≡ →, T[n]…),
 * ilegível para quem estuda. Este módulo converte a notação em português
 * claro, de forma fiel e determinística (sem IA e sem inventar teologia
 * além dos dados): traduz operadores, rótulos e o vocabulário real das
 * 8 passagens; termo sem tradução aparece legível, com espaços, nunca some.
 * A notação original continua disponível recolhida na interface.
 *
 * Saída estruturada em blocos para a UI montar o HTML:
 *   { type: 'heading'|'subheading'|'p'|'note'|'list'|'refs',
 *     label?, segments?: [{ text } | { ref: { label, dataRef } }],
 *     items?: [segments] }
 * Referências viram segmentos { ref } com nome pt-BR (canon.js) e
 * dataRef "livro.capítulo.versículo" para o mecanismo global data-bible-ref.
 */

import { getBookName } from '../core/canon.js';

// Nomes ingleses (e abreviações da fonte) → id do cânon do app.
const BOOK_IDS = {
  genesis: 1, gen: 1, exodus: 2, ex: 2, leviticus: 3, numbers: 4,
  deuteronomy: 5, joshua: 6, judges: 7, ruth: 8, '1_samuel': 9, '2_samuel': 10,
  '1_kings': 11, '2_kings': 12, '1_chronicles': 13, '2_chronicles': 14,
  ezra: 15, nehemiah: 16, esther: 17, job: 18, psalm: 19, psalms: 19, ps: 19,
  proverbs: 20, ecclesiastes: 21, song: 22, isaiah: 23, isa: 23, jeremiah: 24,
  lamentations: 25, ezekiel: 26, daniel: 27, hosea: 28, joel: 29, amos: 30,
  obadiah: 31, jonah: 32, micah: 33, nahum: 34, habakkuk: 35, zephaniah: 36,
  haggai: 37, zechariah: 38, malachi: 39, matthew: 40, matt: 40, mark: 41,
  luke: 42, john: 43, acts: 44, romans: 45, '1_corinthians': 46,
  '2_corinthians': 47, galatians: 48, ephesians: 49, philippians: 50,
  colossians: 51, '1_thessalonians': 52, '2_thessalonians': 53,
  '1_timothy': 54, '2_timothy': 55, titus: 56, philemon: 57, hebrews: 58,
  james: 59, '1_peter': 60, '2_peter': 61, '1_john': 62, '2_john': 63,
  '3_john': 64, jude: 65, revelation: 66
};

const BOOK_PATTERN = Object.keys(BOOK_IDS)
  .sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/_/g, '[ _]'))
  .join('|');

// Livro.capítulo[.versículo|:versículo][-capítulo[.versículo]|-versículo]
// Ex.: Genesis.1-3, John.1.1-18, Romans.7.15-8.4, James.3:9, Matt.5-7,
// 1_Corinthians.15, ROMANS_8:1, "Romans 7:15-25".
const REF_REGEX = new RegExp(
  `\\b(${BOOK_PATTERN})[._ ]\\s*(\\d{1,3})(?:[.:](\\d{1,3}))?(?:\\s*-\\s*(\\d{1,3})(?:[.:](\\d{1,3}))?)?`,
  'gi'
);

function refLabel(bookId, chapter, verse, endChapter, endVerse) {
  const name = getBookName(bookId);
  if (verse == null) {
    return endChapter != null && endChapter !== chapter
      ? `${name} ${chapter}–${endChapter}`
      : `${name} ${chapter}`;
  }
  if (endVerse != null && endChapter != null && endChapter !== chapter) {
    return `${name} ${chapter}.${verse}–${endChapter}.${endVerse}`;
  }
  if (endChapter != null && endChapter !== verse) {
    return `${name} ${chapter}.${verse}–${endChapter}`;
  }
  return `${name} ${chapter}.${verse}`;
}

function makeRef(bookId, chapter, verse, endChapter, endVerse) {
  return {
    label: refLabel(bookId, chapter, verse, endChapter, endVerse),
    dataRef: `${bookId}.${chapter}.${verse == null ? 1 : verse}`
  };
}

/** "Genesis.1-3" → { label: 'Gênesis 1–3', dataRef: '1.1.1' } (ou null). */
export function parseScriptureRef(raw) {
  const match = new RegExp(`^\\s*(${BOOK_PATTERN})[._ ]\\s*(\\d{1,3})(?:[.:](\\d{1,3}))?(?:\\s*-\\s*(\\d{1,3})(?:[.:](\\d{1,3}))?)?\\s*$`, 'i')
    .exec(String(raw || ''));
  if (!match) return null;
  const bookId = BOOK_IDS[match[1].toLowerCase().replace(/ /g, '_')];
  if (!bookId) return null;
  const num = (v) => (v == null ? null : Number(v));
  return makeRef(bookId, Number(match[2]), num(match[3]), num(match[4]), num(match[5]));
}

/**
 * Lista de referências de ::CROSS_REF/::CITE, com continuação no mesmo
 * livro ("Genesis.22:1-2, 22:8, 22:12"). Devolve { refs, rest } — rest é o
 * texto que sobrou (anotação junto da referência), ainda em notação.
 */
function parseRefList(content) {
  const refs = [];
  let rest = String(content || '');
  let lastBookId = null;
  rest = rest.replace(REF_REGEX, (whole, book, ch, v, endA, endB) => {
    const bookId = BOOK_IDS[book.toLowerCase().replace(/ /g, '_')];
    if (!bookId) return whole;
    lastBookId = bookId;
    const num = (x) => (x == null ? null : Number(x));
    refs.push(makeRef(bookId, Number(ch), num(v), num(endA), num(endB)));
    return ' ';
  });
  if (lastBookId) {
    rest = rest.replace(/(?<![\w.])(\d{1,3}):(\d{1,3})(?:\s*-\s*(\d{1,3}))?(?![\d.])/g,
      (whole, ch, v, endV) => {
        refs.push(makeRef(lastBookId, Number(ch), Number(v),
          endV == null ? null : Number(endV), null));
        return ' ';
      });
  }
  rest = rest.replace(/^[\s|,;]+|[\s|,;]+$/g, '').trim();
  return { refs, rest };
}

// Frases compostas (snake_case) cuja tradução palavra a palavra falharia.
const PHRASES = {
  imago_dei: 'imagem de Deus', tree_of_knowledge: 'árvore do conhecimento',
  tree_of_life: 'árvore da vida', children_of_god: 'filhos de Deus',
  son_of_god: 'Filho de Deus', poor_in_spirit: 'pobres de espírito',
  god_will_provide: 'Deus proverá', where_are_you: 'onde você está',
  i_ate: 'eu comi', i_chose: 'eu escolhi',
  did_god_really_say: 'Deus realmente disse',
  the_woman_you_gave: 'a mulher que você deu', she_gave: 'ela deu',
  serpent_deceived: 'a serpente enganou', will_crush: 'esmagará',
  your_head: 'a sua cabeça', garments_of_skin: 'roupas de pele',
  fig_leaves: 'folhas de figueira', one_flesh: 'uma só carne',
  our_image: 'nossa imagem', divine_breath: 'fôlego divino',
  very_good: 'muito bom', let_us: 'façamos', prior_to: 'anterior a',
  origin_of: 'origem de', made_through: 'feito por meio de',
  made_through_logos: 'feito por meio do Logos', seek_first: 'busque primeiro',
  thanks_be: 'graças sejam dadas', what_if: 'e se', do_you: 'você',
  have_you: 'você já', are_you: 'você', at_what_point: 'em que ponto',
  how_many: 'quantos', how_many_times: 'quantas vezes',
  last_enemy: 'último inimigo', last_moment: 'último momento',
  three_day_walk: 'caminhada de três dias', same_source: 'mesma fonte',
  same_knowledge: 'o mesmo conhecimento', same_person: 'a mesma pessoa',
  same_organism: 'o mesmo organismo', better_place: 'um lugar melhor',
  final_word: 'palavra final', own_people: 'o seu próprio povo',
  in_darkness: 'nas trevas', far_country: 'um país distante',
  this_son_of_yours: 'este seu filho',
  this_brother_of_yours: 'este seu irmão', christ_died: 'Cristo morreu',
  open_ending: 'final aberto', direct_access: 'acesso direto',
  through_christ: 'por meio de Cristo', from_god: 'de Deus',
  deepest_mystery: 'o mistério mais profundo',
  most_still_alive: 'a maioria ainda viva', still_alive: 'ainda vivo',
  most_pitied: 'os mais dignos de pena', first_adam: 'primeiro Adão',
  last_adam: 'último Adão',
  load_bearing_wall: 'parede estrutural, que sustenta tudo',
  will_be: 'será', resurrection_body: 'corpo da ressurreição',
  labor_not_vain: 'o trabalho não é em vão',
  trying_harder: 'tentar mais', different_power_source: 'outra fonte de poder',
  curtain_torn: 'o véu rasgado', why_forsaken: 'por que me abandonaste',
  canonical_reading: 'leitura do conjunto', for_ai: 'para a IA',
  example_space: 'exemplos', emotion_field: 'clima emocional',
  emotion_vectors: 'vetores de emoção',
  discover_blocks: 'blocos de descoberta',
  gene_immutable: 'princípio permanente',
  covenant_position: 'posição na aliança',
  cross_ref: 'referência relacionada', if_stuck: 'se travar',
  younger_son: 'o filho mais novo', older_son: 'o filho mais velho',
  apostolic_teaching: 'ensino apostólico',
  any_translation: 'qualquer tradução',
  no_condemnation: 'nenhuma condenação', keep_doing: 'continua fazendo',
  your_romans: 'o seu Romanos', at_work: 'em ação', of_you: 'de você',
  your_labor: 'o seu trabalho', in_biological_sense: 'no sentido biológico',
  god_did: 'Deus fez', god_commands: 'Deus ordena',
  god_promised: 'Deus prometeu', god_covers: 'Deus cobre',
  god_exiles: 'Deus exila', god_knows: 'Deus sabe',
  isaac_lives: 'Isaque vive', functional_atheism: 'ateísmo funcional',
  hidden_value: 'valor escondido', turn_cheek: 'oferecer a outra face',
  kingdom_value: 'valor do Reino', before_speck: 'antes do cisco',
  be_perfect: 'sejam perfeitos', in_us: 'em nós',
  free_will: 'livre-arbítrio', forced_obedience: 'obediência forçada',
  capacity_to_choose: 'capacidade de escolher',
  remove_choice: 'remover a escolha', destroy_love: 'destruir o amor',
  freedom_as_design: 'liberdade como projeto', by_design: 'por projeto',
  lost_after_fall: 'perdida depois da queda',
  moral_choice: 'escolha moral',
  temptation_structure: 'estrutura da tentação',
  passive_complicity: 'cumplicidade passiva',
  grace_before_law: 'graça antes da lei', grace_truth: 'graça e verdade',
  light_darkness: 'luz e trevas',
  spoken_into_being: 'falado à existência',
  grace_upon_grace: 'graça sobre graça',
  kingdom_inversion: 'inversão do Reino',
  impossible_standard: 'padrão impossível',
  enemy_love: 'amor ao inimigo', anti_anxiety: 'contra a ansiedade',
  holding_contradiction: 'sustentar a contradição',
  demand_provision: 'exigência e provisão',
  command_vs_ethics: 'ordem versus ética',
  promise_vs_command: 'promessa versus ordem',
  grace_fairness: 'graça e justiça', running_father: 'o pai que corre',
  older_son_target: 'o alvo é o filho mais velho',
  divided_will: 'vontade dividida', law_function: 'função da lei',
  divine_solution: 'solução divina', death_not_end: 'a morte não é o fim',
  falsifiable_claim: 'afirmação verificável',
  death_as_enemy: 'a morte como inimiga',
  continuity_transformation: 'continuidade e transformação',
  two_adams: 'dois Adãos', with_and_was: 'com e era',
  darkness_cannot: 'as trevas não podem',
  world_didnt_recognize: 'o mundo não reconheceu',
  became_flesh: 'tornou-se carne',
  silence_of_abraham: 'o silêncio de Abraão',
  isaac_knew: 'Isaque sabia', provision_timing: 'o tempo da provisão',
  the_inversion: 'a inversão',
  blessed_means: 'o que significa bem-aventurado',
  love_enemies: 'amar os inimigos', which_son: 'qual filho',
  speech_vs_return: 'discurso versus voltar', this_brother: 'este irmão',
  everything_or_nothing: 'tudo ou nada',
  death_enemy_or_friend: 'morte: inimiga ou amiga',
  seed_and_tree: 'semente e árvore', why_rest: 'por que o descanso',
  why_the_tree: 'por que a árvore', adam_silence: 'o silêncio de Adão',
  image_after_fall: 'a imagem depois da queda',
  gods_question: 'a pergunta de Deus', the_cover: 'a cobertura',
  darkness_three_hours: 'trevas por três horas',
  curtain_direction: 'a direção do véu',
  disciples_absent: 'discípulos ausentes',
  temptation_pattern: 'padrão da tentação',
  blame_reflex: 'reflexo de culpar', do_not_worry: 'não se preocupe',
  eye_for_eye: 'olho por olho', extra_mile: 'milha extra',
  hunger_righteousness: 'fome de justiça', pure_heart: 'coração puro',
  hidden_righteousness: 'justiça escondida',
  first_importance: 'primeira importância', third_day: 'terceiro dia',
  at_once: 'de uma vez', abnormally_born: 'nascido fora do tempo',
  living_being: 'ser vivo', seed_sown: 'semente semeada',
  seed_body: 'corpo da semente', plant_body: 'corpo da planta',
  last_trumpet: 'última trombeta', stand_firm: 'fiquem firmes',
  give_fully: 'entreguem-se totalmente',
  to_work_of_lord: 'para a obra do Senhor',
  work_of_lord: 'a obra do Senhor',
  law_of_spirit_of_life: 'a lei do Espírito da vida',
  law_of_sin_and_death: 'a lei do pecado e da morte',
  righteous_requirement: 'exigência justa', inner_self: 'eu interior',
  another_law: 'outra lei', waging_war: 'fazendo guerra',
  making_captive: 'levando cativo', wretched_man: 'homem miserável',
  body_of_death: 'corpo de morte', who_will_deliver: 'quem livrará',
  set_free: 'libertou',
  likeness_of_sinful_flesh: 'semelhança da carne pecaminosa',
  walk_by_spirit: 'andar pelo Espírito', by_spirit: 'pelo Espírito',
  by_flesh: 'pela carne', in_christ: 'em Cristo', in_me: 'em mim',
  dwelling_in_me: 'habitando em mim', dwells_in_flesh: 'habita na carne',
  nothing_good: 'nada de bom', holy_spirit: 'Espírito Santo',
  sixth_hour: 'sexta hora', ninth_hour: 'nona hora',
  high_priest: 'sumo sacerdote', once_per_year: 'uma vez por ano',
  mediated_access: 'acesso mediado',
  first_confession: 'primeira confissão',
  temple_mount: 'monte do templo', same_mountain: 'a mesma montanha',
  fear_and_trembling: 'Temor e Tremor',
  crucified_god: 'Deus Crucificado',
  surprised_by_hope: 'Surpreendido pela Esperança',
  post_covenant: 'depois da aliança',
  early_ministry: 'início do ministério',
  teaching_ministry: 'ministério de ensino',
  one_tree: 'uma só árvore', original_command: 'comando original',
  eyes_opened: 'olhos abertos', blame_chain: 'cadeia de culpas',
  first_death: 'primeira morte', human_shame: 'vergonha humana',
  flaming_sword: 'espada flamejante',
  omniscient_asks: 'o onisciente pergunta',
  eve_adds: 'Eva acrescenta', x_ray: 'raio X',
  aa_step2: 'passo 2 dos Alcoólicos Anônimos',
  life_giving_spirit: 'Espírito que dá vida',
  john_baptist: 'João Batista', tax_collectors: 'cobradores de impostos',
  share_of_estate: 'a parte da herança',
  inheritance_while_alive: 'herança ainda em vida',
  still_far_off: 'ainda longe', best_robe: 'a melhor roupa',
  internalized: 'internalizada', beatitudes: 'bem-aventuranças',
  "god's_side": 'o lado de Deus', "god's_character": 'o caráter de Deus',
  "god's_law": 'a lei de Deus', "father's_servants": 'os servos do pai',
  "someone_else's": 'de outra pessoa', "death's": 'da morte',
  "story's": 'da história', "christ's": 'de Cristo',
  "abraham's": 'de Abraão', "creator's": 'do Criador',
  "god's": 'de Deus', "father's": 'do pai', "another's": 'de outro',
  cross_refs: 'referências relacionadas', gene_system: 'sistema de princípios',
  "don't_worry": 'não se preocupe', do_this: 'fazem isso',
  give_me: 'dá-me', make_me: 'faz-me', will_say: 'direi', with_me: 'comigo',
  had_to: 'tinha de', older_son_response: 'resposta do filho mais velho',
  pig_food: 'comida dos porcos', burned_out: 'esgotado',
  ask_someone: 'pergunte a alguém', rest_means: 'descanso significa',
  transition_point: 'ponto de transição',
  sacrificial_system: 'sistema de sacrifícios',
  curtain_tears: 'o véu se rasga', points_forward: 'aponta para a frente',
  points_back: 'aponta para trás'
};

// Dicionário inglês → pt-BR do vocabulário real das 8 passagens
// (verbos na 3ª pessoa do singular, como a notação os usa).
const WORDS = {
  a: 'um', abandonment: 'abandono', ability: 'capacidade',
  abnormally: 'anormalmente', about: 'sobre', above: 'acima',
  abraham: 'Abraão', abrahamic: 'abraâmica', absence: 'ausência',
  absent: 'ausente', absorb: 'absorve', absorbing: 'absorver',
  absurd: 'absurdo', abuse: 'abuso', accept: 'aceita',
  acceptance: 'aceitação', accepted: 'aceito', access: 'acesso',
  accomplished: 'realizado', according: 'segundo', achieved: 'alcançado',
  achievement: 'realização', achievers: 'realizadores',
  achieves: 'alcança', acorn: 'bolota', across: 'ao longo de',
  act: 'age', acting: 'agindo', action: 'ação', actions: 'ações',
  active: 'ativo', activist: 'ativista', acts: 'atos',
  actually: 'na verdade', ad: 'd.C.', adam: 'Adão', adams: 'Adãos',
  adapt: 'adaptar', added: 'acrescentado', addict: 'dependente',
  addiction: 'dependência', address: 'trata', adds: 'acrescenta',
  adultery: 'adultério', affects: 'afeta', afraid: 'com medo',
  after: 'depois', again: 'de novo', against: 'contra', age: 'era',
  agent: 'agente', aggressor: 'agressor', aging: 'envelhecimento',
  agree: 'concorda', ai: 'IA', aligned: 'alinhado',
  alignment: 'alinhamento', alive: 'vivo', all: 'todos',
  allowed: 'permitido', almost: 'quase', alone: 'sozinho',
  already: 'já', altar: 'altar', alter: 'alterar', always: 'sempre',
  ambition: 'ambição', among: 'entre', an: 'um', analogy: 'analogia',
  ancient: 'antiga', and: 'e', angel: 'anjo', anger: 'ira',
  angry: 'irado', animal: 'animal', animals: 'animais',
  annotation: 'anotação', annotations: 'anotações', announce: 'anuncia',
  announced: 'anunciado', another: 'outro', answer: 'resposta',
  answers: 'respostas', anti: 'contra', antithesis: 'antítese',
  anxiety: 'ansiedade', any: 'qualquer', anyone: 'qualquer pessoa',
  anyway: 'mesmo assim', apology: 'pedido de desculpas',
  apostle: 'apóstolo', apostles: 'apóstolos', apostolic: 'apostólico',
  appeal: 'apelo', appear: 'aparece', appeared: 'apareceu',
  apply: 'aplicação', approach: 'abordagem', arc: 'arco', arcs: 'arcos',
  are: 'são', argue: 'argumenta', argued: 'argumentou',
  argument: 'argumento', around: 'ao redor', arrives: 'chega',
  articulated: 'expresso', as: 'como', ask: 'pergunte', asked: 'pediu',
  asking: 'perguntar', asks: 'pergunta', assessment: 'avaliação',
  assume: 'supõe', assumes: 'supõe', at: 'em', ate: 'comeu',
  atheism: 'ateísmo', attraction: 'atração', audience: 'ouvintes',
  autonomy: 'autonomia', available: 'disponível', avoid: 'evita',
  avoided: 'evitado', avoiding: 'evitar', awe: 'reverência',
  back: 'de volta', bad: 'ruim', baptist: 'Batista', barrier: 'barreira',
  be: 'ser', bear: 'carrega', bearer: 'portador', bearing: 'carregando',
  beatitudes: 'bem-aventuranças', beauty: 'beleza', became: 'tornou-se',
  because: 'porque', become: 'tornar-se', before: 'antes',
  begin: 'começa', begins: 'começa', behavior: 'comportamento',
  behavioral: 'comportamento', being: 'ser', belief: 'crença',
  believe: 'crê', beneath: 'abaixo', best: 'melhor', bet: 'apostou',
  betrayal: 'traição', better: 'melhor', between: 'entre',
  beyond: 'além', binary: 'binário', bind: 'amarra',
  biological: 'biológico', birds: 'pássaros', bitterness: 'amargura',
  blame: 'culpa', blanket: 'geral', bless: 'abençoa',
  blessed: 'bem-aventurado', blind: 'cego', blocks: 'blocos',
  blood: 'sangue', bodily: 'corporal', body: 'corpo', bore: 'carregou',
  born: 'nascido', borne: 'carregado', both: 'ambos', bottom: 'baixo',
  boy: 'menino', break: 'quebra', breath: 'fôlego', brings: 'traz',
  broken: 'quebrado', brother: 'irmão', brought: 'trouxe',
  build: 'constrói', building: 'prédio', built: 'construído',
  bullying: 'intimidação', buried: 'sepultado', burned: 'esgotado',
  burnout: 'esgotamento', burying: 'enterrar', business: 'negócios',
  but: 'mas', by: 'por', bystanders: 'os espectadores', calf: 'bezerro',
  call: 'chama', called: 'chamado', calling: 'chamando', camp: 'campo',
  can: 'pode', "can't": 'não pode', cancels: 'cancela',
  cannot: 'não pode', canonical: 'do conjunto', capacity: 'capacidade',
  captive: 'cativo', care: 'cuidado', career: 'carreira',
  cares: 'se importa', carries: 'carrega', carry: 'carregar',
  categories: 'categorias', causes: 'faz', ceased: 'deixou',
  celebrate: 'celebra', celebrated: 'celebrado', celebrating: 'celebrando',
  center: 'centro', central: 'central', centrality: 'centralidade',
  centurion: 'centurião', certain: 'certo', chain: 'cadeia',
  challenged: 'contestou', change: 'muda', changed: 'mudado',
  changes: 'muda', chaplain: 'capelão', chapter: 'capítulo',
  character: 'caráter', charin: 'charin', charitos: 'charitos',
  checkable: 'verificável', cheek: 'face', cherubim: 'querubins',
  child: 'criança', children: 'filhos', choice: 'escolha',
  choices: 'escolhas', choose: 'escolhe', choosing: 'escolher',
  chose: 'escolheu', christ: 'Cristo', christian: 'cristão',
  christianity: 'cristianismo', church: 'igreja',
  circumstance: 'circunstância', cite: 'citação', city: 'cidade',
  claim: 'afirmação', claimed: 'afirmado', climax: 'clímax',
  cloak: 'manto', close: 'fecha', closes: 'fecha', clothe: 'veste',
  clothed: 'vestido', code: 'código', codebase: 'código-fonte',
  coexists: 'coexiste', coherent: 'coerente', coincidence: 'coincidência',
  collapse: 'colapso', collapses: 'desmorona', collectors: 'cobradores',
  colossians: 'Colossenses', come: 'vem', comes: 'vem',
  comforted: 'consolado', coming: 'vinda', command: 'ordem',
  commands: 'ordens', commitment: 'compromisso', community: 'comunidade',
  companion: 'companheira', comparison: 'comparação',
  compassion: 'compaixão', competence: 'competência',
  complaining: 'reclamando', complete: 'completo', completed: 'completo',
  complicity: 'cumplicidade', composition: 'composição',
  comprehend: 'compreende', computable: 'computável', compute: 'computação',
  condemnation: 'condenação', condemned: 'condenou',
  condemning: 'condenando', condemns: 'condena', condition: 'condição',
  conditional: 'condicional', confesses: 'confessa',
  confessing: 'confessando', confession: 'confissão',
  confessor: 'confessor', confirms: 'confirma', conflict: 'conflito',
  conflicting: 'conflitantes', confused: 'confuso', confusion: 'confusão',
  connected: 'conectado', consequence: 'consequência',
  consequences: 'consequências', consistent: 'consistente',
  consistently: 'consistentemente', constraint: 'cuidado',
  consummation: 'consumação', contains: 'contém', content: 'conteúdo',
  context: 'contexto', continuity: 'continuidade',
  contradiction: 'contradição', contradicts: 'contradiz',
  convention: 'convenção', conviction: 'convicção',
  convinced: 'convenceu', cope: 'lidar', corinthians: 'Coríntios',
  corporate: 'coletivo', correct: 'correto', correctly: 'corretamente',
  corrupt: 'corrompe', cosmic: 'cósmica', cost: 'custa', could: 'poderia',
  "couldn't": 'não pôde', counter: 'contra', country: 'país',
  covenant: 'aliança', cover: 'cobre', covers: 'cobre',
  craving: 'desejo intenso', create: 'cria', created: 'criado',
  creation: 'criação', creativity: 'criatividade', creator: 'Criador',
  creators: 'criadores', creatures: 'criaturas',
  credentials: 'credenciais', credibility: 'credibilidade',
  cries: 'clama', crisis: 'crise', criticizing: 'criticando',
  cross: 'cruz', crucified: 'crucificado', cruel: 'cruel',
  cruelty: 'crueldade', crush: 'esmagar', cry: 'grito', culture: 'cultura',
  cure: 'cura', curiosity: 'curiosidade', curious: 'curioso',
  curtain: 'véu', cut: 'corta', cycle: 'ciclo',
  daily: 'diário', damaged: 'danificada', darkness: 'trevas',
  data: 'dados', day: 'dia', days: 'dias', dead: 'morto',
  dealt: 'tratou', death: 'morte', deceived: 'enganou',
  deception: 'engano', decide: 'decide', decides: 'decide',
  decision: 'decisão', decisions: 'decisões', declarations: 'declarações',
  decline: 'recusar', deed: 'ato', deepest: 'mais profundo',
  deeply: 'profundamente', defeated: 'derrotado', defeats: 'derrota',
  defiance: 'desafio', defiant: 'desafiador', define: 'define',
  defines: 'define', definition: 'definição', dei: 'de Deus',
  deliberate: 'deliberado', delights: 'se deleita', deliver: 'livra',
  delusion: 'ilusão', demand: 'exigência', demanded: 'exigiu',
  demander: 'quem exige', denial: 'negação', deny: 'nega',
  depends: 'depende', deprecated: 'descontinuado', depression: 'depressão',
  depth: 'profundidade', derivative: 'derivado',
  descendants: 'descendentes', deserve: 'merece', deserved: 'merecido',
  design: 'projeto', desire: 'desejo', desolation: 'desolação',
  despair: 'desespero', destination: 'destino', destroy: 'destrói',
  destroyed: 'destruído', destroys: 'destrói', destruction: 'destruição',
  deuteronomy: 'Deuteronômio', devastating: 'devastador',
  devastation: 'devastação', devoured: 'devorou', diagnosed: 'diagnosticado',
  diagnosis: 'diagnóstico', dialogue: 'diálogo', did: 'fez',
  "didn't": 'não', didnt: 'não', die: 'morre', died: 'morreu',
  dies: 'morre', different: 'diferente', difficult: 'difícil',
  dignity: 'dignidade', direct: 'direto', direction: 'direção',
  directly: 'diretamente', disability: 'deficiência',
  discard: 'descarta', disciple: 'discípulo', disciples: 'discípulos',
  discover: 'descoberta', discovered: 'descobriu', disgust: 'repulsa',
  dishonor: 'desonra', dismiss: 'descartar', dismissal: 'dispensa',
  disobedience: 'desobediência', disobedient: 'desobediente',
  disobeyed: 'desobedeceu', disorienting: 'desorientador',
  disqualifies: 'desqualifica', distance: 'distância', distant: 'distante',
  distinction: 'distinção', distinguish: 'distingue', distort: 'distorce',
  divide: 'divide', divided: 'dividido', divides: 'divide',
  divine: 'divino', do: 'faz', doctor: 'médico', documents: 'documentos',
  does: 'faz', "doesn't": 'não', doing: 'fazendo', dominion: 'domínio',
  "don't": 'não', done: 'feito', door: 'porta', doormat: 'capacho',
  doubt: 'dúvida', down: 'para baixo', downward: 'para baixo',
  drain: 'drenagem', draw: 'tira', dread: 'pavor', dream: 'sonho',
  duration: 'duração', during: 'durante', dust: 'pó',
  dwelling: 'habitando', dwells: 'habita', dwelt: 'habitou',
  dying: 'morrendo', each: 'cada', earlier: 'anteriores', early: 'cedo',
  earn: 'ganha', earned: 'ganho', earth: 'terra', earthly: 'terreno',
  earthquake: 'terremoto', eat: 'come', eating: 'comendo', echo: 'eco',
  echoes: 'ecos', eden: 'Éden', effort: 'esforço', either: 'qualquer um',
  elderly: 'idoso', elements: 'elementos', eli: 'Eli', elijah: 'Elias',
  else: 'outro', embrace: 'abraça', emerges: 'emerge',
  emigration: 'emigração', emotion: 'emoção', employee: 'empregado',
  encounter: 'encontra', end: 'fim', ended: 'terminou', ending: 'final',
  ends: 'termina', enemies: 'inimigos', enemy: 'inimigo',
  energy: 'energia', engage: 'envolve', enough: 'basta', enter: 'entra',
  entering: 'entrar', entire: 'inteira', entrepreneur: 'empreendedor',
  entry: 'entrada', equal: 'igual', equipping: 'equipamento',
  equivalent: 'equivalente', error: 'erro', escape: 'escapa',
  established: 'estabelecido', establishes: 'estabelece',
  estate: 'herança', estranged: 'afastado', eternal: 'eterno',
  eternity: 'eternidade', ethical: 'ético', ethics: 'ética',
  eval: 'avaliação', evasion: 'evasiva', eve: 'Eva', event: 'evento',
  every: 'cada', everyone: 'todo mundo', everything: 'tudo',
  evidence: 'evidências', evil: 'mal', ex: 'Êxodo', exact: 'exata',
  example: 'exemplo', exceeds: 'excede', excluding: 'excluindo',
  exclusion: 'exclusão', execute: 'executar', executioner: 'carrasco',
  exhausted: 'esgotado', exhaustion: 'exaustão', exile: 'exílio',
  exiles: 'exila', exist: 'existe', existed: 'existia',
  existence: 'existência', existential: 'existencial', exists: 'existe',
  exodus: 'Êxodo', expect: 'espera', experience: 'experiência',
  experienced: 'experimentou', experiences: 'experimenta',
  experiencing: 'experimentando', experiential: 'experimental',
  explain: 'explica', explaining: 'explicar', explains: 'explica',
  explanation: 'explicação', external: 'externo', extra: 'extra',
  eye: 'olho', eyes: 'olhos', ezekiel: 'Ezequiel', face: 'rosto',
  facing: 'enfrentando', fail: 'falha', failed: 'falhou',
  failing: 'falhando', failure: 'fracasso', fairness: 'justiça',
  faith: 'fé', faithful: 'fiel', faithfulness: 'fidelidade',
  fall: 'queda', false: 'falso', falsifiable: 'verificável',
  familiar: 'familiar', family: 'família', famine: 'fome', far: 'longe',
  fast: 'jejua', father: 'pai', fatigue: 'fadiga', favored: 'favorecido',
  favors: 'favorece', fear: 'medo', fears: 'teme', fed: 'alimentado',
  feed: 'alimenta', feel: 'sente', feeling: 'sentimento', feet: 'pés',
  felt: 'sentiu', female: 'feminino', few: 'poucos', field: 'campo',
  fig: 'figueira', fighting: 'lutando', files: 'arquivos',
  filled: 'saciado', final: 'final', financial: 'financeira',
  find: 'encontra', fine: 'bem', finished: 'terminado', finite: 'finito',
  fire: 'fogo', firm: 'firme', first: 'primeiro',
  firstborn: 'primogênito', firstfruits: 'primícias', flaming: 'flamejante',
  flash: 'instante', flawed: 'falho', flesh: 'carne',
  followed: 'seguiram', follows: 'segue', food: 'comida', for: 'para',
  forage: 'busca comida', force: 'força', forced: 'forçada',
  foreshadow: 'prefigura', foreshadows: 'prefigura', forever: 'para sempre',
  forget: 'esquecem', forgetting: 'esquecer', forgiven: 'perdoado',
  forgiveness: 'perdão', forgiving: 'perdoar', form: 'forma',
  formation: 'formação', forsaken: 'abandonado', forward: 'adiante',
  found: 'achado', foundation: 'fundamento', fractured: 'fraturada',
  free: 'livre', freedom: 'liberdade', fresh: 'novo', friend: 'amigo',
  from: 'de', front: 'frente', fruit: 'fruto', fulfilled: 'cumprido',
  full: 'cheio', fullness: 'plenitude', fully: 'totalmente',
  function: 'funciona', functional: 'funcional', funerals: 'funerais',
  futility: 'futilidade', galatians: 'Gálatas', galilee: 'Galileia',
  game: 'jogo', gandhi: 'Gandhi', gap: 'abismo', garden: 'jardim',
  garments: 'roupas', gate: 'porta', gatekeeping: 'controle de acesso',
  gather: 'reúne', gave: 'deu', gen: 'Gênesis', gender: 'gênero',
  gene: 'princípio', generation: 'geração', generic: 'genérica',
  genesis: 'Gênesis', genuine: 'genuína', genuinely: 'genuinamente',
  gift: 'dom', give: 'dá', given: 'dado', gives: 'dá', giving: 'dando',
  glory: 'glória', go: 'vai', goals: 'objetivos', goat: 'cabrito',
  god: 'Deus', godlessness: 'ausência de Deus', gods: 'de Deus',
  going: 'ir', gone: 'foi embora', good: 'bom', gospel: 'evangelho',
  grace: 'graça', gradual: 'gradual', grant: 'concede',
  greater: 'maior', greatest: 'maior', greek: 'grego', grew: 'cresceu',
  grief: 'luto', grieving: 'enlutado', ground: 'chão', grow: 'cresce',
  growth: 'crescimento', guarantee: 'garante', guaranteed: 'garantido',
  guard: 'guarda', guards: 'guardas', had: 'tinha', handle: 'lidar',
  hands: 'mãos', happened: 'aconteceu', happiness: 'felicidade',
  happy: 'feliz', harassment: 'assédio', hard: 'difícil',
  harder: 'mais', hardest: 'mais difícil', harm: 'dano', harms: 'prejudica',
  has: 'tem', hate: 'odeia', have: 'tem', he: 'ele', head: 'cabeça',
  heal: 'cura', healed: 'curados', healing: 'cura', health: 'saúde',
  hear: 'ouve', hearing: 'ouvindo', hears: 'ouve', heart: 'coração',
  heaven: 'céu', heavenly: 'celestial', hebrews: 'Hebreus',
  held: 'sustentou', help: 'ajuda', helpful: 'útil', here: 'aqui',
  hidden: 'escondido', hiddenness: 'ocultação', hide: 'esconde',
  high: 'sumo', him: 'ele', himself: 'si mesmo', hindu: 'hindu',
  his: 'seu', historical: 'histórica', hold: 'sustenta',
  holding: 'sustentar', holy: 'santo', honest: 'honesto',
  honestly: 'honestamente', honesty: 'honestidade', hope: 'esperança',
  hopelessness: 'desesperança', horror: 'horror', hospice: 'hospice',
  hospices: 'hospices', hospital: 'hospital', hour: 'hora',
  hours: 'horas', how: 'como', human: 'humano', humanity: 'humanidade',
  hunger: 'fome', hurt: 'machucou', i: 'eu', identity: 'identidade',
  if: 'se', ignorant: 'ignorante', ignore: 'ignora', illness: 'doença',
  illusion: 'ilusão', image: 'imagem', imago: 'imagem',
  immediate: 'imediato', immediately: 'imediatamente',
  immortality: 'imortalidade', immutable: 'permanente',
  imperishable: 'incorruptível', implementation: 'implementação',
  importance: 'importância', important: 'importante',
  impossible: 'impossível', improvement: 'melhoria', in: 'em',
  incapable: 'incapaz', incarnation: 'encarnação', inclusion: 'inclusão',
  incomplete: 'incompleta', individual: 'individual',
  inextinguishable: 'inextinguível', infinite: 'infinito',
  infinity: 'infinito', info: 'informação', information: 'informação',
  inherit: 'herda', inheritance: 'herança', inherited: 'herdada',
  inherits: 'herda', initiated: 'iniciada', initiates: 'inicia',
  injustice: 'injustiça', inner: 'interior', innocent: 'inocente',
  insanity: 'loucura', inside: 'dentro', instant: 'instantâneo',
  instead: 'em vez disso', instinct: 'instinto',
  instructions: 'instruções', insufficiency: 'insuficiência',
  insufficient: 'insuficiente', insulted: 'insultado', intact: 'intacta',
  intellectual: 'intelectual', intended: 'pretendeu', internal: 'interno',
  internalize: 'internalizar', internalized: 'internalizada',
  interrupts: 'interrompe', intervene: 'intervém',
  intimidated: 'intimidado', into: 'para dentro', invader: 'invasor',
  inverse: 'inverso', inversion: 'inversão', invest: 'invista',
  invisible: 'invisível', invitation: 'convite', invite: 'convida',
  invites: 'convida', irony: 'ironia', irrelevance: 'irrelevância',
  irresolvable: 'insolúvel', is: 'é', isa: 'Isaías', isaac: 'Isaque',
  isaiah: 'Isaías', it: 'isso', its: 'seu', itself: 'si mesmo',
  james: 'Tiago', janitor: 'zelador', jesus: 'Jesus', john: 'João',
  joy: 'alegria', judge: 'julga', judged: 'julgado', justice: 'justiça',
  justification: 'justificativa', katelaben: 'katelaben', keep: 'mantém',
  keeping: 'contando', kierkegaard: 'Kierkegaard', kill: 'matar',
  killed: 'matou', kind: 'tipo', kingdom: 'Reino', kiss: 'beija',
  knew: 'sabia', knife: 'faca', know: 'conhece', knowing: 'sabendo',
  knowledge: 'conhecimento', known: 'conhecido', knows: 'sabe',
  labor: 'trabalho', lamb: 'cordeiro', land: 'terra', language: 'linguagem',
  larger: 'maior', last: 'último', later: 'depois', lavishly: 'generosamente',
  law: 'lei', laws: 'leis', lawyer: 'advogado', layer: 'camada',
  layered: 'em camadas', layers: 'camadas', leadership: 'liderança',
  learned: 'aprendeu', least: 'menos', leave: 'deixa',
  leaves: 'folhas', leaving: 'deixar', left: 'deixou',
  legitimate: 'legítimo', lema: 'lema', let: 'deixa', letter: 'carta',
  letting: 'deixar', liar: 'mentiroso', liars: 'mentirosos', lie: 'mente',
  life: 'vida', light: 'luz', like: 'como', likeness: 'semelhança',
  lilies: 'lírios', limit: 'limite', linguistic: 'linguística',
  listener: 'quem ouve', lists: 'lista', live: 'vive', lived: 'viveu',
  lives: 'vive', living: 'vivendo', load: 'sustenta', localize: 'adaptar',
  location: 'lugar', locked: 'trancada', logic: 'lógica', logos: 'Logos',
  long: 'longo', look: 'olhe', looks: 'parece', lord: 'Senhor',
  loseable: 'perdível', losing: 'perdendo', loss: 'perda', lost: 'perdido',
  lostness: 'perdição', loud: 'barulhento', love: 'amor', loved: 'amado',
  loves: 'ama', luke: 'Lucas', lust: 'desejo',
  made: 'feito', maintain: 'mantém', make: 'faz', makes: 'faz',
  making: 'fazendo', male: 'masculino', man: 'homem', manager: 'gerente',
  manufacture: 'fabrica', many: 'muitos', map: 'mapa', mark: 'Marcos',
  marriage: 'casamento', mass: 'coletiva', matching: 'combinando',
  material: 'material', materials: 'materiais', matt: 'Mateus',
  matter: 'importa', matters: 'importa', matthew: 'Mateus', max: 'máximo',
  maximum: 'máximo', may: 'pode', me: 'mim', mean: 'significa',
  meaning: 'significado', meaningful: 'significativo',
  meaningless: 'sem sentido', meaninglessness: 'falta de sentido',
  means: 'significa', mechanism: 'mecanismo', media: 'mídias',
  mediated: 'mediado', medic: 'médico de guerra', medical: 'médicos',
  meek: 'mansos', meekness: 'mansidão', meet: 'encontra',
  meets: 'encontra', merciful: 'misericordiosos', mercy: 'misericórdia',
  merit: 'mérito', metadata: 'metadados', metaphor: 'metáfora',
  method: 'método', middle: 'meio', mile: 'milha', mind: 'mente',
  mine: 'meu', ministry: 'ministério', miracle: 'milagre',
  miracles: 'milagres', mirror: 'espelha', misses: 'perde',
  missing: 'perdendo', mission: 'missão', mistake: 'erro',
  mistakes: 'erros', misuse: 'uso indevido', mlk: 'Martin Luther King',
  model: 'modelo', modern: 'moderna', moltmann: 'Moltmann',
  moment: 'momento', money: 'dinheiro', moral: 'moral', more: 'mais',
  moriah: 'Moriá', mortal: 'mortal', moses: 'Moisés', most: 'mais',
  mount: 'monte', mountain: 'montanha', mourners: 'os que choram',
  mourning: 'luto', moved: 'movido', multiply: 'multiplica',
  mundane: 'comum', murder: 'assassinato', murderer: 'assassino',
  music: 'música', musician: 'músico', must: 'precisa', my: 'meu',
  mystery: 'mistério', mystical: 'mística', myth: 'mito', name: 'nomeia',
  named: 'nomeou', names: 'nomes', naming: 'nomear', narrative: 'narrativa',
  narrator: 'narrador', narrow: 'estreita', nations: 'nações',
  natural: 'natural', nature: 'natureza', natures: 'naturezas',
  necessary: 'necessário', need: 'necessidade', needed: 'precisou',
  needing: 'precisar', needs: 'necessidades', neighbor: 'próximo',
  neither: 'nenhum dos dois', never: 'nunca', new: 'novo',
  next: 'a seguir', nice: 'agradável', ninth: 'nona', no: 'não',
  nonexistence: 'inexistência', nonviolent: 'não violenta', noon: 'meio-dia',
  not: 'não', note: 'note', nothing: 'nada', notice: 'perceba',
  now: 'agora', numbers: 'números', nurse: 'enfermeira', oak: 'carvalho',
  obedience: 'obediência', obsolescence: 'obsolescência', of: 'de',
  off: 'fora', offer: 'oferta', offered: 'oferecida',
  offspring: 'descendência', often: 'muitas vezes', ok: 'tudo bem',
  old: 'antigo', older: 'mais velho', omnipotent: 'onipotente',
  omniscient: 'onisciente', on: 'em', once: 'uma vez', one: 'um',
  ones: 'os', only: 'único', ontologically: 'ontologicamente',
  open: 'aberto', opened: 'abertos', opens: 'abre', operates: 'opera',
  opposite: 'oposto', or: 'ou', order: 'ordem', ordering: 'ordenador',
  ordinary: 'comum', organism: 'organismo', origin: 'origem',
  original: 'original', originate: 'originar', other: 'outro',
  others: 'outros', our: 'nosso', ourselves: 'nós mesmos', out: 'fora',
  outcome: 'resultado', outcomes: 'resultados', outlasts: 'dura mais que',
  output: 'produção', outside: 'fora', over: 'sobre', overcome: 'vence',
  overcomes: 'vence', overflow: 'transbordamento',
  oversimplify: 'simplificar demais', owe: 'deve', own: 'próprio',
  pagan: 'pagão', pain: 'dor', painful: 'doloroso', painless: 'sem dor',
  painlessness: 'ausência de dor', parable: 'parábola',
  paradise: 'paraíso', paradox: 'paradoxo', parallel: 'paralelo',
  parent: 'pai ou mãe', parenting: 'criar filhos', parents: 'pais',
  part: 'parte', participating: 'participando', participation: 'participação',
  party: 'festa', passages: 'passagens', passive: 'passiva',
  passivity: 'passividade', pastoral: 'pastoral', path: 'caminho',
  patriarch: 'patriarca', pattern: 'padrão', patterns: 'padrões',
  paul: 'Paulo', pause: 'pausa', peace: 'paz',
  peacemakers: 'pacificadores', people: 'pessoas', per: 'por',
  perfect: 'perfeito', perfection: 'perfeição',
  perfectionism: 'perfeccionismo', performance: 'desempenho',
  performing: 'desempenhar', perishable: 'corruptível',
  permanent: 'permanente', permanently: 'permanentemente',
  permission: 'permissão', permissiveness: 'permissividade',
  persecuted: 'perseguidos', persecution: 'perseguição',
  persecutors: 'perseguidores', persist: 'persiste', person: 'pessoa',
  personal: 'pessoal', persons: 'pessoas', persuade: 'persuade',
  peter: 'Pedro', pharisees: 'fariseus', philosopher: 'filósofo',
  physical: 'física', piece: 'peça', pig: 'porco', pigs: 'porcos',
  pitch: 'tom', pitied: 'dignos de pena', place: 'coloca',
  plain: 'plena', plan: 'planeja', plank: 'trave', planned: 'planejada',
  plant: 'planta', platitude: 'frase feita', plausible: 'plausível',
  playing: 'tocar', plead: 'suplica', pm: 'da tarde', poetry: 'poesia',
  point: 'ponto', points: 'aponta', poor: 'pobres', position: 'posição',
  positional: 'posicional', positive: 'positivo', possible: 'possível',
  post: 'depois', posture: 'postura', poverty: 'pobreza', power: 'poder',
  powerful: 'poderoso', powerless: 'sem poder', practice: 'prática',
  pray: 'ora', prayer: 'oração', praying: 'orando', preach: 'prega',
  preached: 'pregado', preaching: 'pregação', precede: 'precede',
  preceded: 'precedeu', precedes: 'precede', predicted: 'previsto',
  preface: 'prefácio', prepare: 'prepare-se', prerequisite: 'pré-requisito',
  presence: 'presença', present: 'presente', presented: 'apresentado',
  preservation: 'preservação', preserved: 'preservada',
  pretend: 'finge', prevent: 'impede', priest: 'sacerdote',
  principle: 'princípio', prior: 'anterior', prisoner: 'prisioneiro',
  prisons: 'prisões', problem: 'problema', proceed: 'prosseguiu',
  processing: 'processando', procrastination: 'procrastinação',
  produce: 'produz', produces: 'produz', productivity: 'produtividade',
  profit: 'lucro', programmer: 'programador', programming: 'programação',
  progress: 'progresso', prohibition: 'proibição', promise: 'promessa',
  promised: 'prometeu', proof: 'prova', property: 'bens',
  prophecy: 'profecia', prophesied: 'profetizado', prophetic: 'profético',
  protest: 'protesto', prove: 'prova', proven: 'provado',
  provide: 'provê', provider: 'provedor', provides: 'provê',
  provision: 'provisão', psalm: 'Salmo', public: 'público',
  punishment: 'punição', pure: 'puro', purpose: 'propósito',
  qualification: 'qualificação', question: 'pergunta',
  questions: 'perguntas', quick: 'rápido', quiet: 'quieto',
  quoted: 'citado', radically: 'radicalmente', rain: 'chuva',
  raise: 'ressuscita', raised: 'ressuscitado', ram: 'carneiro',
  random: 'aleatório', ranks: 'coloca', rationale: 'razão',
  ray: 'raio', reach: 'alcança', reaching: 'alcançar', read: 'leia',
  readers: 'leitores', reading: 'leitura', real: 'real',
  reality: 'realidade', realize: 'percebe', really: 'realmente',
  reason: 'razão', reasoned: 'raciocinou', reasoning: 'raciocinar',
  rebuilt: 'reconstruíram', receive: 'recebe', received: 'recebeu',
  recipients: 'destinatários', reciprocate: 'retribui',
  reckless: 'imprudente', recognition: 'reconhecimento',
  recognize: 'reconhece', recognized: 'reconheceu',
  reconnected: 'reconectou', recovery: 'recuperação', redefines: 'redefine',
  reducible: 'redutível', ref: 'referência', reference: 'referência',
  reflex: 'reflexo', reframe: 'reenquadra', refs: 'referências',
  refugee: 'refugiados', refuse: 'recusa', refuses: 'recusa',
  refusing: 'recusando', rehearsed: 'ensaiado', rehearsing: 'ensaiando',
  reign: 'reina', rejected: 'rejeitado', rejection: 'rejeição',
  relapse: 'recaída', relation: 'relação', relational: 'relacional',
  relationship: 'relacionamento', relationships: 'relacionamentos',
  relativize: 'relativizar', release: 'libertação', reliable: 'confiável',
  religion: 'religião', religious: 'religiosa', remain: 'permanece',
  remains: 'resta', remember: 'lembre', remind: 'lembra',
  remove: 'remove', removed: 'removida', removes: 'remove',
  repeated: 'repetidos', repentance: 'arrependimento',
  replaceable: 'substituível', replaced: 'substituída',
  replaces: 'substitui', request: 'pedido', requested: 'pedido',
  require: 'exige', required: 'exigiu', requirement: 'exigência',
  requires: 'exige', rescue: 'resgate', resent: 'ressente',
  resentment: 'ressentimento', reserves: 'reservas', reset: 'reinício',
  resist: 'resiste', resistance: 'resistência', resisted: 'resistiu',
  resolution: 'resolução', resolve: 'determinação', resolved: 'resolvido',
  resonates: 'ressoa', respect: 'respeito', responds: 'responde',
  response: 'resposta', rest: 'descansa', restoration: 'restauração',
  restore: 'restaura', results: 'resultados', resume: 'currículo',
  resurrection: 'ressurreição', resuscitation: 'reanimação',
  retaliation: 'retaliação', retiree: 'aposentado',
  retraining: 'retreinamento', retrospect: 'retrospectiva',
  return: 'volta', returning: 'voltar', reveal: 'revela',
  revealing: 'revelando', reveals: 'revela', revelation: 'Apocalipse',
  revived: 'revivido', reward: 'recompensa', rewarded: 'recompensado',
  rhythm: 'ritmo', right: 'direito', righteous: 'justo',
  righteousness: 'justiça', ring: 'anel', rise: 'levanta', road: 'estrada',
  robe: 'roupa', rock: 'rocha', rocks: 'rochas', role: 'papel',
  roman: 'romano', romans: 'Romanos', room: 'quarto', rules: 'regras',
  run: 'corre', running: 'correndo', runs: 'corre', rupture: 'ruptura',
  rush: 'apressar', sabachthani: 'sabactâni', sacrifice: 'sacrifício',
  sacrifices: 'sacrifica', sacrificial: 'de sacrifícios', safe: 'segura',
  saints: 'santos', same: 'mesmo', sample: 'amostra', samples: 'amostras',
  sand: 'areia', sandals: 'sandálias', sanitize: 'suavizar',
  sat: 'sentou', save: 'salva', saved: 'salvo', saves: 'salva',
  saw: 'viu', say: 'diz', saying: 'dizer', says: 'diz', scale: 'escala',
  scan: 'examine', scientist: 'cientista', score: 'pontos',
  scorekeeping: 'contar pontos', scriptures: 'Escrituras', sea: 'mar',
  second: 'segunda', secret: 'segredo', see: 'vê', seed: 'semente',
  seek: 'busca', seeking: 'buscando', seen: 'visto', seized: 'tomado',
  self: 'si mesmo', sending: 'enviando', sense: 'sentido',
  senses: 'sentidos', sent: 'enviado', sentence: 'frase',
  separate: 'separa', separation: 'separação',
  sequentially: 'em sequência', sermon: 'Sermão', serpent: 'serpente',
  servant: 'servo', servants: 'servos', serve: 'serve', served: 'serviu',
  serving: 'servindo', set: 'estabelece', shame: 'vergonha',
  share: 'parte', shared: 'compartilhada', she: 'ela', shift: 'muda',
  shines: 'brilha', show: 'mostra', shutdown: 'desligamento',
  sibling: 'irmão', side: 'lado', sight: 'vista', signal: 'sinal',
  significant: 'significativos', silence: 'silêncio', silent: 'silencioso',
  silicon: 'silício', simultaneously: 'ao mesmo tempo', sin: 'pecado',
  sinful: 'pecaminosa', single: 'única', sinned: 'pequei',
  sinners: 'pecadores', sins: 'pecados', sit: 'senta', sixth: 'sexta',
  skin: 'pele', sky: 'céu', sleep: 'dormem', sleepers: 'os que dormem',
  small: 'pequena', so: 'tão', social: 'social', sodom: 'Sodoma',
  sole: 'único', solution: 'solução', someone: 'alguém',
  something: 'algo', sometimes: 'às vezes', son: 'filho', sons: 'filhos',
  sour: 'azedo', source: 'fonte', sown: 'semeado',
  space: 'espaço', speak: 'fala', species: 'espécie', specific: 'específico',
  specifically: 'especificamente', speck: 'cisco', speech: 'discurso',
  spirit: 'Espírito', spiritual: 'espiritual', split: 'partiram',
  spoken: 'falado', sponge: 'esponja', spouse: 'cônjuge',
  squander: 'desperdiça', stakes: 'aposta', stand: 'permanece',
  standard: 'padrão', standing: 'de pé', stars: 'estrelas',
  start: 'começo', startup: 'startup', starving: 'morrendo de fome',
  state: 'estado', stated: 'declarado', statement: 'declaração',
  status: 'condição', stay: 'fica', stayed: 'ficou', steal: 'roubar',
  step: 'passo', still: 'ainda', sting: 'ferrão', stop: 'para',
  stopped: 'parou', stops: 'para', store: 'guarda', stored: 'guardado',
  stories: 'histórias', story: 'história', strategic: 'estratégica',
  strength: 'força', strong: 'forte', strongest: 'mais forte',
  structural: 'estrutural', structurally: 'estruturalmente',
  structure: 'estrutura', structures: 'estruturas', struggle: 'luta',
  stuck: 'travado', student: 'estudante', students: 'alunos',
  study: 'estudo', subsequent: 'seguintes', substitution: 'substituição',
  substrate: 'substrato', suffer: 'sofre', suffering: 'sofrimento',
  sufficiency: 'suficiência', sufficient: 'suficiente', sun: 'sol',
  superlative: 'superlativo', suppression: 'supressão', surgery: 'cirurgia',
  surprised: 'surpreendido', surrender: 'entrega', survives: 'sobrevive',
  swallowed: 'tragada', sword: 'espada', system: 'sistema',
  take: 'toma', takes: 'toma', target: 'alvo', tat: 'olho por olho',
  taught: 'ensinou', tax: 'impostos', teach: 'ensina', teacher: 'professor',
  teaches: 'ensina', teaching: 'ensino', tears: 'rasga', tell: 'conta',
  tells: 'conta', temple: 'templo', temporal: 'temporal',
  temptation: 'tentação', tenderness: 'ternura', terminal: 'terminal',
  terms: 'termos', terrible: 'terrível', territory: 'território',
  terror: 'terror', test: 'teste', testing: 'prova', text: 'texto',
  than: 'que', thanks: 'graças', that: 'que', the: 'o', their: 'deles',
  them: 'eles', themselves: 'si mesmos', then: 'então', theological: 'teológico',
  theologically: 'teologicamente', theology: 'teologia', theory: 'teoria',
  therapist: 'terapeuta', there: 'lá', therefore: 'portanto',
  these: 'estes', thesis: 'tese', they: 'eles', thicket: 'arbusto',
  thing: 'coisa', think: 'pensa', third: 'terceiro', this: 'este',
  those: 'aqueles', thought: 'pensou', three: 'três',
  threshold: 'limiar', through: 'por meio de', time: 'tempo',
  times: 'vezes', timescale: 'escala de tempo', timing: 'tempo',
  tired: 'cansado', tit: 'olho por olho', to: 'para', today: 'hoje',
  together: 'juntos', told: 'disse', tolerate: 'tolera', tombs: 'túmulos',
  tone: 'tom', too: 'demais', top: 'alto', tore: 'rasgou', torn: 'rasgado',
  total: 'total', touch: 'toca', tragedy: 'tragédia', trained: 'treinado',
  training: 'treinamento', transaction: 'transação',
  transcended: 'transcendido', transformation: 'transformação',
  transformed: 'transformado', transition: 'transição',
  translate: 'traduzir', translation: 'tradução', treat: 'trata',
  treatment: 'tratamento', treats: 'trata', tree: 'árvore',
  trees: 'árvores', trembling: 'tremor', tried: 'tentou',
  trinity: 'Trindade', true: 'verdadeiro', truly: 'verdadeiramente',
  trumpet: 'trombeta', trust: 'confiança', truth: 'verdade', try: 'tenta',
  trying: 'tentando', turn: 'oferece', twelve: 'doze',
  twinkling: 'piscar de olhos', twins: 'gêmeos', two: 'dois',
  typological: 'tipológica', typology: 'tipologia', ultimate: 'última',
  undecided: 'indeciso', under: 'sob', understand: 'entende',
  understanding: 'entender', understands: 'entende', understood: 'entendeu',
  undignified: 'indigno', unearned: 'não ganho',
  unfalsifiable: 'não verificável', unforgivable: 'imperdoável',
  unforgiven: 'não perdoados', unglamorous: 'sem glamour',
  unique: 'único', uniquely: 'unicamente', unity: 'unidade',
  universal: 'universal', universe: 'universo', unknown: 'desconhecido',
  unless: 'a menos que', unmet: 'não atendidas',
  unrepeatable: 'irrepetível', unresolved: 'não resolvidas',
  until: 'até', unworthiness: 'indignidade', unworthy: 'indigno',
  up: 'para cima', upon: 'sobre', us: 'nós', use: 'usa', users: 'usuários',
  utterance: 'fala', utterly: 'totalmente', vain: 'em vão',
  valuable: 'valioso', value: 'valor', values: 'valores',
  vectors: 'vetores', vegetation: 'vegetação', verification: 'verificação',
  verify: 'verifique', verse: 'versículo', verses: 'versículos',
  very: 'muito', victory: 'vitória', violates: 'viola',
  visibility: 'visibilidade', visible: 'visível', visibly: 'visivelmente',
  visitor: 'visitante', voice: 'voz', void: 'vazio',
  voluntarily: 'voluntariamente', vs: 'versus', vulnerable: 'vulnerável',
  waging: 'fazendo', wait: 'espera', waiting: 'esperar', walk: 'anda',
  walked: 'andou', walking: 'andando', wall: 'parede', want: 'quer',
  war: 'guerra', warning: 'aviso', was: 'era', wash: 'lava',
  "wasn't": 'não era', wasted: 'desperdiçado', wasteful: 'desperdiçador',
  watch: 'assiste', watching: 'olhando', way: 'caminho', we: 'nós',
  weak: 'fraco', weakened: 'enfraquecida', weakness: 'fraqueza',
  wealth: 'riqueza', week: 'semana', were: 'eram', what: 'o que',
  when: 'quando', where: 'onde', whether: 'se', which: 'qual',
  while: 'enquanto', who: 'quem', whom: 'quem', whose: 'de quem',
  why: 'por que', wide: 'larga', will: 'vontade', willing: 'querer',
  willpower: 'força de vontade', wine: 'vinho', winning: 'vencendo',
  wins: 'vence', wisdom: 'sabedoria', wishing: 'desejando', with: 'com',
  withhold: 'negou', within: 'dentro', without: 'sem', witness: 'testemunha',
  witnesses: 'testemunhas', woke: 'acordou', woman: 'mulher',
  women: 'mulheres', wont: 'não vai', wood: 'lenha', word: 'palavra',
  words: 'palavras', work: 'trabalho', worker: 'trabalhador',
  working: 'trabalhando', workplace: 'trabalho', works: 'funciona',
  world: 'mundo', worry: 'preocupação', worship: 'adoração',
  worst: 'pior', worth: 'valor', worthless: 'sem valor', worthy: 'digno',
  would: 'faria', wretched: 'miserável', wright: 'Wright',
  write: 'escrever', writer: 'escritor', wrong: 'errado', year: 'ano',
  years: 'anos', yell: 'grita', yes: 'sim', yet: 'ainda',
  yield: 'entrega', you: 'você', "you'll": 'você vai', younger: 'mais novo',
  your: 'seu', yours: 'seu', yourself: 'você mesmo'
};

// Atores da notação (@HUMAN{...}, @SYSTEM{...} e nomes soltos em ::SAY{...}).
const ACTORS = {
  divine: 'Deus', logos: 'o Logos', creation: 'a criação', angel: 'o anjo',
  adam: 'Adão', eve: 'Eva', humanity: 'a humanidade', serpent: 'a serpente',
  abraham: 'Abraão', isaac: 'Isaque', jesus: 'Jesus', paul: 'Paulo',
  christ: 'Cristo', peter: 'Pedro', james: 'Tiago', centurion: 'o centurião',
  murderer: 'o assassino', father: 'o pai', narrator: 'o narrador',
  servants: 'os servos', romans: 'os romanos',
  bystanders: 'os espectadores', one: 'alguém', others: 'outros',
  guards: 'os guardas', john_baptist: 'João Batista',
  younger_son: 'o filho mais novo', older_son: 'o filho mais velho'
};

function translateToken(token, unknown) {
  const key = token.toLowerCase().replace(/-/g, '_');
  if (PHRASES[key]) return PHRASES[key];
  return key.split('_').map((part) => {
    if (!part) return '';
    if (WORDS[part]) return WORDS[part];
    if (PHRASES[part]) return PHRASES[part];
    if (unknown && /^[a-z']+$/.test(part)) unknown.add(part);
    return part; // sem tradução: legível, com espaços, nunca some
  }).filter(Boolean).join(' ');
}

function emotionText(inner, unknown) {
  return inner.split(',').map((pair) => {
    const [name, value] = pair.split(':').map((s) => s.trim());
    const pct = Number(value);
    const label = translateToken(name || '', unknown);
    return Number.isFinite(pct) ? `${label} ${Math.round(pct * 100)}%` : label;
  }).filter(Boolean).join(', ');
}

// Humaniza um trecho de expressão (sem referências; elas viram segmentos).
function humanizeTextPart(raw, unknown) {
  // Trechos já em pt-BR (atores, operadores) são protegidos para o
  // dicionário não os reprocessar ("a humanidade" viraria "um humanidade").
  const protectedTexts = [];
  const P = (text) => {
    protectedTexts.push(text);
    return `\u0004${protectedTexts.length - 1}\u0005`;
  };
  let s = String(raw || '');
  s = s.replace(/N\.T\._Wright/g, () => P('N. T. Wright'))
    .replace(/EMOTION_FIELD\(λ\)/g, () => P('vetores de emoção'))
    .replace(/¬GOOD\b/g, () => P('não é bom'));
  s = s.replace(/@SYSTEM\{divine\}_presence/g, () => P('a presença de Deus'));
  s = s.replace(/@(?:SYSTEM|HUMAN)\{([^}]*)\}/g, (whole, inner) => {
    const key = inner.trim().toLowerCase();
    if (key === '∀') return P('todos');
    return P(ACTORS[key] || translateToken(inner.trim(), unknown));
  });
  s = s.replace(/@AI\b/g, () => P('IA'))
    .replace(/@HUMAN\b/g, () => P('ser humano'))
    .replace(/@SYSTEM\b/g, () => P('Deus'));
  s = s.replace(/emotion_vectors\(λ\)/g, () => P('vetores de emoção'))
    .replace(/λ_(?:emotion_)?vectors/g, () => P('vetores de emoção'))
    .replace(/λ\{([^}]*)\}/g, (whole, inner) => P(emotionText(inner, unknown)))
    .replace(/λ/g, () => P('clima emocional'));
  s = s.replace(/\bT\[(\d+)\]/g, (whole, n) => P(`momento ${n}`))
    .replace(/\bT\[([^\]]+)\]/g, (whole, inner) => {
      if (inner === 'eternal→incarnation') return P('da eternidade à encarnação');
      return P(humanizeTextPart(inner, unknown));
    })
    .replace(/\bSTEP\[(\d+)\]/g, (whole, n) => P(`passo ${n}`))
    .replace(/\bsample_0*(\d+)\b/gi, (whole, n) => P(`amostra ${n}`))
    .replace(/\bPATH_(\d+)\{([^}]*)\}/g,
      (whole, n, label) => P(`caminho ${n} (${translateToken(label, unknown)})`))
    .replace(/\bPATH_(\d+)\b/g, (whole, n) => P(`caminho ${n}`))
    .replace(/~(\d+)\s*AD\b/g, (whole, n) => P(`por volta de ${n} d.C.`))
    .replace(/~(\d+)/g, (whole, n) => P(`cerca de ${n}`))
    .replace(/\b(\d{1,2})pm\b/g, (whole, h) => P(`${Number(h) + 12}h`))
    .replace(/listener\.context/g, () => P('o contexto de quem ouve'));
  // Quantificadores e operadores.
  s = s.replace(/∀\s+ser humano/g, () => P('todo ser humano'))
    .replace(/∀_kingdom/g, () => P('todo o Reino'))
    .replace(/∀_theology/g, () => P('toda a teologia'))
    .replace(/∀_moral_effort/g, () => P('todo esforço moral'))
    .replace(/∀\s+sacrifice/g, () => P('todo sacrifício'))
    .replace(/∀\s+living\b/g, () => P('todos os seres vivos'))
    .replace(/∀\s+trees\b/g, () => P('todas as árvores'))
    .replace(/∀\s+animals\b/g, () => P('todos os animais'))
    .replace(/∀\s+nations\b/g, () => P('todas as nações'))
    .replace(/∀\s+categories\b/g, () => P('todas as categorias'))
    .replace(/∀\s+temptation\b/g, () => P('toda tentação'))
    .replace(/∀\s+decision\b/g, () => P('toda decisão'))
    .replace(/∀\s+practice\b/g, () => P('toda prática'))
    .replace(/∀\s+FAIL\b/g, () => P('toda falha'))
    .replace(/∀\s+RECEIVE\b/g, () => P('todos recebem'))
    .replace(/∀_MINE\b/g, () => P('tudo o que é meu'))
    .replace(/∀_(\d+)/g, (whole, n) => P(`todas as ${n}`))
    .replace(/∀_([A-Za-z])/g, (whole, c) => `${P('todos')} ${c}`)
    .replace(/∀\s+(?=[A-Za-z])/g, () => `${P('todos')} `)
    .replace(/∀/g, () => P('tudo'))
    .replace(/∃!/g, () => P('um único'))
    .replace(/∄\s+SEEN\b/g, () => P('ninguém viu'))
    .replace(/∄\s+ser humano\s+achieves\b/g, () => P('nenhum ser humano alcança'))
    .replace(/∄_meets\b/g, () => P('ninguém alcança'))
    .replace(/∄\s+IN\b/g, () => P('não está no'))
    .replace(/∄/g, () => P('não há'))
    .replace(/∃/g, () => P('existe'))
    .replace(/∅_MADE\b/g, () => P('nada foi feito'))
    .replace(/∅/g, () => P('nada'))
    .replace(/⇔/g, () => ` ${P('corresponde a')} `)
    .replace(/⇒/g, () => `, ${P('portanto')} `)
    .replace(/≡/g, () => ` ${P('equivale a')} `)
    .replace(/≠/g, () => ` ${P('não é')} `)
    .replace(/∝/g, () => ` ${P('é proporcional a')} `)
    .replace(/↔/g, () => ` ${P('em relação a')} `)
    .replace(/∧/g, () => ` ${P('e')} `)
    .replace(/∨/g, () => ` ${P('ou')} `)
    .replace(/\(→\s*/g, () => `(${P('para')} `)
    .replace(/→/g, () => `, ${P('então')} `)
    .replace(/¬/g, () => `${P('não')} `)
    .replace(/✓/g, () => ` ${P('sim')} `)
    .replace(/✗/g, () => ` ${P('não')} `)
    .replace(/Θ/g, () => P('vale para'))
    .replace(/×\s*(\d+)/g, (whole, n) => ` (${n} ${P('vezes')})`)
    .replace(/\s\+\s/g, () => ` ${P('e')} `)
    .replace(/\s>\s/g, () => ` ${P('maior que')} `)
    .replace(/\|/g, '; ');
  // Chamadas IDENT(args) viram "tradução: args" (fecha sem parêntese);
  // parênteses de agrupamento são mantidos.
  s = s.replace(/([A-Za-z][A-Za-z0-9_']*)\(/g, '$1\u0003');
  s = s.replace(/[A-Za-z][A-Za-z']*(?:[-_][A-Za-z0-9']+)*/g,
    (token) => translateToken(token, unknown));
  let out = '';
  const stack = [];
  for (const ch of s) {
    if (ch === '\u0003') { out += ': '; stack.push('call'); }
    else if (ch === '(') { out += '('; stack.push('group'); }
    else if (ch === ')') { if (stack.pop() === 'group') out += ')'; }
    else if (ch === '{') out += '(';
    else if (ch === '}') out += ')';
    else if (ch === '[' || ch === ']') { /* colchetes da notação somem */ }
    else out += ch;
  }
  s = out
    .replace(/_+/g, ' ')
    .replace(/(?<![\w.])(\d{1,3}):(\d{1,3})(?:\s*-\s*(\d{1,3}))?(?![\d.])/g,
      (whole, ch, v, endV) => (endV ? `${ch}.${v}–${endV}` : `${ch}.${v}`))
    .replace(/:([A-Za-zÀ-ÿ])/g, ': $1')
    .replace(/([a-zà-ÿ])\.([a-zà-ÿ])/gi, '$1 $2')
    .replace(/\s+([,;:!?.)])/g, '$1')
    .replace(/([(])\s+/g, '$1')
    .replace(/;\s*;/g, ';')
    .replace(/,\s*,/g, ',')
    .replace(/\s{2,}/g, ' ');
  s = s.replace(/\u0004(\d+)\u0005/g, (whole, n) => protectedTexts[Number(n)] || '')
    .replace(/:([A-Za-zÀ-ÿ])/g, ': $1')
    .replace(/([a-zà-ÿ])\(/gi, '$1 (')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,;:!?.)])/g, '$1');
  // Aspas retas viram aspas tipográficas alternadas.
  let open = true;
  s = s.replace(/"/g, () => { const q = open ? '“' : '”'; open = !open; return q; });
  return s;
}

/** Expressão em notação → segmentos [{ text } | { ref }] em pt-BR. */
export function humanizeExpression(raw, unknown) {
  const text = String(raw || '');
  const segments = [];
  let last = 0;
  for (const match of text.matchAll(new RegExp(REF_REGEX.source, 'gi'))) {
    const bookId = BOOK_IDS[match[1].toLowerCase().replace(/ /g, '_')];
    if (!bookId) continue;
    if (match.index > last) {
      segments.push({ text: humanizeTextPart(text.slice(last, match.index), unknown) });
    }
    const num = (v) => (v == null ? null : Number(v));
    segments.push({
      ref: makeRef(bookId, Number(match[2]), num(match[3]), num(match[4]), num(match[5]))
    });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    const tail = humanizeTextPart(text.slice(last), unknown);
    segments.push({ text: segments.length && tail.startsWith('(') ? ` ${tail}` : tail });
  }
  return segments.filter((seg) => seg.ref || seg.text);
}

function segmentsText(segments) {
  return (segments || []).map((seg) => (seg.ref ? seg.ref.label : seg.text)).join('');
}

function finishSegments(segments, { capitalize = true, period = true } = {}) {
  const segs = segments.map((seg) => (seg.ref ? seg : { text: seg.text.replace(/\s{2,}/g, ' ') }));
  if (segs.length && segs[0].text != null) segs[0].text = segs[0].text.replace(/^\s+/, '');
  if (segs.length && segs[segs.length - 1].text != null) {
    segs[segs.length - 1].text = segs[segs.length - 1].text.replace(/\s+$/, '');
  }
  const clean = segs.filter((seg) => seg.ref || seg.text);
  if (capitalize) {
    const first = clean.find((seg) => seg.text && /[a-zà-ÿ]/i.test(seg.text));
    if (first) first.text = first.text.replace(/[a-zà-ÿ]/i, (c) => c.toUpperCase());
  }
  if (period && clean.length) {
    const tail = segmentsText(clean).trimEnd();
    if (tail && !/[.!?…:;]$/.test(tail)) {
      const lastSeg = clean[clean.length - 1];
      if (lastSeg.text != null) lastSeg.text += '.';
      else clean.push({ text: '.' });
    }
  }
  return clean;
}

function textBlock(type, segments, opts) {
  return { type, segments: finishSegments(segments, opts) };
}

function actorText(raw, unknown) {
  const key = String(raw || '').trim().toLowerCase();
  if (ACTORS[key]) return ACTORS[key];
  return segmentsText(humanizeExpression(raw, unknown)).trim();
}

function capitalizeFirst(s) {
  return s.replace(/[a-zà-ÿ]/i, (c) => c.toUpperCase());
}

// ---- Blocos de uma camada -------------------------------------------------

// Extrai { ... } balanceado a partir do índice da chave de abertura.
function extractBraced(text, openIndex) {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return { inner: text.slice(openIndex + 1, i), end: i + 1 };
    }
  }
  return { inner: text.slice(openIndex + 1), end: text.length };
}

// Quebra uma linha em diretivas ::NOME{...}{...} e texto entre elas.
function parseDirectives(line) {
  const parts = [];
  const regex = /::([A-Z][A-Z_]*)/g;
  let last = 0;
  let match;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) parts.push({ kind: 'text', text: line.slice(last, match.index) });
    let cursor = match.index + match[0].length;
    const args = [];
    while (line[cursor] === '{') {
      const { inner, end } = extractBraced(line, cursor);
      args.push(inner);
      cursor = end;
    }
    parts.push({ kind: 'directive', name: match[1], args });
    last = cursor;
    regex.lastIndex = cursor;
  }
  if (last < line.length) parts.push({ kind: 'text', text: line.slice(last) });
  return parts;
}

function splitTopLevel(text, separator = ',') {
  const items = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '{' || ch === '(' || ch === '[') depth += 1;
    if (ch === '}' || ch === ')' || ch === ']') depth -= 1;
    if (ch === separator && depth === 0) { items.push(current); current = ''; }
    else current += ch;
  }
  if (current.trim()) items.push(current);
  return items.map((item) => item.trim()).filter(Boolean);
}

const INLINE_DIRECTIVES = new Set(['STATE', 'ACT', 'SAY', 'EVAL', 'EVENT', 'DECIDE', 'THINK', 'SILENCE']);

function inlineDirectiveSegments(part, unknown) {
  const [first = '', second] = part.args;
  const expr = (raw) => humanizeExpression(raw, unknown);
  const withPrefix = (prefix, segments) => [{ text: prefix }, ...segments];
  if (part.name === 'STATE') return withPrefix('Estado: ', expr(first));
  if (part.name === 'EVENT') return withPrefix('Acontece: ', expr(first));
  if (part.name === 'SILENCE') {
    return [{ text: `Silêncio (${translateToken(first.trim(), unknown)})` }];
  }
  const [actorRaw, targetRaw] = first.split('→').map((s) => s.trim());
  const actor = capitalizeFirst(actorText(actorRaw, unknown));
  const target = targetRaw ? actorText(targetRaw, unknown) : '';
  const body = second != null ? second : '';
  if (part.name === 'ACT') return withPrefix(`${actor}: `, expr(body));
  if (part.name === 'DECIDE') return withPrefix(`${actor} decide: `, expr(body));
  if (part.name === 'THINK') return withPrefix(`${actor} pensa: `, expr(body));
  if (part.name === 'EVAL') {
    let content = segmentsText(expr(body)).trim();
    if (content === 'bom') content = 'boa';
    if (content === 'muito bom') content = 'muito boa';
    return [{ text: `${actor} avalia ${target}: ${content}` }];
  }
  // SAY
  const plural = /(os|as|es)$/.test(actor) || actor.includes(' e ');
  const verb = plural ? 'dizem' : 'diz';
  const contracted = target
    .replace(/^os\b/, 'aos').replace(/^o\b/, 'ao')
    .replace(/^as\b/, 'às').replace(/^a\b/, 'à');
  const prefix = target
    ? `${actor} ${verb} ${contracted === target ? `a ${target}` : contracted}: `
    : `${actor} ${verb}: `;
  return withPrefix(prefix, expr(body));
}

function refsBlock(label, content, unknown) {
  const { refs, rest } = parseRefList(content);
  return {
    type: 'refs',
    label,
    refs,
    segments: rest ? finishSegments(humanizeExpression(rest, unknown)) : []
  };
}

function noteBlock(label, segments) {
  return { type: 'note', label, segments: finishSegments(segments) };
}

function geneBlock(content, unknown) {
  const parts = splitTopLevel(content);
  const segments = [];
  parts.forEach((part, index) => {
    if (index === 0) {
      segments.push({ text: capitalizeFirst(translateToken(part.trim(), unknown)) });
      return;
    }
    const labeled = /^(T|A|Θ)\s*:\s*([\s\S]*)$/.exec(part.trim());
    const label = labeled
      ? { T: 'tema', A: 'alerta', 'Θ': 'vale para' }[labeled[1]]
      : '';
    const value = labeled ? labeled[2] : part;
    segments.push({ text: `; ${label ? `${label}: ` : ''}` });
    segments.push(...humanizeExpression(value, unknown));
  });
  return noteBlock('Princípio permanente', segments);
}

// Extrai diretivas aninhadas (::IF_STUCK, ::CITE) do corpo de um bloco.
function extractNested(body, names) {
  const found = [];
  let rest = body;
  for (const name of names) {
    let index = rest.indexOf(`::${name}`);
    while (index >= 0) {
      const open = rest.indexOf('{', index);
      if (open < 0) break;
      const { inner, end } = extractBraced(rest, open);
      found.push({ name, inner });
      rest = `${rest.slice(0, index)} ${rest.slice(end)}`;
      index = rest.indexOf(`::${name}`);
    }
  }
  return { rest, found };
}

const BLOCK_HEADINGS = {
  DISCOVER: 'Descoberta', PARADOX: 'Paradoxo', APPLY: 'Aplicação',
  QUESTION: 'Pergunta', COMMITMENT: 'Compromisso: caminhos possíveis'
};

function slugText(slug, unknown) {
  if (!slug || !slug.trim()) return '';
  return capitalizeFirst(segmentsText(humanizeExpression(slug.trim(), unknown)).trim());
}

function processLines(lines, blocks, unknown, counters) {
  let buffer = '';
  const flush = (line) => processLine(line, blocks, unknown, counters);
  for (const rawLine of lines) {
    const line = buffer ? `${buffer}\n${rawLine}` : rawLine;
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    if (opens > closes) { buffer = line; continue; }
    buffer = '';
    flush(line);
  }
  if (buffer) flush(buffer);
}

function processLine(rawLine, blocks, unknown, counters) {
  const line = rawLine.trim();
  if (!line || line === '```' || line === '---') return;

  const heading = /^#{2,3}\s*(.+)$/.exec(line);
  if (heading) {
    const content = heading[1].trim();
    if (/^::LAYER\b/.test(content)) return;
    if (content.startsWith('::')) { processLine(content, blocks, unknown, counters); return; }
    blocks.push(textBlock('heading', humanizeExpression(content, unknown), { period: false }));
    return;
  }

  const moment = /^T\[(\d+)\](?:\s*→\s*T\[(\d+)\])?\s*(?:—\s*(.+))?$/.exec(line);
  if (moment) {
    const label = moment[2]
      ? `Momentos ${moment[1]} a ${moment[2]}`
      : `Momento ${moment[1]}`;
    const segments = [{ text: label }];
    if (moment[3]) {
      segments.push({ text: ' — ' });
      segments.push(...humanizeExpression(moment[3], unknown));
    }
    blocks.push(textBlock('subheading', segments, { period: false }));
    return;
  }

  const examples = /^(?:EXAMPLE_SPACE:\s*|MAP)\{([\s\S]*)\}$/.exec(line);
  if (examples) {
    const items = splitTopLevel(examples[1]).map((item) =>
      finishSegments(humanizeExpression(item, unknown), { period: false }));
    if (items.length) blocks.push({ type: 'list', label: 'Exemplos', items });
    return;
  }

  if (!line.includes('::')) {
    blocks.push(textBlock('p', humanizeExpression(line, unknown)));
    return;
  }

  const parts = parseDirectives(line);
  const inlineSegments = [];
  const flushInline = () => {
    if (!inlineSegments.length) return;
    blocks.push(textBlock('p', inlineSegments.splice(0)));
  };

  for (const part of parts) {
    if (part.kind === 'text') {
      const text = part.text;
      if (!text.trim()) continue;
      if (inlineSegments.length && /^\s*—/.test(text)) {
        inlineSegments.push({ text: ': ' });
        inlineSegments.push(...humanizeExpression(text.replace(/^\s*—\s*/, ''), unknown));
      } else if (inlineSegments.length && /^\s*→/.test(text)) {
        inlineSegments.push({ text: '; então ' });
        inlineSegments.push(...humanizeExpression(text.replace(/^\s*→\s*/, ''), unknown));
      } else {
        if (inlineSegments.length) inlineSegments.push({ text: ' ' });
        inlineSegments.push(...humanizeExpression(text, unknown));
      }
      continue;
    }

    const { name, args } = part;
    if (INLINE_DIRECTIVES.has(name)) {
      if (inlineSegments.length) inlineSegments.push({ text: ' ' });
      inlineSegments.push(...inlineDirectiveSegments(part, unknown));
      continue;
    }

    flushInline();
    if (name === 'LAYER') continue;
    if (name === 'CROSS_REF' || name === 'CITE') {
      const block = refsBlock(
        name === 'CITE' ? 'Texto citado' : 'Referências relacionadas',
        args[0] || '', unknown);
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'refs' && prev.label === block.label && !prev.segments.length) {
        prev.refs.push(...block.refs);
        prev.segments = block.segments;
      } else blocks.push(block);
    } else if (name === 'IF_STUCK') {
      blocks.push(noteBlock('Se travar', humanizeExpression(args[0] || '', unknown)));
    } else if (name === 'EMOTION_FIELD') {
      const inner = /λ\{([\s\S]*)\}/.exec(args[0] || '');
      blocks.push(noteBlock('Clima emocional',
        [{ text: emotionText(inner ? inner[1] : (args[0] || ''), unknown) }]));
    } else if (name === 'GENE_IMMUTABLE') {
      blocks.push(geneBlock(args[0] || '', unknown));
    } else if (name === 'COVENANT_POSITION') {
      blocks.push(noteBlock('Posição na aliança', humanizeExpression(args[0] || '', unknown)));
    } else if (name === 'LOCALIZE') {
      blocks.push(noteBlock('Como adaptar a quem ouve', humanizeExpression(args[0] || '', unknown)));
    } else if (name === 'CONSTRAINT') {
      blocks.push(noteBlock('Cuidado', humanizeExpression(args[0] || '', unknown)));
    } else if (BLOCK_HEADINGS[name]) {
      let slug = '';
      let body = null;
      if (args.length >= 2) { [slug, body] = args; }
      else if (args.length === 1) {
        if (/\n|CONTEXT:|PATTERN:/.test(args[0])) body = args[0];
        else slug = args[0];
      }
      // ::DISCOVER{ator}{...} na camada de texto: o ator descobre.
      if (name === 'DISCOVER' && slug.includes('@') && body != null) {
        blocks.push(textBlock('p', [
          { text: `${capitalizeFirst(actorText(slug, unknown))} descobre: ` },
          ...humanizeExpression(body, unknown)
        ]));
        continue;
      }
      let title = BLOCK_HEADINGS[name];
      if (name === 'APPLY' && !slug) {
        counters.apply = (counters.apply || 0) + 1;
        title = `Aplicação ${counters.apply}`;
      } else if (slug) {
        title = `${title}: ${slugText(slug, unknown)}`;
      }
      blocks.push({ type: 'heading', segments: [{ text: title }] });
      if (body != null) {
        const { rest, found } = extractNested(body, ['IF_STUCK', 'CITE']);
        processLines(rest.split('\n'), blocks, unknown, counters);
        for (const nested of found) {
          if (nested.name === 'IF_STUCK') {
            blocks.push(noteBlock('Se travar', humanizeExpression(nested.inner, unknown)));
          } else {
            blocks.push(refsBlock('Texto citado', nested.inner, unknown));
          }
        }
      }
    } else {
      // Diretiva desconhecida: conteúdo humanizado, nunca some.
      blocks.push(textBlock('p', humanizeExpression(args.join(' '), unknown)));
    }
  }
  flushInline();
}

/** Texto de uma camada (notação) → blocos em pt-BR. */
export function humanizeLayer(raw, unknown) {
  const blocks = [];
  processLines(String(raw || '').split('\n'), blocks, unknown, {});
  return blocks;
}

export const STRUCTURED_SCRIPTURE_LAYERS = [
  ['text', 'O que aconteceu'],
  ['theology', 'Significado teológico'],
  ['humanMeaning', 'Significado para a vida'],
  ['questions', 'Perguntas para refletir']
];

/** Registro normalizado → passagem humanizada (rótulo, tempo e camadas). */
export function humanizeStructuredScripture(record, unknown) {
  const passageRef = parseScriptureRef(record && record.passage);
  return {
    passageRef,
    passageLabel: passageRef ? passageRef.label
      : segmentsText(humanizeExpression((record && record.passage) || '', unknown)).trim(),
    temporalSegments: record && record.temporal
      ? finishSegments(humanizeExpression(record.temporal, unknown), { period: false })
      : [],
    layers: STRUCTURED_SCRIPTURE_LAYERS
      .filter(([key]) => record && record[key])
      .map(([key, label]) => ({ key, label, blocks: humanizeLayer(record[key], unknown) }))
  };
}

export function structuredScripturePlainText(record) {
  const humanized = humanizeStructuredScripture(record);
  const lines = [humanized.passageLabel, segmentsText(humanized.temporalSegments)];
  for (const layer of humanized.layers) {
    lines.push(layer.label);
    for (const block of layer.blocks) {
      if (block.type === 'list') {
        lines.push(block.label || '');
        block.items.forEach((item) => lines.push(`- ${segmentsText(item)}`));
      } else if (block.type === 'refs') {
        lines.push(`${block.label}: ${block.refs.map((r) => r.label).join(', ')} ${segmentsText(block.segments)}`);
      } else {
        lines.push(`${block.label ? `${block.label}: ` : ''}${segmentsText(block.segments)}`);
      }
    }
  }
  return lines.filter(Boolean).join('\n');
}

/** Palavras inglesas das 8 passagens ainda sem tradução (cobertura). */
export function findUntranslatedWords(record) {
  const unknown = new Set();
  humanizeStructuredScripture(record, unknown);
  return [...unknown].sort();
}

/**
 * Mensagem de erro de download sempre em pt-BR para exibição: traduz os
 * padrões conhecidos e, para qualquer outro texto em inglês, devolve uma
 * orientação genérica com próximo passo (nunca o erro cru).
 */
export function sanitizeDownloadError(err) {
  const raw = String((err && err.message) || err || '').trim();
  const lower = raw.toLowerCase();
  if (/abort|cancel/.test(lower)) return 'Download cancelado. Toque em baixar para tentar de novo.';
  if (/quota|storage|indexeddb|no space/.test(lower)) {
    return 'Sem espaço no aparelho para guardar o pacote. Libere espaço e tente de novo.';
  }
  if (/404|not found/.test(lower)) {
    return 'A fonte oficial não respondeu com o arquivo esperado. Tente de novo mais tarde.';
  }
  if (/failed to fetch|network|offline|internet|load failed|timeout|timed out/.test(lower)) {
    return 'Falha de conexão ao baixar. Confira a internet e tente de novo.';
  }
  if (/json|parse|unexpected|invalid|corrupt|zip|decompress|extract/.test(lower)) {
    return 'O arquivo baixado veio incompleto ou ilegível. Tente baixar de novo.';
  }
  // Já está em português (acentos ou palavras típicas): mantém.
  if (/[ãõçáéíóúâêô]/.test(lower)
    || /\b(não|falha|tente|baixar|pacote|internet|aparelho)\b/.test(lower)) {
    return raw;
  }
  return 'Não foi possível baixar o pacote agora. Confira a internet e tente de novo.';
}
