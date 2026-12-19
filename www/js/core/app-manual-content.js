/**
 * Manual Completo do Aplicativo — Go Bible
 * Exibido na aba "Manual" de Configurações, com busca e índice por área.
 * Mantido sincronizado a cada atualização junto ao Blueprint Técnico Oculto
 * exclusivo para IA (app-ai-blueprint.js).
 */

export const APP_MANUAL_SECTIONS = Object.freeze([
  {
    id: 'topbar_menu',
    title: '1. Barra Superior e Menu Principal',
    category: 'Navegação',
    summary: 'Controle central fixo no topo da tela para alternar áreas, trocar passagens/módulos, acompanhar tarefas da IA em segundo plano (inclusive com a tela desligada) e ajustar opções rápidas.',
    items: [
      {
        name: 'Botão Menu Principal (☰ + ícone da área ativa)',
        desc: 'Abre a lista com todas as áreas do aplicativo: Bíblia, Comentários, Dicionário, Biblioteca, Estudo, Estúdio Visual, Mapas e Atlas, Pessoas e Genealogia, Linha do Tempo/Eventos, Ferramentas, Assistente IA, Harpa Cristã e Configurações. Os ícones são de uma cor só, seguindo o tema, sem caixas ao redor; o item ativo fica destacado por fundo suave, barra lateral e título na cor de destaque.'
      },
      {
        name: 'Setas < > e Seletor de Passagem / Termo',
        desc: 'Em Bíblias avança/retrocede capítulos e abre o seletor de Livros e Capítulos (AT, NT, Deuterocanônicos e Outros). Em Comentários avança/retrocede seções comentadas. Em Dicionários avança/retrocede verbetes e abre a lista de termos do dicionário ativo.'
      },
      {
        name: 'Seletor de Módulo (Bíblia / Comentário / Dicionário)',
        desc: 'Lista os módulos instalados com busca por abreviação, título, idioma ou arquivo e estrela (★) para fixar favoritos no topo. Em Comentários destaca no topo os módulos que cobrem a passagem atual; em Dicionários destaca os módulos que contêm o termo pesquisado. Tocar no módulo já ativo revela o caminho real do arquivo com botões "Abrir pasta" e "Copiar caminho". Quando já existir tradução salva para aquele conteúdo, exibe a etiqueta "Tradução PT-BR".'
      },
      {
        name: 'Botão Estrela da IA (Assistente Global + Monitor Pulsante + Notificação Android)',
        desc: 'Disponível na barra superior e no cabeçalho de Configurações e modais. Em repouso abre o Assistente IA global (Tradutor → PT-BR, Ajuda contextual e Manutenção). Quando há uma tarefa rodando em segundo plano (Organizador IA, Auditoria/OCR off-line de PDF, Corretor de Orientação/Duplas ou Leitura Integral de Livro no Notebook), a estrela pulsa e brilha (dourado na Instância Pro, verde na Free Tier, pulso lento em espera de cota/RPM ou ponto âmbar quando pausada) e uma notificação persistente do Android mantém o processo ativo mesmo com a tela apagada, permitindo Pausar, Retomar ou Parar tanto pela estrela quanto pela barra de notificações. Se ocorrer uma falha ou recarga do WebView em segundo plano, a estrela exibe um ponto vermelho discreto e o primeiro toque mostra o motivo exato antes de abrir o Assistente IA.'
      },
      {
        name: 'Menu de Três Pontos (⋮)',
        desc: 'Acesso rápido sem sair da leitura para trocar o tema (Papel, Claro, Sépia, Noturno), alternar exibição de módulos por Abreviação ou Descrição, ajustar fonte (A-/A+), ligar/desligar camadas nas palavras (Strong, Morfologia, Lema, Transliteração, Glosa, Outros códigos, Notas de rodapé), ativar texto justificado e abrir Configurações ou Logs.'
      },
      {
        name: 'Harpa Cristã (menu principal)',
        desc: 'Abre no hino salvo (ou no hino 1). Os hinos 1–640 ficam na primeira caixa da barra superior: tocar nela abre a lista logo abaixo da caixa, com busca por número, título ou trecho da letra e rolagem infinita; escolher um hino abre o hino na mesma tela. Letra, Cifras e Partitura são escolhidas no menu da segunda caixa da barra superior: a letra e as imagens de partitura vêm do módulo HarpaCrista.ebapp (baixar na conversa e mover para EstudoBiblico/Download; o PDF enviado não traz todos os hinos — os que faltam aparecem marcados como sem partitura); as cifras são lidas no tablet do arquivo de cifras presente nas pastas do aplicativo, quando houver, com botão de procurar de novo se não for encontrado. Na Partitura e nas Cifras dá para ampliar com botões, arrastar e pinça, mantendo a rolagem vertical com um dedo. A Harpa é só leitura: não cria nem toca música.'
      },
      {
        name: 'Memória Unificada de Telas e Botão Voltar',
        desc: 'O aplicativo memoriza automaticamente a última área aberta, abas internas, filtros, busca e posição de rolagem mesmo após fechar e reabrir o app. Ao clicar em referências bíblicas ou saltar para dicionários/comentários, surge o botão flutuante de retorno para voltar exatamente ao ponto de origem.'
      }
    ]
  },
  {
    id: 'bible_reader',
    title: '2. Bíblias e Leitura Avançada',
    category: 'Leitura',
    summary: 'Leitor completo para módulos MySword (.bbl.mybible) em modo somente leitura, incluindo traduções comuns, multi-versão, interlineares e bases linguísticas.',
    items: [
      {
        name: 'Suporte a Múltiplos Perfis Bíblicos',
        desc: 'Renderiza traduções tradicionais, Bíblias com códigos Strong e Morfologia, interlineares diretas e reversas, Bíblias multi-versão (comparadas em blocos coloridos), Bíblia Revelada Ômega, UCRT, notas de estudo integradas e bases linguísticas avançadas (BHS/BH, TOTHT, SHEBANQ e OpenText).'
      },
      {
        name: 'Informações Empilhadas nas Palavras',
        desc: 'Permite ligar ou desligar separadamente: Códigos Strong (H/G), Morfologia, Lema/Raiz, Transliteração/Fonética, Tradução/Glosa, Outros códigos (Louw-Nida, BDB, TWOT, GK/HGK e Frequência) e Notas de rodapé. Tocar em um código Strong, morfologia ou lema abre automaticamente o dicionário prioritário configurado.'
      },
      {
        name: 'Modal de Frequências SHEBANQ e Notas',
        desc: 'Em módulos com dados SHEBANQ, tocar no indicador de frequência abre o painel estatístico do lema hebraico com atalhos para o dicionário e pesquisa bíblica. Notas de rodapé e notas de estudo abrem em janela própria sem perder a posição da leitura.'
      },
      {
        name: 'Ficha Introdutória do Livro (Capítulo 1)',
        desc: 'Introdução do livro (Ficha Introdutória) no menu de três pontos (⋮) da Bíblia, dentro de Texto: divisão literária, testamento, estatísticas, tema central e versículo-chave. Não fica em Configurações.'
      },
      {
        name: 'Etiquetas no Final do Versículo (D3)',
        desc: 'No fim do versículo ficam só ícones monocromáticos de traço fino, na cor do tema, com a contagem pequena ao lado — sem bolinha colorida, sem palavra e sem realce, selecionado ou não. As palavras das etiquetas ficam na seção Etiquetas do menu de três pontos (⋮) do versículo, na fonte e tamanho do menu; Falante mantém o nome de quem fala. Tema, tipografia e informações nas palavras ficam só no menu ⋮ do leitor.'
      },
      {
        name: 'Menu Flutuante ao Tocar em Palavra',
        desc: 'Ao tocar em qualquer palavra sem link direto no texto bíblico, abre um popover com atalhos para: consultar no dicionário ativo, buscar em todos os dicionários, pesquisar na Bíblia, pesquisar em Comentários, copiar palavra/versículo e, quando detectado automaticamente, abrir a ficha do Personagem ou o Local no mapa.'
      },
      {
        name: 'Barra de Seleção de Texto',
        desc: 'Ao selecionar um trecho ou frase com o dedo no leitor, aparece a barra flutuante para consultar o termo selecionado no dicionário, buscar em todos os dicionários ou pesquisar ocorrências na Bíblia.'
      }
    ]
  },
  {
    id: 'commentaries',
    title: '3. Comentários Bíblicos',
    category: 'Leitura',
    summary: 'Consulta comentários MySword (.cmt.mybible) sincronizados com a passagem lida na Bíblia.',
    items: [
      {
        name: 'Sincronia Inteligente Bíblia → Comentário',
        desc: 'Quando você muda a passagem na Bíblia e vai para Comentários, o comentário acompanha automaticamente a nova passagem. Se você apenas alternar entre telas sem mudar a Bíblia, o comentário mantém exatamente a seção e a rolagem onde você parou.'
      },
      {
        name: 'Filtro Automático de Cobertura',
        desc: 'Ao abrir a lista de comentários na barra superior, o aplicativo analisa (inclusive via índice rápido nativo) e agrupa no topo todos os comentários que realmente têm entrada para o versículo, intervalo, capítulo ou introdução do livro atual.'
      },
      {
        name: 'Faixa de Seções e Botões de Contexto',
        desc: 'Exibe chips clicáveis das seções comentadas no capítulo (versículos individuais, intervalos e Introdução do Livro), selo de escopo no cartão, botão "Outros" para trocar de comentarista e botão "Ver na Bíblia".'
      },
      {
        name: 'Referências Bíblicas Clicáveis',
        desc: 'Qualquer referência bíblica dentro do texto do comentário pode ser tocada para saltar direto para a Bíblia, gravando ponto de retorno para voltar ao comentário.'
      }
    ]
  },
  {
    id: 'dictionaries',
    title: '4. Dicionários e Léxicos',
    category: 'Leitura',
    summary: 'Explora dicionários bíblicos, enciclopédias e léxicos Strong/morfologia (.dct.mybible e dicionários internos embutidos em módulos).',
    items: [
      {
        name: 'Busca Avançada e Filtros Combinados',
        desc: 'Permite buscar por verbete, sinônimos ou dentro do corpo do texto, ajustando correspondência (Contém, Início, Exata), diferenciação de acentos, maiúsculas/minúsculas, frase exata e filtro apenas em dicionários favoritos.'
      },
      {
        name: 'Lista de Dicionários com o Termo',
        desc: 'Ao trocar de dicionário enquanto consulta um termo ou código Strong, o seletor separa no topo os dicionários que contêm aquele verbete, exibindo o título exato encontrado em cada obra.'
      },
      {
        name: 'Navegação de Verbetes, Links Internos e Tipografia',
        desc: 'Possui botões Anterior/Próximo verbete, modal de lista completa de termos, links clicáveis entre verbetes relacionados, referências bíblicas clicáveis e sincronia total com tamanho da fonte, família tipográfica e tema noturno do leitor.'
      },
      {
        name: 'Dicionários Internos e Prioridades',
        desc: 'Descobre automaticamente dicionários embutidos e respeita as escolhas de Principal e Secundário definidas em Configurações → Prioridades para cada categoria (Strong Hebraico, Grego, Morfologia, Pessoas, Geral etc.).'
      }
    ]
  },
  {
    id: 'library',
    title: '5. Biblioteca (Estante, Leitor v6.2, Orientação, OCR Off-line e Organizador)',
    category: 'Leitura',
    summary: 'Gerenciador e leitor nativo em modo somente leitura para grandes acervos de livros (suporta dezenas de milhares de PDFs e EPUBs), com gestos táteis, modo Contínuo ou Paginado, texto selecionável em 2 colunas, três tarefas preliminares em ordem (folha dupla girada, páginas duplas e OCR nativo), separador conservador, correção 100% local preservando a formatação, etiqueta Corrigido, reverter/excluir e edição manual pós-algoritmo e backup em Configurações → Dados & Offline.',
    items: [
      {
        name: 'Estante Limpa, Ações Rápidas e Leitor Integrado com Gestos e Modo Contínuo',
        desc: 'Exibe seu acervo nos modos Estante (2 colunas), Grade de capas ou Lista compacta, com miniaturas sob demanda, botão flutuante para retomar o último livro aberto e ações rápidas de Pin (fixar no topo) e Estrela ★ (Favoritos). No leitor integrado (PDF e EPUB), alterne em Ajustes entre Modo Paginado (arrastando com 1 dedo para os lados) e Modo Contínuo vertical (rolando continuamente para baixo), além de usar pinça com 2 dedos na tela para aproximar/afastar o zoom do PDF (70% a 250%) ou ajustar a fonte no EPUB.'
      },
      {
        name: 'PDF Selecionável em 2 Colunas, Deshifenização ao Copiar e Busca Off-line (0 Tokens IA)',
        desc: 'Cada página de PDF recebe uma camada transparente de texto alinhada de ponta a ponta da linha com ordenação automática de páginas em 2 colunas (Coluna 1 inteira seguida da Coluna 2) e deshifenização limpa ao copiar palavras quebradas no fim da linha. O botão de Lupa pesquisa termos em todas as páginas indexadas, lista trechos de contexto e pinta destaques amarelos exatamente sobre a palavra encontrada (inclusive nos filtros Sépia e Noturno). Em livros escaneados, a etapa 3 faz OCR local com camada de texto invisível sobre a imagem original, sem alterar a formatação.'
      },
      {
        name: 'Três Tarefas Preliminares: Folha Girada, Páginas Duplas e OCR Nativo',
        desc: 'O tratamento segue três etapas, nesta ordem: 1) texto na vertical somente para folha dupla girada (duas páginas numa folha só; primeiro girar para a orientação de leitura); 2) separar as páginas duplas confirmadas; 3) verificar o OCR/texto nativo por último. Página simples com texto vertical não entra na etapa 1 e nunca é virada ou cortada automaticamente. O separador só corta folha dupla confirmada pelo conteúdo e pela calha central; na dúvida, mantém a folha inteira para correção local avançada e, persistindo, edição manual interativa. Tudo é feito no aparelho, sem IA, preservando a formatação original; pode demorar. Um livro só é pronto depois das três verificações e da validação do PDF gerado: gerar o arquivo não basta. Se restar folha dupla sem separar, folha em dúvida ou a saída ficar sem camada de texto, o resultado é correção parcial relatada com contagens (folhas separadas, restantes com motivo e páginas com texto), o livro não entra em Já Prontos e o original continua visível. Livro escaneado sem texto precisa da etapa 3: separar duplas sozinho gera parcial sem OCR, por isso o caminho principal é Corrigir localmente (1-3). Os novos PDFs vão para a pasta de destino escolhida, são cadastrados herdando a classificação Pessoal e o original fica intacto, oculto somente enquanto a versão corrigida completa existir.'
      },
      {
        name: 'Dois Painéis Separados no Leitor: Capítulos / Sumário e Marcações (v6)',
        desc: 'Tanto em PDF quanto em EPUB, a barra do leitor traz botões adjacentes independentes: (1) Capítulos / Sumário — sincroniza automaticamente o sumário embutido do PDF (Outline) ou do EPUB, recebe também sumários gerados pela Leitura Integral do Notebook, destaca o capítulo atual e permite adicionar/remover divisões manualmente; (2) Marcações — painel separado para marcar páginas ou capítulos com cores (Estudo, Sermão, Dúvida, Citação), escrever anotações pessoais e saltar direto ao trecho marcado.'
      },
      {
        name: 'Menu Suspenso de Navegação e Classificação Pessoal Protegida',
        desc: 'Organiza o acervo em duas colunas por: Todos os livros, Favoritos ★, Pessoal (árvore hierárquica própria com grupos/subgrupos e alternância Subgrupos: Ocultos / Visíveis), Por título (A–Z), Por autor, Gênero, Assunto, Editora, Por ano, Pasta e Avaliações. A classificação Pessoal possui blindagem nativa no SQLite e nunca é alterada pela IA.'
      },
      {
        name: 'Organizador da Biblioteca — Modo 1: Metadados IA em Segundo Plano (Menu ⋮)',
        desc: 'Acessível pelos três pontinhos (⋮) da Biblioteca. Organiza Título, Autor, Gênero, Assunto, Editora e Ano em ondas progressivas (págs. 1–2 → 3–4 → 5–7) com ritmo anti-429 e execução em segundo plano (inclusive com tela desligada), mantendo as etiquetas "IA", "Humano" e "Pendente" exclusivamente dentro dessa janela.'
      },
      {
        name: 'Organizador da Biblioteca — Modo 2: Etapas 1-3 Locais + Reset',
        desc: 'Na janela do Organizador, alterne no topo para "OCR & PDFs Off-line". As abas seguem a ordem 1) Folha dupla girada, 2) Páginas duplas e 3) OCR nativo/local; um livro pode aparecer em mais de uma etapa, mas é tratado nessa ordem e só fica pronto depois das três e da validação da saída. O pipeline é 100% local, sem IA, em estágios ordenados: orientação → divisão → deskew fino → caixa de conteúdo/margens → limpeza só-para-OCR (só na cópia de leitura) → OCR local. Use "Separar duplas" somente quando o texto já está bom (com opção hebraico direita para esquerda) e "Correção local 1-3" para falta de OCR/texto, folhas duvidosas e correções parciais; livro sem texto nunca termina só pelo separador: a correção inclui o OCR da etapa 3, e versão nova pior que a anterior é descartada mantendo a anterior melhor. Resultado parcial aparece com selo próprio, uma contagem só (a do PDF gerado) e motivos agrupados por folha, sem esconder o original; depois da tentativa do algoritmo, "Editar manualmente" permite marcar caixa/calha/regiões de texto nas pendências. O botão "Resetar correções" apaga somente os PDFs gerados pelo app nas pastas de destino, com confirmação e contagem, preserva qualquer arquivo em caso de dúvida e nunca apaga nem altera os originais.'
      },
      {
        name: 'Backup somente em Configurações',
        desc: 'Backup fica só em Configurações → Dados & Offline: Google Drive incremental com Biblioteca, Cadernos, Traduções, Preferências e todos os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/, com contagem/tamanho antes, progresso e conferência; e o backup local .eblib da Biblioteca. Ficam fora a biblioteca do cartão, mysword/ e chaves de API.'
      }
    ]
  },
  {
    id: 'exegesis',
    title: '6. Estudo (22 aplicações, Notas e Editor de Texto)',
    category: 'Ferramentas',
    summary: 'Área de estudo com 22 aplicações próprias (Texto Original, Frase e Discurso, Variantes, Notas, Editor de Texto e as demais), sem cópias de Bíblia, Comentário, Dicionário ou Biblioteca e sem janelas flutuantes dessas áreas: o clique abre na mesma tela ou, com a tela dividida, pela regra do painel.',
    items: [
      {
        name: 'As 22 aplicações do Estudo (sem cópias e sem janela flutuante)',
        desc: 'O Estudo reúne 22 aplicações, cada uma na sua tela: Texto Original, Fontes Originais, Renderizações, Frase e Discurso, Construções Gramaticais, Conectivos, Sintaxe e Pontuação, Variantes e Versões, Variantes e Impacto, História da Leitura, Leitor de Manuscrito, Biografia da Palavra, Perguntas de Tradução, Referências, Raízes e Jogos, Tempos e Aspecto, AT × LXX × NT, Perfil da Tradução, Dossiê da Passagem, Notas, Editor de Texto e Lousa Caneta. Troca-se de aplicação pelo menu da primeira caixa do topo, agrupado em Texto e língua, Análise e Escrita, com busca pelo nome e recentes; a passagem muda pela segunda caixa e a aplicação ativa é preservada. Não existem cópias de Bíblia, Comentário, Dicionário ou Biblioteca dentro do Estudo, nem janela flutuante dessas áreas em lugar nenhum: sem tela dividida, o clique abre na mesma tela; com a tela dividida global (menu ⋮ → Dividir a tela; em pé um lado em cima e outro embaixo, deitado lado a lado, divisor ajustável com troca de lados e cadeado de sincronização), clique no painel de cima/esquerda abre no outro painel e clique no de baixo/direita muda o próprio painel. Versículo e palavra selecionada são compartilhados entre as aplicações de texto. Nas ferramentas de comparação, a versão é escolhível entre qualquer Bíblia instalada — nunca uma versão fixa imposta.'
      },
      {
        name: 'Notas e Editor de Texto',
        desc: 'Notas: toda nota nova, inclusive criada a partir de um versículo, já nasce com data e hora automáticas e lugar para título opcional antes do texto; apagar uma nota é definitivo e ela não volta ao sair e retornar. Editor de Texto: estudo novo sempre nasce em branco, com o título pedido na criação; renomear pelo lápis e excluir pelo × no cartão do estudo; busca de estudos no painel lateral filtra a lista sem perder o foco do campo. Modo Púlpito apresenta estudo ou nota em tela de leitura com avanço por toque lateral e caneta, cronômetro e versão de exibição escolhível nos ajustes.'
      },
      {
        name: 'Marcações Simultâneas em 4 Camadas Combináveis (HTML + PDF)',
        desc: 'Ao selecionar qualquer trecho em Bíblia, Comentário, Dicionário ou Livro da Biblioteca (EPUB e PDF), surge a barra flutuante com 4 camadas que podem ser usadas todas ao mesmo tempo sobre o mesmo trecho: (1) Realce marca-texto (8 cores), (2) Cor da letra (8 cores, inclusive sobre PDF via composição adaptativa), (3) Caixa em torno do texto (Contínua, Tracejada ou Dupla) e (4) Linha abaixo do texto (Simples, Dupla, Pontilhada ou Ondulada). Inclui 5 estilos rápidos prontos e permite salvar novas combinações personalizadas.'
      },
      {
        name: 'Notas vinculadas e etiqueta no versículo',
        desc: 'Crie notas ricas vinculadas simultaneamente a quantos locais quiser: versículo inteiro, intervalo de versículos, porção exata de versículo, capítulo inteiro, livro inteiro, termo de dicionário, código Strong/Lema, qualquer palavra/trecho no texto, seção de comentário, livro/página/capítulo da Biblioteca e vínculo entre notas (Nota ↔ Nota). Os versículos com nota exibem a etiqueta de Notas no fim do versículo, no padrão D3 (ícone monocromático e contagem). O painel "Notas" reúne busca, filtros por tipo de vínculo, exportação em Markdown (.md); backup fica em Configurações → Dados & Offline.'
      },
      {
        name: 'Lousa Caneta',
        desc: 'Pranchas vetoriais para a caneta do tablet, vinculadas à passagem, com desfazer/refazer e inserção no estudo pelo Editor de Texto. Desenhar não rola a página, e a prancha salva reabre com os traços restaurados.'
      },
      {
        name: 'Aplicações do original no Estudo',
        desc: 'As aplicações do original ficam dentro do Estudo, em coluna única com seções recolhíveis: Texto Original (palavra) — interlinear Clear-Bible, inspetor da palavra, significado, dicionário, raízes BDB, sinônimos, ocorrências e Pesquisa BDB e Strong; Fontes Originais — Septuaginta, STEPBible, Peshitta, BHSA, OpenText e Nestle 1904, uma seção por fonte instalada; Renderizações — como traduções em português renderizam o lexema selecionado, com busca reversa; Frase e Discurso — árvore sintática, orações e discurso, condicionais, participantes, falantes, papéis semânticos e nomes/homônimos; Variantes e Versões — crítica textual, recensões da Septuaginta e sinopse de Aland. Versículo e palavra selecionada são compartilhados entre todas; troca-se de aplicação pelo menu da primeira caixa do topo do Estudo, sem faixa de atalhos no rodapé (removida em 19/12/2026 por duplicar o menu). Traduzir PT-BR e Fontes instaladas ficam no menu de três pontos (⋮) dessas aplicações, no grupo Traduzir e IA. Recursos de fontes e conteúdos diferentes são mantidos todos e etiquetados. Tocar numa etiqueta de fonte no versículo lista aplicação e seção e abre no caminho certo. Sacrifícios fica no Estúdio Visual; a Gramática Unificada, sem análise do versículo, fica registrada no menu ⋮ → Fontes instaladas.'
      }
    ]
  },
  {
    id: 'maps_atlas',
    title: '7. Mapas e Atlas',
    category: 'Ferramentas',
    summary: 'Atlas interativo com coordenadas GPS de localidades bíblicas, rotas históricas, épocas políticas e sobreposição de mapas locais.',
    items: [
      {
        name: 'Gazetteer Bíblico Offline (OpenBible + Theographic)',
        desc: 'Localiza cidades, regiões, montes, rios, mares, vales, desertos e marcos bíblicos com nível de confiança geográfica, candidatos alternativos e nome do sítio arqueológico moderno. A ficha de cada lugar traz a seção "Versículos onde aparece", com todas as passagens em que o lugar é citado agrupadas por livro — toque num versículo para abri-lo no leitor; lugares muito citados (como Jerusalém) mostram uma primeira parte e o restante entra sozinho ao rolar a ficha (rolagem infinita, sem botão). Dados geográficos: OpenBible.info (CC BY) e Theographic.'
      },
      {
        name: 'Camadas GeoJSON Históricas',
        desc: 'Inclui 18 rotas bíblicas (9 do AT e 9 do NT, como Êxodo e viagens missionárias de Paulo), 5 épocas políticas, 6 cidades de refúgio, 8 estradas antigas, corpos d’água e integração com Linked Places.'
      },
      {
        name: 'Mapas Locais (.bok.mybible) com Opacidade',
        desc: 'Carrega mapas de coleções locais configuradas em Configurações → Fontes, com barra flutuante para ligar/desligar e ajustar a transparência da sobreposição.'
      },
      {
        name: 'Google Maps (online, com a chave salva)',
        desc: 'Nas Camadas, Google Satélite + Nomes, Google Mapa e Google Terreno abrem o mapa interativo do Google com os pinos bíblicos e a sobreposição do atlas, usando a chave já salva e a franquia gratuita com trava de segurança. Com o Google ativo, o menu Camadas oferece Street View no local focado (para sair, toque em Voltar ao mapa, no canto superior esquerdo, ou use o botão voltar do Android), rota e distância entre pinos (a distância e a duração a pé e de carro ficam num cartão no topo do mapa enquanto a linha vermelha da rota atual estiver desenhada; toque em Limpar rota para remover linha e cartão, ou em Recolher para deixar só o resumo), lugares atuais próximos e endereço moderno do local. Sem internet, sem chave ou com a franquia esgotada, volta sozinho para OpenStreetMap; OpenStreetMap, Satélite Esri, Império Romano Antigo (DARE) e Sem mapa base continuam para uso offline/reserva. Rotas bíblicas, épocas, corpos d’água e a Régua funcionam nas camadas OpenStreetMap/Esri/DARE. Se o Google recusar o mapa mesmo com chave salva, a causa provável é a chave estar restrita a outra API: em Configurações → Google Cloud dá para colar uma chave própria para cada recurso do Maps (mapa interativo, lugares, rotas, endereço, foto de satélite, Street View e relevo), ativando no projeto da chave as APIs Maps JavaScript, Places, Directions e Geocoding (e Static Maps, Street View Static e Elevation para foto/panorama/relevo).'
      },
      {
        name: 'Integração Cruzada',
        desc: 'Ao tocar em um local no mapa é possível abrir as Fotos/Fotos Aéreas de 1925 daquela região, listar Eventos cronológicos ligados ao lugar, ver Personagens nascidos/falecidos ali ou saltar para os versículos bíblicos relacionados.'
      }
    ]
  },
  {
    id: 'photos_aerial',
    title: '8. Fotos e Ilustrações (incl. Fotos Aéreas 1925)',
    category: 'Ferramentas',
    summary: 'Visualizador de fotografias históricas, ilustrações locais e coleção aérea de Gustaf Dalman (1917–1925).',
    items: [
      {
        name: 'Múltiplas Fontes Visuais',
        desc: 'Reúne coleções locais (.bok.mybible), fotografias históricas da base OpenBible e as 101 pranchas aéreas de Gustaf Dalman (1917–1925), com filtros por região, categoria e busca rápida.'
      },
      {
        name: 'Pranchas Restauradas × Originais e Áreas Clicáveis',
        desc: 'Nas fotos aéreas de 1925 permite alternar entre versão restaurada e digitalização original, salvar imagens em cache offline e inspecionar regiões marcadas sobre o terreno.'
      },
      {
        name: 'Legendas e Conexões',
        desc: 'Cada imagem traz legenda contextual com botões para centralizar o local no Mapa, abrir Rotas bíblicas, ver Eventos históricos daquele sítio ou abrir as passagens na Bíblia.'
      }
    ]
  },
  {
    id: 'timeline',
    title: '9. Linha do Tempo',
    category: 'Ferramentas',
    summary: 'Cronologia completa com ~500 eventos bíblicos (4004 a.C. a 100 d.C.) em português.',
    items: [
      {
        name: 'Modo Linha do Tempo',
        desc: 'Lista contínua organizada pelas grandes eras bíblicas (Patriarcas, Êxodo, Juízes, Reino Unido, Reino Dividido, Exílio, Vida de Jesus e Igreja Primitiva), com pesquisa instantânea, filtro por era, gráfico proporcional rolável horizontalmente e botão "Ir ao atual".'
      },
      {
        name: 'Modo Detalhes do Evento',
        desc: 'Exibe ficha completa com ano tradicional, duração, gráfico proporcional comparando o evento fixo no topo com eventos relacionados, passagens bíblicas clicáveis, links para a árvore dos personagens envolvidos, locais no mapa e blocos de Predecessores, Sucessores e Contemporâneos.'
      }
    ]
  },
  {
    id: 'people',
    title: '10. Personagens',
    category: 'Ferramentas',
    summary: 'Estudo completo de mais de 3.000 personagens bíblicos, genealogias e 23 grupos estruturados (tribos, apóstolos, profetas, sacerdotes e povos).',
    items: [
      {
        name: 'Aba Árvore (Ficha e Genealogia)',
        desc: 'Exibe nome, epíteto, desambiguação, outros nomes ("também chamado de"), selos de gênero/tipo/idade/menções, nascimento e morte com botões diretos para o Mapa, botão direto para o Dicionário, árvore familiar hierárquica (Pais/Mães → Em foco & Cônjuges → Filhos/Filhas), Irmãos/Irmãs, Homônimos ("Outros com o mesmo nome"), gráfico de distribuição por livro com filtro clicável e lista de passagens.'
      },
      {
        name: 'Aba Grupos',
        desc: 'Cataloga tribos de Israel, apóstolos, profetas, sacerdotes, reis, povos e outros agrupamentos com filtros por categoria, busca, ficha detalhada de membros clicáveis, distribuição por livro, passagens e eventos relacionados.'
      },
      {
        name: 'Aba Tempo (Faixas de Vida)',
        desc: 'Mostra barras horizontais comparando os períodos de vida dos personagens datados, com filtros por período (Todas, Patriarcas, Êxodo/Juízes, Reis, Exílio e NT) e destaque do personagem em foco.'
      },
      {
        name: 'Aba Buscar',
        desc: 'Pesquisa por nome, epíteto, apelido, local ou grupo, combinando seletor de grupo bíblico com filtros de gênero (Todos/Homens/Mulheres) e tipo (Nomes próprios/Anônimos). Quando aberto a partir de um versículo, exibe também a barra superior com todos os personagens daquele versículo.'
      }
    ]
  },
  {
    id: 'visual_studio',
    title: '11. Estúdio Visual (15 Ferramentas Analíticas)',
    category: 'Ferramentas',
    summary: 'Laboratório estatístico, comparativo e temático que opera sobre a sua Bíblia instalada e catálogos estruturados. Toque duas vezes em qualquer aba ativa para abrir a explicação rápida.',
    items: [
      {
        name: '1. Palavras & Nuvem',
        desc: 'Conta frequências reais de palavras ou códigos Strong por Capítulo, Livro, Coleção ou Seleção Livre, com filtro de palavras vazias, Foco temático, Nuvem, Barras, Tabela, painel de ocorrências e ocultação de termos.'
      },
      {
        name: '2. Traduções',
        desc: 'Compara até 3 Bíblias instaladas lado a lado no mesmo capítulo ou versículo, destacando divergências lexicais e calculando o percentual médio de diferença.'
      },
      {
        name: '3. Atlas Estatístico',
        desc: 'Contabiliza menções geográficas em 6 categorias (Cidades, Regiões/Povos, Montes, Águas, Vales/Desertos, Portas/Marcos) e traz Calculadora de Distância GPS real com rota terrestre estimada e dias de caminhada (~30 km/dia).'
      },
      {
        name: '4. Referências Cruzadas',
        desc: 'Mapeia a rede de conexões OpenBible entre Origem e Destino (toda a Bíblia, coleção, livro ou capítulo), com filtro de ecos AT↔NT, visualização em arcos, matriz de livros e ranking.'
      },
      {
        name: '5. Comparar (Assinatura TF-IDF)',
        desc: 'Compara estatisticamente dois livros ou coleções (Lado A × Lado B), calculando índice Jaccard, palavras distintivas de cada autor e vocabulário compartilhado (com suporte a Modo Strong).'
      },
      {
        name: '6. Biblioteca (Raio-X Canônico)',
        desc: 'Estante proporcional dos 66 livros por quantidade de versículos ou locais citados, filtros por Testamento e Gênero Literário e mapa completo das divisões narrativas de cada livro.'
      },
      {
        name: '7. Conexões (Rede Semântica & Strong)',
        desc: 'Mostra quais palavras caminham juntas ao redor de um conceito (com operador "+" e raio de até ±5 versículos) e mapeia todas as traduções em português usadas para um código Strong.'
      },
      {
        name: '8. Números & Perguntas',
        desc: 'Levanta numerais bíblicos (cardinais, ordinais e frações/multiplicativos) com explicação simbólica e executa o Radar de Perguntas classificando todas as indagações do texto por categoria e capítulo.'
      },
      {
        name: '9. Harmonia dos Evangelhos',
        desc: 'Organiza a vida de Jesus em ordem cronológica (Modo Detalhado com 78 eventos e Essencial com 33 marcos), em Fluxo Visual paralelo ou Tabela comparativa entre Mt, Mc, Lc e Jo.'
      },
      {
        name: '10. Parábolas de Jesus',
        desc: 'Catálogo temático completo com filtros por tema e Evangelho, síntese da lição central e leitura das passagens paralelas dentro da própria página.'
      },
      {
        name: '11. Milagres da Bíblia',
        desc: 'Matriz estruturada do AT e NT com contadores por categoria (Curas, Natureza/Provisão, Libertação/Juízo, Ressurreições) e filtros por testamento, livro, realizador e local.'
      },
      {
        name: '12. Profecias Bíblicas (Base Payne)',
        desc: 'Explora profecias individuais (Modo C) ou agrupadas por tema (Modo B), com filtros por status, categoria, livro e profeta, além de painel detalhado com termos originais, arqueologia, 4 visões escatológicas e tradições.'
      },
      {
        name: '13. Calendário & Festas Bíblicas',
        desc: 'Roda interativa dos 12 meses judaicos (estação, clima, colheita, festas, história e eco no NT), buscador de meses na Bíblia e ciclos sagrados (semanal, mensal, anuais, Sabático e Jubileu).'
      },
      {
        name: '15. Tópicos de Nave',
        desc: 'Índice Tópico de Nave completo e interativo, no padrão das outras ferramentas do Estúdio Visual: cartões com os totais (tópicos, subtópicos e referências), índice alfabético A–Z com contagem por letra, busca por tópico ou subtópico, ordenação A–Z, por mais referências, pelo livro atual ou favoritos, barras dos maiores tópicos, tópicos do versículo atual, favoritos e recentes guardados no aparelho e lista com carregamento incremental ao rolar, sem corte — todos os tópicos são alcançáveis. Ao abrir um tópico: subtópicos expansíveis com todas as referências tocáveis que abrem no leitor, filtro de referências por livro, expandir/recolher tudo, tópicos relacionados que compartilham versículos e voltar preservando busca e rolagem. É pacote opcional baixado da internet só pelo seu toque, extraído e guardado no aparelho para uso offline, com licença e crédito da fonte; gerencie em Configurações, Dados & Offline, Pacotes de dados. Nomes dos tópicos em inglês, como na obra original.'
      },
      {
        name: '16. Sacrifícios',
        desc: 'Sistema Sacrificial Bíblico como aba do Estúdio Visual, no padrão interativo das outras ferramentas: Versículo Atual (prescrições e conexões AT ↔ NT), Tipos & Ritos, Consultor com filtros, Calculadora, Relatos & Períodos e Contexto (Mishná, leis e arqueologia, mandamentos da Torá). Acoplado, as seções e os filtros ficam na 2ª caixa da barra superior; a etiqueta Sacrifícios no versículo abre direto nesta aba.'
      },
      {
        name: '14. Medidas, Moedas & Horários',
        desc: 'Conversor instantâneo de Comprimento, Área, Pesos, Volumes e Moedas bíblicas para unidades modernas, mais tabela de horas do dia, 3 vigílias hebraicas do AT e 4 vigílias romanas do NT.'
      }
    ]
  },
  {
    id: 'unified_search',
    title: '12. Pesquisa Unificada',
    category: 'Ferramentas',
    summary: 'Buscador central para pesquisar palavras, expressões e temas em Bíblias, Comentários e Dicionários instalados.',
    items: [
      {
        name: 'Três Domínios Integrados',
        desc: 'Alterna entre Bíblias, Comentários e Dicionários com opção de pesquisar apenas no módulo ativo ou em todo o acervo instalado.'
      },
      {
        name: 'Histórico, Filtros e Abertura Direta',
        desc: 'Guarda histórico recente por categoria (limpável em Configurações → Dados & Offline), permite refinar/filtrar resultados e abre o versículo, comentário ou verbete encontrado com 1 toque.'
      }
    ]
  },
  {
    id: 'gemini_studio',
    title: '13. IA (Chat de Pesquisa, Notebook v2.2 e Duas Instâncias)',
    category: 'Inteligência Artificial',
    summary: 'Central de inteligência artificial com arquitetura de duas instâncias simultâneas (Instância Pro com créditos GCP/Prepay + Instância Free Tier com failover automático), reunindo o Chat de pesquisa bíblica profunda (14 ferramentas) e o Notebook v2.2 com checkpoints retomáveis e blindagem contra sobrecarga.',
    items: [
      {
        name: 'Duas Instâncias Simultâneas (Pro + Free Tier com Failover Automático)',
        desc: 'Permite cadastrar simultaneamente uma chave Pro (Projeto A com seus créditos e teto local mensal de segurança) e uma chave Free Tier (Projeto B sem faturamento). Se a Instância Pro atingir o teto configurado ou retornar HTTP 402 (saldo pré-pago esgotado), o app alterna automaticamente para a Free Tier sem precisar reconfigurar.'
      },
      {
        name: 'Motores e Cascata Anti-429',
        desc: 'Permite escolher entre Auto, Forte (gemini-4-hydrogen), Médio (gemini-3.8-flash) e Simples (gemini-3.5-flash-lite). Se um modelo atingir o limite temporário (429), a cascata automática alterna para o próximo modelo disponível.'
      },
      {
        name: 'Chat de Pesquisa (3 Modos e 14 Ferramentas — incl. Indicação de Livros da Biblioteca)',
        desc: 'Alterna entre Pesquisa (análise exegética autônoma consultando suas fontes em paralelo), Socrático (tutor indutivo que conduz por perguntas antes de liberar os comentários) e Documentário (roteiro histórico-geográfico integrando mapa, fotos aéreas de 1925 e cronologia mundial). Lê literalmente suas Bíblias (com Strong), Comentários, Dicionários, Pessoas, Cronologia, Referências Cruzadas, Estúdio Visual, Profecias Payne, Mapas/GPS, Fotos Aéreas 1925, Wikipedia aberta e consulta a sua Biblioteca local enriquecida (FTS, tags, escopo bíblico, profundidade, tradição e sumário) para indicar obras e capítulos exatos que você já possui no aparelho.'
      },
      {
        name: 'Notebook v2.2 — Importação Off-line, Blocos Otimizados, Checkpoint e Blindagem 503',
        desc: 'Cria múltiplos cadernos temáticos em IndexedDB com exportação .md; backup fica em Configurações → Dados & Offline. Importa fontes em modo somente leitura de Texto/.txt/.md, Bíblia, Comentários, Dicionários e livros da Biblioteca em dois modos: (1) Trecho rápido (PDF extraído off-line via PdfBox + ML Kit OCR com 0 tokens ou capítulos EPUB); (2) Livro Inteiro — usa passagem única direta para obras compactas e blocos maiores calibrados (Free Tier e Pro) para obras longas, com até 3 retentativas automáticas em oscilações de rede, limite 429 ou sobrecarga do servidor (HTTP 503 / high demand), checkpoint atômico salvo no aparelho após o OCR e após cada parte, acompanhamento ao vivo na aba Fontes e gravação direta da fonte no caderno ao finalizar (além de alimentar Sumário, Metadados Enriquecidos FTS e Destaques IA na Biblioteca v6 sem tocar na classificação Pessoal). Se o Android encerrar o app ou você interromper no meio, basta tocar em "Retomar de onde parou" na aba Fontes sem refazer OCR nem perder as partes já concluídas.'
      },
      {
        name: 'Notebook v2 — Citações Clicáveis, 9 Geradores do Estúdio e Podcast 2 Vozes (TTS)',
        desc: 'Todas as citações [Fonte N] e [Fonte N, pág. X] no Chat e nas Notas são botões clicáveis que abrem o texto original da fonte focado na página citada. O Estúdio traz 9 geradores em 1 toque: Resumo Executivo, Guia de Estudo, FAQ, Linha do Tempo/Estrutura, Comparar Fontes, Mapa Mental, Flashcards de Revisão, Quiz com Gabarito e Roteiro de Podcast 2 Vozes, com reprodutor de áudio TTS local em 2 vozes (Play, Pausar, Retomar, Parar e controle de velocidade). Mantém também o botão "Gemini Notebook ↗" para o serviço externo oficial.'
      }
    ]
  },
  {
    id: 'ai_quick_assistant',
    title: '14. Assistente IA Global e Controle Nativo de Segundo Plano',
    category: 'Inteligência Artificial',
    summary: 'Janela rápida da IA acessível pelo botão de estrela na barra superior e no cabeçalho de Configurações e modais, atuando sobre qualquer tela aberta e controlando tarefas em segundo plano inclusive com a tela desligada.',
    items: [
      {
        name: 'Estrela Pulsante, Tela Desligada (Foreground Service), Notificação e Detecção de Recarga',
        desc: 'Sempre que houver tarefa rodando em segundo plano (Organizador IA da Biblioteca, Auditoria/OCR off-line de PDFs, Corretor de Orientação/Duplas ou Leitura Integral de Livro no Notebook), a estrela na barra superior pulsa com brilho (dourado = Pro, verde = Free) ou exibe ponto âmbar quando pausada, e o Android exibe uma notificação persistente com barra de progresso mantendo o processo ativo mesmo com a tela apagada ou em outro aplicativo. Ao tocar em Pausar (na estrela ou na notificação), o aplicativo libera CPU e WakeLock imediatamente para poupar bateria até você tocar em Retomar. Caso ocorra falha de rede ou o Android recarregue o WebView em segundo plano, o controlador registra o motivo nos logs, guarda o resumo da última execução e exibe um ponto vermelho na estrela para avisar no retorno. Para tarefas longas em segundo plano, recomenda-se deixar o app em Configurações do Android → Apps → Go Bible → Bateria → Sem restrições.'
      },
      {
        name: 'Aba Traduzir (→ Português do Brasil)',
        desc: 'Traduz o conteúdo visível de qualquer página (comentários, dicionários, Bíblias estrangeiras, legendas de fotos etc.) escolhendo o idioma de origem ou detecção automática, tendo sempre Português do Brasil como destino. Protege automaticamente palavras em grego, hebraico, aramaico, siríaco, transliterações teológicas, códigos Strong, morfologia e referências bíblicas.'
      },
      {
        name: 'Alternância Original ↔ Traduzido e Salvamento Seguro',
        desc: 'Nunca altera nenhum módulo original. Exibe barra flutuante compacta na base da tela para alternar com 1 toque entre Traduzido e Original ou tocar em Salvar (guardado localmente em IndexedDB). Textos e módulos que possuem tradução salva exibem a etiqueta padronizada "Tradução PT-BR" / "Traduzido PT-BR" clicável.'
      },
      {
        name: 'Aba Ajuda desta Tela',
        desc: 'Identifica automaticamente a tela ou aba de Configurações aberta e oferece 3 atalhos rápidos ("O que este recurso disponibiliza?", "O que esta tela faz e como usar?" e "O que a IA pode me entregar aqui?", que funcionam inclusive offline sem chave) além de campo livre para perguntas específicas.'
      },
      {
        name: 'Aba Manutenção (3 Partes — Somente Leitura)',
        desc: 'Ferramenta de diagnóstico técnico em modo estritamente somente leitura: (1) Relatar problema para coletar contexto da tela, layout/CSS, estado e logs; (2) Instruções de outra IA para executar inspeções e buscas seguras pedidas externamente; (3) Entrega pronta para copiar e colar, com proteção automática das chaves de API.'
      }
    ]
  },
  {
    id: 'xrefs_modal',
    title: '15. Referências Cruzadas',
    category: 'Leitura',
    summary: 'Modal intertextual acionado pelo selo de referências no final dos versículos usando a base OpenBible.info.',
    items: [
      {
        name: 'Versículo de Origem Fixo e Ordenação',
        desc: 'Mantém o versículo de origem visível no topo enquanto lista todas as passagens relacionadas com prévia do texto bíblico, ordenáveis por relevância (votos) ou ordem canônica.'
      },
      {
        name: 'Filtros AT/NT e Navegação',
        desc: 'Filtra ligações por Antigo ou Novo Testamento e permite saltar diretamente para qualquer referência mantendo o botão de retorno à passagem original.'
      }
    ]
  },
  {
    id: 'settings_all',
    title: '16. Configurações (Todas as Abas)',
    category: 'Sistema',
    summary: 'Painel unificado com as abas Fontes, Google Cloud, Dados & Offline, Prioridades, Sistema, Manual, Assistente IA e Módulos. Grupos recolhíveis nascem fechados, um aberto por vez depois do toque, com resumo ou contagem no título. Não há aba Leitura: tema, tipografia e informações nas palavras ficam no menu de três pontos (⋮) do leitor da Bíblia.',
    items: [
      {
        name: 'Sem aba Leitura (texto só no menu ⋮ do leitor)',
        desc: 'Tema visual, tamanho e família da fonte, espaçamento, texto justificado, informações nas palavras e introdução do livro ficam no menu de três pontos (⋮) da Bíblia, dentro de Texto — não duplicados em Configurações.'
      },
      {
        name: 'Aba Fontes',
        desc: 'Gerencia a permissão de leitura do Android e a Lista Branca somente leitura de arquivos e pastas (.bbl.mybible, .cmt.mybible, .dct.mybible e peopledata.mybible), configura a pasta de Mapas e Fotos (.bok.mybible), reverifica fontes e aciona a reindexação rápida de busca.'
      },
      {
        name: 'Aba Prioridades',
        desc: 'Define o dicionário Principal e o Secundário para cada categoria de consulta ao tocar na Bíblia, com fallback automático para outros módulos compatíveis caso o verbete não exista nos preferidos.'
      },
      {
        name: 'Aba Assistente IA (Instância Pro + Instância Free Tier)',
        desc: 'Configura os dois slots de chave de API (Projeto A Pro com trava mensal de segurança em US$ e Projeto B Free Tier sem billing), escolhe o modo de prioridade (Pro → Free automático, Economia inteligente, Somente Pro ou Somente Free), ajusta o ritmo máximo de RPM em segundo plano, testa cada chave separadamente exibindo o código HTTP e detalhe real em caso de falha (reativando a Pro automaticamente quando o teste passa), acompanha o consumo diário por instância e limpa estudos salvos.'
      },
      {
        name: 'Aba Google Cloud (Conta de Serviço, franquias e chave por recurso)',
        desc: 'Importa a Conta de Serviço (.json) que libera leitura em voz alta, voz para texto, tradução rápida, OCR Vision e etiquetas nas franquias mensais gratuitas com trava em 95%, com passo a passo e links diretos para ativar cada API no Google Cloud Console. Em Serviços e Franquias ficam a chave geral de API (reserva) e um campo opcional de chave própria para cada um dos 14 recursos (Mapas: mapa interativo, lugares, rotas, endereço, foto de satélite, Street View e relevo; Voz e texto: OCR Vision, tradução, etiquetas, voz para texto e leitura em voz alta; Vídeos e livros: YouTube e Google Books), cada um com mostrar/ocultar, salvar, remover e testar. Uma chave restrita a uma API não serve para outra — é a causa provável quando o Google recusa um recurso mesmo com chave salva. Campo vazio usa a chave geral e, sem ela, a chave Pro; campo preenchido é usado só por aquele recurso; remover a chave específica volta a usar a geral/Pro. Cada campo mostra qual reserva está em uso e qual API ativar no projeto da chave. O botão Testar faz 1 chamada mínima real ao recurso, contada na franquia local (Maps JavaScript e Voz para Texto só conferem a resolução da chave, sem chamada), e responde em português nomeando o recurso, sem nunca mostrar o valor da chave.'
      },
      {
        name: 'Aba Dados & Offline (incl. Backup Incremental no Google Drive)',
        desc: 'Conecta sua conta Google via OAuth 2.0 (escopo mínimo drive.file) para backup incremental por hash SHA-256 na pasta EstudoBiblicoDigital/ cobrindo Biblioteca v6 (.eblib), Cadernos do Notebook, Traduções PT-BR, Preferências, notas, estudos do Editor de Texto, pranchas da Lousa e demais dados autorais — nunca enviando chaves de API nem o cache local de OCR. Também mostra o espaço usado por pacotes geográficos e fotos aéreas de 1925 em cache offline, limpa históricos da Pesquisa Unificada e restaura a memória de telas.'
      },
      {
        name: 'Aba Sistema',
        desc: 'Exibe a versão compilada instalada, histórico do que mudou em cada versão, resumo quantitativo dos bancos embutidos e registro completo de logs de erro/aviso com verificação automática que limpa erros já resolvidos e botão para copiar relatório.'
      },
      {
        name: 'Aba Manual',
        desc: 'Reúne este guia completo e pesquisável de todas as funcionalidades do aplicativo ponto a ponto para consulta offline a qualquer momento, sempre sincronizado com as atualizações do aplicativo.'
      },
      {
        name: 'Aba Módulos',
        desc: 'Lista tudo o que está registrado no aparelho (Bíblias, comentários, dicionários, livros da Biblioteca e módulos de Aplicações), com o estado primeiro e a descrição só ao tocar no item. Módulo novo de Aplicações entra pela pasta EstudoBiblico/Download: baixar na conversa, mover para essa pasta e abrir o aplicativo, que organiza e registra sozinho; o aplicativo não varre a pasta Downloads do Android.'
      }
    ]
  }
]);

export function searchManualSections(query = '') {
  const clean = String(query || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  if (!clean) {
    return APP_MANUAL_SECTIONS.map((sec) => ({
      ...sec,
      items: sec.items.slice()
    }));
  }

  const terms = clean.split(/\s+/).filter(Boolean);
  const norm = (s) => String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const matchesAll = (text) => {
    const h = norm(text);
    return terms.every((t) => h.includes(t));
  };

  const result = [];
  for (const sec of APP_MANUAL_SECTIONS) {
    const secMatches = matchesAll(`${sec.title} ${sec.category} ${sec.summary}`);
    const matchedItems = sec.items.filter((it) => matchesAll(`${sec.title} ${it.name} ${it.desc}`));

    if (secMatches) {
      result.push({
        ...sec,
        items: matchedItems.length ? matchedItems : sec.items.slice()
      });
    } else if (matchedItems.length) {
      result.push({
        ...sec,
        items: matchedItems
      });
    }
  }
  return result;
}

// FIM app-manual-content.js
