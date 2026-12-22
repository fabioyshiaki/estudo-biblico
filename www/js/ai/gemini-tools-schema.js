/**
 * Declarações JSON Schema das 15 ferramentas atômicas expostas ao Gemini.
 * Todos os parâmetros seguem estritamente os tipos aceitos pelo modo VALIDATED
 * (evitando OBJECT sem properties, que causa erro 400 na API).
 */

import { LIBRARY_TOOL_DECLARATION } from './gemini-tools-library.js';

export function getGeminiFunctionDeclarations({
  studyMode = 'research',
  allowOpenWebLookup = true,
  autoControlUi = true
} = {}) {
  const declarations = [
    {
      name: 'buscar_passagem',
      description: 'Lê o texto literal de um versículo, intervalo ou capítulo diretamente nas Bíblias SQLite instaladas no aplicativo (em uma ou múltiplas traduções lado a lado), com opção de incluir códigos Strong e morfologia.',
      parameters: {
        type: 'OBJECT',
        properties: {
          referencia: {
            type: 'STRING',
            description: 'Referência bíblica em português ou inglês. Exemplos: "Jo 1:1-5", "Rm 8:28", "Sl 23", "Gn 3:15".'
          },
          versoes: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Opcional: siglas ou trechos do nome das traduções desejadas (ex.: ["ARA", "NVI", "ACF"]). Se omitido, usa a Bíblia ativa.'
          },
          todas_versoes_principais: {
            type: 'BOOLEAN',
            description: 'Se true, busca em até 5 traduções instaladas para comparar traduções (Raio-X de Traduções).'
          },
          incluir_strong: {
            type: 'BOOLEAN',
            description: 'Se true, preserva códigos Strong/morfologia quando a tradução escolhida possuir.'
          }
        },
        required: ['referencia']
      }
    },
    {
      name: 'consultar_macula',
      description: 'Consulta o banco linguístico acadêmico off-line MACULA (Clear-Bible: 66 livros — WLC Hebraico/Aramaico + SBLGNT/Nestle 1904 Grego + Condicionais do NT + Falantes/Citações Aninhadas + Árvores Sintáticas Lowfat). Use SEMPRE que precisar de morfologia exata, domínios semânticos SDBH/Louw-Nida, quem está falando no trecho, orações condicionais gregas (1.ª–4.ª classes), sinônimos gregos, variantes textuais SBLGNT × Nestle 1904 ou perfil gramatical (Binyanim no AT / Indicativo × Imperativo no NT), evitando qualquer alucinação gramatical.',
      parameters: {
        type: 'OBJECT',
        properties: {
          acao: {
            type: 'STRING',
            enum: [
              'analisar_versiculo',
              'buscar_ocorrencias',
              'sinonimos_gregos',
              'perfil_dominios',
              'perfil_gramatical',
              'condicionais_nt',
              'falantes',
              'variantes_nt'
            ],
            description: 'Tipo de consulta no banco MACULA.'
          },
          referencia: {
            type: 'STRING',
            description: 'Referência bíblica ou livro (ex.: "Jo 1:1", "Rm 8:1", "Gn 1:1", "Ef", "Rm"). Obrigatório em analisar_versiculo e perfil_gramatical; opcional como filtro de livro em condicionais_nt, falantes, variantes_nt e perfil_dominios.'
          },
          termo: {
            type: 'STRING',
            description: 'Código Strong (ex.: "G5485", "H2617"), código Louw-Nida (ex.: "25.43"), lema original (ex.: "ἀγαπάω") ou sentido SDBH — usado em buscar_ocorrencias e sinonimos_gregos.'
          },
          classe_condicional: {
            type: 'STRING',
            enum: ['all', '1st', '2nd', '3rd', '4th', 'mixed', 'implied'],
            description: 'Filtro opcional de classe condicional grega quando acao = "condicionais_nt".'
          },
          edicao: {
            type: 'STRING',
            enum: ['auto', 'WLC', 'SBLGNT', 'N1904'],
            description: 'Edição do texto original (padrão "auto": WLC no AT, SBLGNT no NT).'
          },
          incluir_arvore: {
            type: 'BOOLEAN',
            description: 'Se true (padrão), inclui a árvore sintática Lowfat resumida quando acao = "analisar_versiculo".'
          },
          limite: {
            type: 'INTEGER',
            description: 'Limite máximo de itens retornados (padrão 20, máximo 50).'
          }
        },
        required: ['acao']
      }
    },
    {
      name: 'consultar_comentarios',
      description: 'Consulta os comentários bíblicos SQLite instalados localmente para uma referência. Ideal para Mesa Redonda Teológica comparando múltiplos autores/tradições. NÃO usar no Modo Tutor Socrático antes da etapa final.',
      parameters: {
        type: 'OBJECT',
        properties: {
          referencia: {
            type: 'STRING',
            description: 'Referência da passagem (ex.: "Rm 9:14", "Ap 20:1", "Mt 5:3").'
          },
          modulos: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Opcional: nomes/siglas de comentários específicos a consultar.'
          },
          limite: {
            type: 'INTEGER',
            description: 'Número máximo de comentários diferentes a retornar (padrão 5, máximo 8).'
          },
          incluir_intro_livro: {
            type: 'BOOLEAN',
            description: 'Se true, inclui também a introdução do livro nos comentários encontrados.'
          }
        },
        required: ['referencia']
      }
    },
    {
      name: 'consultar_dicionario',
      description: 'Consulta verbetes nos dicionários bíblicos, enciclopédias e léxicos Strong/morfologia instalados no SQLite local.',
      parameters: {
        type: 'OBJECT',
        properties: {
          termo: {
            type: 'STRING',
            description: 'Palavra em português, código Strong (ex.: "G5485", "H7307") ou código morfológico.'
          },
          tipo_dicionario: {
            type: 'STRING',
            enum: ['auto', 'strong', 'morph', 'geral'],
            description: 'Dica de prioridade do tipo de dicionário.'
          },
          limite: {
            type: 'INTEGER',
            description: 'Quantidade máxima de verbetes de diferentes dicionários (padrão 4, máximo 8).'
          }
        },
        required: ['termo']
      }
    },
    {
      name: 'consultar_pessoas',
      description: 'Consulta a base genealógica Theographic embutida: perfil completo, pais, mães, cônjuges, filhos, irmãos, homônimos, datas, locais de nascimento/morte, grupos/tribos e pessoas citadas num capítulo ou local.',
      parameters: {
        type: 'OBJECT',
        properties: {
          acao: {
            type: 'STRING',
            enum: ['buscar_nome', 'familia', 'pessoas_do_capitulo', 'pessoas_do_local', 'listar_grupo'],
            description: 'Tipo de consulta na base de pessoas.'
          },
          nome: {
            type: 'STRING',
            description: 'Nome da pessoa, local ou grupo (ex.: "Davi", "Absalão", "Belém", "Apóstolos").'
          },
          referencia: {
            type: 'STRING',
            description: 'Referência de capítulo ou versículo quando acao = "pessoas_do_capitulo" (ex.: "2Sm 15").'
          },
          limite: {
            type: 'INTEGER',
            description: 'Limite de registros retornados (padrão 15).'
          }
        },
        required: ['acao']
      }
    },
    {
      name: 'consultar_cronologia',
      description: 'Consulta a linha do tempo bíblica Theographic: eventos de uma passagem, eventos ligados a um local, busca por tema/era, e eventos contemporâneos/predecessores/sucessores.',
      parameters: {
        type: 'OBJECT',
        properties: {
          acao: {
            type: 'STRING',
            enum: ['por_passagem', 'por_local', 'buscar_eventos', 'detalhe_evento'],
            description: 'Tipo de consulta cronológica.'
          },
          referencia: {
            type: 'STRING',
            description: 'Passagem bíblica (ex.: "2Rs 19", "At 17:1") quando acao = "por_passagem".'
          },
          consulta: {
            type: 'STRING',
            description: 'Termo de busca ou nome do local (ex.: "Ezequias", "Jericó", "Exílio").'
          },
          event_id: {
            type: 'INTEGER',
            description: 'ID numérico do evento quando acao = "detalhe_evento".'
          },
          limite: {
            type: 'INTEGER',
            description: 'Limite máximo de eventos retornados (padrão 15).'
          }
        },
        required: ['acao']
      }
    },
    {
      name: 'consultar_referencias_cruzadas',
      description: 'Consulta a base OpenBible.info de referências cruzadas para um versículo, capítulo ou distribuição entre livros/testamentos (ex.: ecos do AT no NT), podendo trazer o texto literal dos versículos conectados.',
      parameters: {
        type: 'OBJECT',
        properties: {
          referencia: {
            type: 'STRING',
            description: 'Referência de origem (ex.: "Jo 1:1", "Ap 13", "Is 53:5").'
          },
          incluir_texto: {
            type: 'BOOLEAN',
            description: 'Se true, busca o texto literal das top conexões na Bíblia ativa.'
          },
          destino_testamento: {
            type: 'STRING',
            enum: ['todos', 'AT', 'NT'],
            description: 'Filtra referências cruzadas de destino pelo testamento.'
          },
          limite: {
            type: 'INTEGER',
            description: 'Máximo de conexões retornadas (padrão 15, máximo 30).'
          }
        },
        required: ['referencia']
      }
    },
    {
      name: 'executar_analise_estudio',
      description: 'Aciona os motores analíticos exatos do Estúdio Visual sobre a Bíblia ativa: frequência de palavras, comparação TF-IDF entre 2 livros/grupos, coocorrência semântica, traduções de código Strong, contagem de números/perguntas e divisões literárias oficiais de um livro.',
      parameters: {
        type: 'OBJECT',
        properties: {
          tipo: {
            type: 'STRING',
            enum: [
              'frequencia_palavras',
              'comparar_escopos',
              'coocorrencia',
              'traducoes_strong',
              'numeros_biblicos',
              'perguntas_retoricas',
              'estrutura_literaria'
            ],
            description: 'Motor estatístico a executar.'
          },
          escopo_a: {
            type: 'STRING',
            description: 'Livro ou coleção principal. Exemplos: "Jo", "Rm", "Tg", "Sl 23", "gospels", "pauline", "pentateuch", "ot", "nt", "all".'
          },
          escopo_b: {
            type: 'STRING',
            description: 'Segundo livro ou coleção (obrigatório apenas em comparar_escopos; ex.: "synoptics", "Rm").'
          },
          termo: {
            type: 'STRING',
            description: 'Palavra/grupo para coocorrencia (ex.: "graça, fé" ou "fé + obras") ou código Strong para traducoes_strong (ex.: "G5485").'
          },
          limite: {
            type: 'INTEGER',
            description: 'Limite de itens retornados (padrão 20).'
          }
        },
        required: ['tipo', 'escopo_a']
      }
    },
    {
      name: 'consultar_profecias_payne',
      description: 'Consulta o catálogo completo de profecias bíblicas (comentário Profecias Payne instalado — 1.817 profecias, base Payne traduzida pt-BR, padrão ARC) com referências de cumprimento, arqueologia, termos hebraicos/gregos, 4 visões escatológicas e leituras das tradições (Judaica, Católica, Protestante, Dispensacionalista, Amilenista, Preterista, Acadêmica).',
      parameters: {
        type: 'OBJECT',
        properties: {
          consulta: {
            type: 'STRING',
            description: 'Referência, livro, profeta ou tema em português (ex.: "Daniel 9:24", "Isaías 53", "Tiro", "Babilônia", "Messiânica").'
          },
          status: {
            type: 'STRING',
            enum: ['todos', 'Cumprida', 'Parcialmente cumprida', 'Futura', 'Debatida'],
            description: 'Filtro opcional de status.'
          },
          limite: {
            type: 'INTEGER',
            description: 'Máximo de profecias retornadas (padrão 8, máximo 20).'
          }
        },
        required: ['consulta']
      }
    },
    {
      name: 'controlar_mapa',
      description: 'Consulta coordenadas GPS no gazetteer bíblico, calcula distâncias terrestres e dias de caminhada entre dois locais, lista locais de um livro ou abre o mapa interativo no local/rota desejado.',
      parameters: {
        type: 'OBJECT',
        properties: {
          acao: {
            type: 'STRING',
            enum: ['localizar', 'calcular_distancia', 'locais_do_livro', 'abrir_mapa', 'abrir_rota'],
            description: 'Operação geográfica a executar.'
          },
          local: {
            type: 'STRING',
            description: 'Nome do local principal (ex.: "Jerusalém", "Cafarnaum", "Filipos", "Vale de Elá").'
          },
          destino: {
            type: 'STRING',
            description: 'Nome do segundo local quando acao = "calcular_distancia" (ex.: "Atenas").'
          },
          livro: {
            type: 'STRING',
            description: 'Livro bíblico quando acao = "locais_do_livro" (ex.: "At", "Êx").'
          },
          rota_id: {
            type: 'STRING',
            description: 'Opcional: identificador ou nome aproximado de rota quando acao = "abrir_rota".'
          }
        },
        required: ['acao']
      }
    },
    {
      name: 'abrir_foto_aerea',
      description: 'Pesquisa e abre fotos aéreas históricas de 1925 (coleção Gustaf Dalman) ligadas a um local ou capítulo. Quando enviar_para_analise=true, anexa a imagem real para você inspecionar visualmente o relevo e a topografia.',
      parameters: {
        type: 'OBJECT',
        properties: {
          consulta: {
            type: 'STRING',
            description: 'Nome do local, número da prancha ou referência (ex.: "Megido", "Jerusalém", "Monte Carmelo", "1Sm 17").'
          },
          abrir_na_tela: {
            type: 'BOOLEAN',
            description: 'Se true, abre o visualizador de foto aérea na tela do app.'
          },
          enviar_para_analise: {
            type: 'BOOLEAN',
            description: 'Se true, carrega a imagem da prancha (em cache ou rede) e envia ao Gemini para inspeção visual topográfica.'
          }
        },
        required: ['consulta']
      }
    },
    {
      name: 'renderizar_visual',
      description: 'Renderiza um componente visual interativo rico dentro da resposta do assistente (tabela comparativa, quiasmo colorido, grafo de relações, mapa de calor, dossiê estruturado ou comparativo de medidas/moedas) com referências clicáveis.',
      parameters: {
        type: 'OBJECT',
        properties: {
          tipo: {
            type: 'STRING',
            enum: ['tabela', 'quiasmo', 'grafo', 'mapa_calor', 'dossie', 'medidas'],
            description: 'Tipo de componente visual a renderizar.'
          },
          titulo: {
            type: 'STRING',
            description: 'Título curto do cartão visual.'
          },
          dados_json: {
            type: 'STRING',
            description: 'String JSON válida com os dados do visual. Formatos: tabela={"colunas":[...],"linhas":[[...]]}; quiasmo={"centro":"...","linhas":[{"codigo":"A","nivel":0,"ref":"...","texto":"..."}]}; grafo={"nos":[{"id":"...","rotulo":"...","grupo":"aliado|opositor|neutro|central"}],"arestas":[{"de":"...","para":"...","rotulo":"..."}]}; mapa_calor={"colunas":[...],"linhas":[{"rotulo":"...","valores":[...]}]}; dossie={"secoes":[{"titulo":"...","conteudo":"...","refs":["Jo 1:1"]}]}; medidas={"itens":[{"original":"...","moderno":"...","contexto":"..."}]}.'
          }
        },
        required: ['tipo', 'titulo', 'dados_json']
      }
    },
    LIBRARY_TOOL_DECLARATION
  ];

  if (autoControlUi) {
    declarations.push({
      name: 'controlar_interface_app',
      description: 'Controla diretamente a tela do aplicativo: navega o leitor bíblico para uma referência, abre um módulo do Estúdio Visual (incl. MACULA), abre o painel linguístico MACULA de um versículo, abre a árvore genealógica de uma pessoa, abre a linha do tempo, abre um verbete no dicionário ou abre o painel de comentários.',
      parameters: {
        type: 'OBJECT',
        properties: {
          acao: {
            type: 'STRING',
            enum: [
              'ir_para_versiculo',
              'abrir_estudio_visual',
              'abrir_painel_macula',
              'abrir_dicionario',
              'abrir_comentario',
              'abrir_arvore_pessoa',
              'abrir_linha_tempo',
              'abrir_referencias_cruzadas'
            ],
            description: 'Ação de controle da interface.'
          },
          referencia: {
            type: 'STRING',
            description: 'Referência bíblica (ex.: "Jo 1:1", "Hb 11:1").'
          },
          termo_ou_nome: {
            type: 'STRING',
            description: 'Termo de dicionário/Strong ou nome da pessoa/evento.'
          },
          aba_estudio: {
            type: 'STRING',
            enum: ['words', 'macula', 'translations', 'atlas', 'arcs', 'compare', 'xray', 'cooc', 'numq', 'harmony', 'parables', 'miracles', 'prophecies', 'feasts', 'converter'],
            description: 'Aba específica quando acao = "abrir_estudio_visual".'
          },
          versao_biblia: {
            type: 'STRING',
            description: 'Opcional: sigla da tradução desejada ao navegar.'
          }
        },
        required: ['acao']
      }
    });
  }

  if (allowOpenWebLookup) {
    declarations.push({
      name: 'pesquisar_web_aberta',
      description: 'Pesquisa gratuita em tempo real na Wikipedia (PT e EN) para descobertas arqueológicas recentes, inscrições extrabíblicas (ex.: Prisma de Senaqueribe, Estela de Tel Dan, Pedra Moabita) e história antiga paralela ("Enquanto isso no Mundo"). Sempre retorna links de fonte.',
      parameters: {
        type: 'OBJECT',
        properties: {
          consulta: {
            type: 'STRING',
            description: 'Termo ou evento histórico/arqueológico (ex.: "Prisma de Senaqueribe", "Tel Dan Stele", "Tanque de Siloé escavações").'
          },
          idioma: {
            type: 'STRING',
            enum: ['pt', 'en', 'ambos'],
            description: 'Idioma da consulta (padrão "ambos").'
          },
          limite: {
            type: 'INTEGER',
            description: 'Máximo de artigos resumidos (padrão 3, máximo 5).'
          }
        },
        required: ['consulta']
      }
    });
  }

  // No Modo Tutor Socrático, mantém consultar_comentarios disponível apenas quando o usuário pedir para liberar,
  // reforçado pelo prompt de sistema (não removemos a declaração para não invalidar o cache de ferramentas).
  return declarations;
}

// FIM gemini-tools-schema.js
