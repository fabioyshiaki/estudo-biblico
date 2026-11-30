import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const THEOGRAPHIC_REPO_URL = 'https://github.com/robertrouse/theographic-bible-metadata.git';
const OUT_PAUL_FILE = path.resolve(process.cwd(), 'www/data/paul-journeys.json');
const OUT_LINKED_PLACES_FILE = path.resolve(process.cwd(), 'www/data/geo-linked-places.json');

// ============================================================================
// 1. ROTAS COMPLETAS DAS 4 VIAGENS DE PAULO (Atos 13–28 + Epístolas)
//    Cada parada traz coordenadas WGS84, modo do trecho anterior ('start'|'land'|'sea'),
//    referências de Atos, companheiros de viagem, cartas escritas e cartas endereçadas.
// ============================================================================
const PAUL_JOURNEYS = [
  {
    id: 'paul_1',
    order: 1,
    name: '1ª Viagem Missionária',
    shortName: '1ª Viagem',
    period: 'c. 46–48 d.C.',
    actsRange: 'At 13:1–14:28',
    actsStart: { book: 44, chapter: 13, verse: 1 },
    color: '#c0392b',
    summary: 'Enviados pela igreja de Antioquia da Síria, Paulo e Barnabé evangelizam Chipre e as cidades da Galácia do Sul (Pisídia e Licaônia), estabelecendo presbíteros em cada igreja.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Apóstolo aos gentios' },
      { name: 'Barnabé', originalName: 'Barnabas', note: 'Companheiro em toda a viagem' },
      { name: 'João Marcos', originalName: 'John Mark', note: 'Auxiliar de Antioquia até Perge (At 13:5,13)' }
    ],
    lettersWritten: [
      { book: 48, chapter: 1, verse: 1, label: 'Gálatas (possível datação antiga, c. 48–49 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 13, verse: 1, label: 'At 13:1–3' }],
        note: 'Igreja-mãe missionária onde o Espírito Santo separa Barnabé e Saulo para a obra.'
      },
      {
        seq: 2, name: 'Selêucia', nameEn: 'Seleucia', lat: 36.1250, lng: 35.9219,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 4, label: 'At 13:4' }],
        note: 'Porto mediterrâneo de Antioquia de onde embarcam para Chipre.'
      },
      {
        seq: 3, name: 'Salamina', nameEn: 'Salamis', lat: 35.1847, lng: 33.9025,
        province: 'Chipre', mode: 'sea',
        acts: [{ book: 44, chapter: 13, verse: 5, label: 'At 13:5' }],
        note: 'Anunciam a Palavra nas sinagogas judaicas com o auxílio de João Marcos.'
      },
      {
        seq: 4, name: 'Pafos', nameEn: 'Paphos', lat: 34.7575, lng: 32.4067,
        province: 'Chipre', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 6, label: 'At 13:6–12' }],
        note: 'Encontro com o procônsul Sérgio Paulo e confronto com o mago Elimas (Barjesus); Saulo passa a ser chamado Paulo.'
      },
      {
        seq: 5, name: 'Perge', nameEn: 'Perga', lat: 36.9608, lng: 30.8533,
        province: 'Panfília', mode: 'sea',
        acts: [{ book: 44, chapter: 13, verse: 13, label: 'At 13:13' }],
        note: 'Chegada à Ásia Menor; João Marcos se separa do grupo e retorna a Jerusalém.'
      },
      {
        seq: 6, name: 'Antioquia da Pisídia', nameEn: 'Pisidian Antioch', lat: 38.3056, lng: 31.1897,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 13, verse: 14, label: 'At 13:14–52' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Grande discurso na sinagoga; diante da rejeição de líderes locais, voltam-se abertamente aos gentios.'
      },
      {
        seq: 7, name: 'Icônio', nameEn: 'Iconium', lat: 37.8716, lng: 32.4846,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 1, label: 'At 14:1–5' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Muitos judeus e gregos creem com sinais e prodígios, mas uma conspiração força a saída para a Licaônia.'
      },
      {
        seq: 8, name: 'Listra', nameEn: 'Lystra', lat: 37.5750, lng: 32.2389,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 6, label: 'At 14:6–20' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Cura do aleijado de nascença; multidão tenta oferecer sacrifícios a Barnabé e Paulo; Paulo é apedrejado e sobrevive.'
      },
      {
        seq: 9, name: 'Derbe', nameEn: 'Derbe', lat: 37.3536, lng: 33.1642,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 20, label: 'At 14:20–21' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Fazem muitos discípulos e iniciam o retorno visitando novamente Listra, Icônio e Antioquia da Pisídia.'
      },
      {
        seq: 10, name: 'Atália', nameEn: 'Attalia', lat: 36.8841, lng: 30.7056,
        province: 'Panfília', mode: 'land',
        acts: [{ book: 44, chapter: 14, verse: 25, label: 'At 14:24–25' }],
        note: 'Após pregarem novamente em Perge, descem ao porto de Atália para embarcar de volta à Síria.'
      },
      {
        seq: 11, name: 'Antioquia da Síria (Retorno)', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 14, verse: 26, label: 'At 14:26–28' }],
        note: 'Relatam à igreja tudo o que Deus fizera abrindo aos gentios a porta da fé.'
      }
    ]
  },
  {
    id: 'paul_2',
    order: 2,
    name: '2ª Viagem Missionária',
    shortName: '2ª Viagem',
    period: 'c. 49–52 d.C.',
    actsRange: 'At 15:36–18:22',
    actsStart: { book: 44, chapter: 15, verse: 36 },
    color: '#1f6feb',
    summary: 'Após o Concílio de Jerusalém, Paulo e Silas revisitam as igrejas da Ásia Menor, recrutam Timóteo e atravessam o Mar Egeu para levar o Evangelho à Europa (Macedônia e Acaia).',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Líder da expedição' },
      { name: 'Silas', originalName: 'Silas', note: 'Companheiro desde Antioquia (At 15:40)' },
      { name: 'Timóteo', originalName: 'Timothy', note: 'Junta-se em Listra (At 16:1–3)' },
      { name: 'Lucas', originalName: 'Luke', note: 'Junta-se em Trôade até Filipos (At 16:10)' },
      { name: 'Áquila', originalName: 'Aquila', note: 'Colaborador em Corinto e viagem a Éfeso (At 18:2,18)' },
      { name: 'Priscila', originalName: 'Priscilla', note: 'Colaboradora em Corinto e viagem a Éfeso (At 18:2,18)' }
    ],
    lettersWritten: [
      { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses (escrita em Corinto, c. 50–51 d.C.)' },
      { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses (escrita em Corinto, c. 51 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 15, verse: 36, label: 'At 15:36–40' }],
        note: 'Paulo escolhe Silas e parte por terra através da Síria e da Cilícia.'
      },
      {
        seq: 2, name: 'Tarso', nameEn: 'Tarsus', lat: 36.9165, lng: 34.8952,
        province: 'Cilícia', mode: 'land',
        acts: [{ book: 44, chapter: 15, verse: 41, label: 'At 15:41' }],
        note: 'Passagem pela Cilícia, região natal de Paulo, confirmando as igrejas.'
      },
      {
        seq: 3, name: 'Derbe', nameEn: 'Derbe', lat: 37.3536, lng: 33.1642,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 1, label: 'At 16:1' }],
        note: 'Reencontro com os discípulos da 1ª viagem entregando as decisões de Jerusalém.'
      },
      {
        seq: 4, name: 'Listra', nameEn: 'Lystra', lat: 37.5750, lng: 32.2389,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 1, label: 'At 16:1–5' }],
        note: 'Timóteo, bem testemunhado pelos irmãos em Listra e Icônio, une-se à equipe.'
      },
      {
        seq: 5, name: 'Icônio', nameEn: 'Iconium', lat: 37.8716, lng: 32.4846,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 2, label: 'At 16:2–6' }],
        note: 'Atravessam a Frígia e a Galácia, guiados pelo Espírito Santo até a Mísia.'
      },
      {
        seq: 6, name: 'Trôade', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 8, label: 'At 16:8–10' }],
        note: 'Visão noturna do varão macedônio pedindo ajuda; Lucas passa a integrar a narrativa ("nós").'
      },
      {
        seq: 7, name: 'Samotrácia', nameEn: 'Samothrace', lat: 40.4833, lng: 25.5167,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 16, verse: 11, label: 'At 16:11' }],
        note: 'Escala insular na travessia direta de Trôade rumo à Europa.'
      },
      {
        seq: 8, name: 'Neápolis', nameEn: 'Neapolis', lat: 40.9396, lng: 24.4069,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 16, verse: 11, label: 'At 16:11' }],
        note: 'Porto de desembarque na Macedônia, ponto inicial da Via Egnatia na região.'
      },
      {
        seq: 9, name: 'Filipos', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 16, verse: 12, label: 'At 16:12–40' }],
        lettersAddressed: [{ book: 50, chapter: 1, verse: 1, label: 'Filipenses' }],
        note: 'Primeira igreja na Europa: conversão de Lídia, prisão de Paulo e Silas, terremoto e conversão do carcereiro.'
      },
      {
        seq: 10, name: 'Anfípolis', nameEn: 'Amphipolis', lat: 40.8244, lng: 23.8481,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1' }],
        note: 'Etapa pela Via Egnatia rumo a Tessalônica.'
      },
      {
        seq: 11, name: 'Apolônia', nameEn: 'Apollonia', lat: 40.6350, lng: 23.4850,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1' }],
        note: 'Segunda estação intermediária na Via Egnatia.'
      },
      {
        seq: 12, name: 'Tessalônica', nameEn: 'Thessalonica', lat: 40.6401, lng: 22.9444,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 1, label: 'At 17:1–9' }],
        lettersAddressed: [
          { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses' },
          { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses' }
        ],
        note: 'Prega três sábados na sinagoga; casa de Jasom é atacada durante tumulto na capital macedônica.'
      },
      {
        seq: 13, name: 'Bereia', nameEn: 'Berea', lat: 40.5244, lng: 22.2024,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 17, verse: 10, label: 'At 17:10–14' }],
        note: 'Os bereanos examinam diariamente as Escrituras para conferir a pregação.'
      },
      {
        seq: 14, name: 'Atenas', nameEn: 'Athens', lat: 37.9715, lng: 23.7257,
        province: 'Acaia', mode: 'sea',
        acts: [{ book: 44, chapter: 17, verse: 15, label: 'At 17:15–34' }],
        note: 'Discurso no Areópago diante de filósofos epicureus e estoicos sobre o Deus desconhecido.'
      },
      {
        seq: 15, name: 'Corinto', nameEn: 'Corinth', lat: 37.9056, lng: 22.8803,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 1, label: 'At 18:1–18' }],
        lettersWrittenHere: [
          { book: 52, chapter: 1, verse: 1, label: '1 Tessalonicenses' },
          { book: 53, chapter: 1, verse: 1, label: '2 Tessalonicenses' }
        ],
        lettersAddressed: [
          { book: 46, chapter: 1, verse: 1, label: '1 Coríntios' },
          { book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }
        ],
        note: 'Permanece 18 meses trabalhando com Áquila e Priscila; comparece diante do procônsul Gálio e escreve 1 e 2 Tessalonicenses.'
      },
      {
        seq: 16, name: 'Cencreia', nameEn: 'Cenchreae', lat: 37.8825, lng: 22.9897,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 18, label: 'At 18:18' }],
        note: 'Porto oriental de Corinto onde Paulo cumpre voto e embarca para a Síria com Priscila e Áquila.'
      },
      {
        seq: 17, name: 'Éfeso', nameEn: 'Ephesus', lat: 37.9411, lng: 27.3419,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 18, verse: 19, label: 'At 18:19–21' }],
        lettersAddressed: [{ book: 49, chapter: 1, verse: 1, label: 'Efésios' }],
        note: 'Breve visita à sinagoga; Priscila e Áquila permanecem na cidade e instruem Apolo.'
      },
      {
        seq: 18, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'sea',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22' }],
        note: 'Desembarque na Judeia antes de subir para saudar a igreja de Jerusalém.'
      },
      {
        seq: 19, name: 'Jerusalém', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22' }],
        note: 'Saúda a igreja-mãe em Jerusalém antes de descer para Antioquia.'
      },
      {
        seq: 20, name: 'Antioquia da Síria (Retorno)', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 22, label: 'At 18:22–23' }],
        note: 'Encerramento da 2ª viagem missionária.'
      }
    ]
  },
  {
    id: 'paul_3',
    order: 3,
    name: '3ª Viagem Missionária',
    shortName: '3ª Viagem',
    period: 'c. 53–57 d.C.',
    actsRange: 'At 18:23–21:17',
    actsStart: { book: 44, chapter: 18, verse: 23 },
    color: '#1b8a5a',
    summary: 'Centrada num ministério de cerca de três anos em Éfeso, seguido pela coleta para os santos em Jerusalém através da Macedônia e da Grécia, onde Paulo escreve suas grandes epístolas.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Apóstolo aos gentios' },
      { name: 'Timóteo', originalName: 'Timothy', note: 'Enviado à Macedônia e presente no retorno (At 19:22; 20:4)' },
      { name: 'Lucas', originalName: 'Luke', note: 'Acompanha de Filipos até Jerusalém (At 20:5–21:17)' },
      { name: 'Aristarco', originalName: 'Aristarchus', note: 'De Tessalônica (At 19:29; 20:4)' },
      { name: 'Tíquico', originalName: 'Tychicus', note: 'Da Ásia, delegação da coleta (At 20:4)' },
      { name: 'Trófimo', originalName: 'Trophimus', note: 'De Éfeso, acompanha até Jerusalém (At 20:4; 21:29)' },
      { name: 'Gaio', originalName: 'Gaius', note: 'De Derbe (At 20:4)' }
    ],
    lettersWritten: [
      { book: 46, chapter: 1, verse: 1, label: '1 Coríntios (escrita em Éfeso, c. 55 d.C.)' },
      { book: 47, chapter: 1, verse: 1, label: '2 Coríntios (escrita na Macedônia, c. 55–56 d.C.)' },
      { book: 45, chapter: 1, verse: 1, label: 'Romanos (escrita em Corinto, c. 57 d.C.)' }
    ],
    stops: [
      {
        seq: 1, name: 'Antioquia da Síria', nameEn: 'Antioch', lat: 36.2021, lng: 36.1604,
        province: 'Síria', mode: 'start',
        acts: [{ book: 44, chapter: 18, verse: 23, label: 'At 18:23' }],
        note: 'Partida para fortalecer os discípulos da Galácia e da Frígia.'
      },
      {
        seq: 2, name: 'Galácia e Frígia', nameEn: 'Galatia', lat: 38.6500, lng: 31.4000,
        province: 'Galácia', mode: 'land',
        acts: [{ book: 44, chapter: 18, verse: 23, label: 'At 18:23' }],
        lettersAddressed: [{ book: 48, chapter: 1, verse: 1, label: 'Gálatas' }],
        note: 'Percorre sistematicamente a região fortalecendo todas as comunidades.'
      },
      {
        seq: 3, name: 'Éfeso', nameEn: 'Ephesus', lat: 37.9411, lng: 27.3419,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 19, verse: 1, label: 'At 19:1–41' }],
        lettersWrittenHere: [{ book: 46, chapter: 1, verse: 1, label: '1 Coríntios' }],
        lettersAddressed: [
          { book: 49, chapter: 1, verse: 1, label: 'Efésios' },
          { book: 54, chapter: 1, verse: 1, label: '1 Timóteo' },
          { book: 55, chapter: 1, verse: 1, label: '2 Timóteo' }
        ],
        note: 'Ensina diariamente na escola de Tirano por dois anos; toda a província da Ásia ouve o Evangelho; tumulto dos ourives de Ártemis.'
      },
      {
        seq: 4, name: 'Trôade', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'land',
        acts: [
          { book: 44, chapter: 20, verse: 1, label: 'At 20:1' },
          { book: 47, chapter: 2, verse: 12, label: '2Co 2:12–13' }
        ],
        note: 'Porta aberta para o Evangelho enquanto aguarda notícias de Tito sobre Corinto.'
      },
      {
        seq: 5, name: 'Filipos (Macedônia)', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 1, label: 'At 20:1–2' }],
        lettersWrittenHere: [{ book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }],
        lettersAddressed: [{ book: 50, chapter: 1, verse: 1, label: 'Filipenses' }],
        note: 'Reencontra Tito na Macedônia e escreve 2 Coríntios; organiza a oferta para Jerusalém.'
      },
      {
        seq: 6, name: 'Corinto', nameEn: 'Corinth', lat: 37.9056, lng: 22.8803,
        province: 'Acaia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 2, label: 'At 20:2–3' }],
        lettersWrittenHere: [{ book: 45, chapter: 1, verse: 1, label: 'Romanos' }],
        lettersAddressed: [
          { book: 46, chapter: 1, verse: 1, label: '1 Coríntios' },
          { book: 47, chapter: 1, verse: 1, label: '2 Coríntios' }
        ],
        note: 'Passa três meses na Grécia e dita a Epístola aos Romanos (Rm 16:22–23); uma cilada muda sua rota de retorno para a Macedônia.'
      },
      {
        seq: 7, name: 'Filipos (Retorno)', nameEn: 'Philippi', lat: 41.0131, lng: 24.2869,
        province: 'Macedônia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 3, label: 'At 20:3–6' }],
        note: 'Celebra os dias dos Pães Asmos e navega com Lucas de volta a Trôade.'
      },
      {
        seq: 8, name: 'Trôade (Retorno)', nameEn: 'Troas', lat: 39.7506, lng: 26.1567,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 6, label: 'At 20:6–12' }],
        note: 'Partir do pão no primeiro dia da semana; queda e restauração do jovem Êutico.'
      },
      {
        seq: 9, name: 'Assos', nameEn: 'Assos', lat: 39.4906, lng: 26.3369,
        province: 'Ásia', mode: 'land',
        acts: [{ book: 44, chapter: 20, verse: 13, label: 'At 20:13–14' }],
        note: 'Paulo caminha por terra até Assos e reembarca com os companheiros.'
      },
      {
        seq: 10, name: 'Mitilene', nameEn: 'Mitylene', lat: 39.1072, lng: 26.5547,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 14, label: 'At 20:14' }],
        note: 'Navegação costeira pela ilha de Lesbos rumo ao sul.'
      },
      {
        seq: 11, name: 'Samos', nameEn: 'Samos', lat: 37.7548, lng: 26.9778,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 15, label: 'At 20:15' }],
        note: 'Passagem por Quios e parada em Samos antes de Mileto.'
      },
      {
        seq: 12, name: 'Mileto', nameEn: 'Miletus', lat: 37.5308, lng: 27.2783,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 20, verse: 15, label: 'At 20:15–38' }],
        note: 'Emocionante discurso de despedida aos presbíteros de Éfeso.'
      },
      {
        seq: 13, name: 'Cós', nameEn: 'Cos', lat: 36.8933, lng: 27.2889,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1' }],
        note: 'Rota direta entre as ilhas do Dodecaneso.'
      },
      {
        seq: 14, name: 'Rodes', nameEn: 'Rhodes', lat: 36.4430, lng: 28.2278,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1' }],
        note: 'Escala portuária estratégica no sudeste do Egeu.'
      },
      {
        seq: 15, name: 'Pátara', nameEn: 'Patara', lat: 36.2603, lng: 29.3142,
        province: 'Lícia', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 1, label: 'At 21:1–2' }],
        note: 'Trocam para um navio de travessia em alto-mar com destino à Fenícia.'
      },
      {
        seq: 16, name: 'Tiro', nameEn: 'Tyre', lat: 33.2705, lng: 35.1966,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 3, label: 'At 21:3–6' }],
        note: 'Sete dias com os discípulos e oração ajoelhados na praia.'
      },
      {
        seq: 17, name: 'Ptolemaida', nameEn: 'Ptolemais', lat: 32.9278, lng: 35.0818,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 21, verse: 7, label: 'At 21:7' }],
        note: 'Último trecho marítimo antes de seguir para Cesareia.'
      },
      {
        seq: 18, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 21, verse: 8, label: 'At 21:8–14' }],
        note: 'Hóspedes na casa de Filipe, o evangelista; profecia de Ágabo sobre a prisão em Jerusalém.'
      },
      {
        seq: 19, name: 'Jerusalém', nameEn: 'Jerusalem', lat: 31.7781, lng: 35.2353,
        province: 'Judeia', mode: 'land',
        acts: [{ book: 44, chapter: 21, verse: 15, label: 'At 21:15–36' }],
        note: 'Entrega da coleta aos irmãos, recepção por Tiago e prisão no Templo.'
      }
    ]
  },
  {
    id: 'paul_rome',
    order: 4,
    name: 'Viagem de Paulo a Roma',
    shortName: 'Viagem a Roma',
    period: 'c. 59–60 d.C.',
    actsRange: 'At 27:1–28:31',
    actsStart: { book: 44, chapter: 27, verse: 1 },
    color: '#7c3aed',
    summary: 'Após apelar para César em Cesareia, Paulo navega como prisioneiro sob escolta do centurião Júlio, sobrevive ao naufrágio em Malta e prega o Reino de Deus na capital do Império Romano.',
    companions: [
      { name: 'Paulo', originalName: 'Paul', note: 'Prisioneiro apelando a César' },
      { name: 'Lucas', originalName: 'Luke', note: 'Testemunha ocular de toda a travessia (At 27:1)' },
      { name: 'Aristarco', originalName: 'Aristarchus', note: 'Macedônio de Tessalônica (At 27:2)' },
      { name: 'Júlio', originalName: 'Julius', note: 'Centurião da corte imperial (At 27:1,43)' }
    ],
    lettersWritten: [
      { book: 49, chapter: 1, verse: 1, label: 'Efésios (Epístola da Prisão, Roma)' },
      { book: 50, chapter: 1, verse: 1, label: 'Filipenses (Epístola da Prisão, Roma)' },
      { book: 51, chapter: 1, verse: 1, label: 'Colossenses (Epístola da Prisão, Roma)' },
      { book: 57, chapter: 1, verse: 1, label: 'Filemom (Epístola da Prisão, Roma)' }
    ],
    stops: [
      {
        seq: 1, name: 'Cesareia', nameEn: 'Caesarea', lat: 32.5000, lng: 34.8917,
        province: 'Judeia', mode: 'start',
        acts: [{ book: 44, chapter: 27, verse: 1, label: 'At 27:1–2' }],
        note: 'Após dois anos preso sob Félix e Festo (e defesa diante de Agripa), Paulo embarca num navio de Adramítio.'
      },
      {
        seq: 2, name: 'Sidom', nameEn: 'Sidon', lat: 33.5606, lng: 35.3758,
        province: 'Síria', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 3, label: 'At 27:3' }],
        note: 'Júlio trata Paulo com humanidade, permitindo que visite os amigos locais.'
      },
      {
        seq: 3, name: 'Mirra', nameEn: 'Myra', lat: 36.2591, lng: 29.9853,
        province: 'Lícia', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 5, label: 'At 27:5–6' }],
        note: 'Navegando ao abrigo de Chipre, transferem-se para um cargueiro alexandrino de trigo rumo à Itália.'
      },
      {
        seq: 4, name: 'Cnido', nameEn: 'Cnidus', lat: 36.6861, lng: 27.3750,
        province: 'Ásia', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 7, label: 'At 27:7' }],
        note: 'Ventos contrários impedem a rota direta pelo norte de Creta.'
      },
      {
        seq: 5, name: 'Salmone', nameEn: 'Salmone', lat: 35.1980, lng: 26.3110,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 7, label: 'At 27:7' }],
        note: 'Contornam o cabo oriental de Creta buscando abrigo no litoral sul.'
      },
      {
        seq: 6, name: 'Bons Portos', nameEn: 'Fair Havens', lat: 34.9267, lng: 24.8056,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 8, label: 'At 27:8–12' }],
        note: 'Paulo adverte contra prosseguir no outono, mas a tripulação decide tentar alcançar Fenice.'
      },
      {
        seq: 7, name: 'Cauda', nameEn: 'Cauda', lat: 34.8350, lng: 24.0850,
        province: 'Creta', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 16, label: 'At 27:14–26' }],
        note: 'A tempestade Euroaquilão arrasta o navio por 14 dias no Mar Adriático; um anjo assegura a Paulo que todos sobreviverão.'
      },
      {
        seq: 8, name: 'Malta', nameEn: 'Malta', lat: 35.9375, lng: 14.3754,
        province: 'Sicília', mode: 'sea',
        acts: [{ book: 44, chapter: 27, verse: 27, label: 'At 27:27–28:11' }],
        note: 'Naufrágio com todos os 276 ocupantes salvos; episódio da víbora e cura do pai de Públio durante os 3 meses de inverno.'
      },
      {
        seq: 9, name: 'Siracusa', nameEn: 'Syracuse', lat: 37.0755, lng: 15.2866,
        province: 'Sicília', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 12, label: 'At 28:12' }],
        note: 'Retomada da viagem na primavera num navio de Alexandria; parada de três dias na Sicília.'
      },
      {
        seq: 10, name: 'Régio', nameEn: 'Rhegium', lat: 38.1113, lng: 15.6476,
        province: 'Itália', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 13, label: 'At 28:13' }],
        note: 'Passagem pelo Estreito de Messina com vento sul favorável.'
      },
      {
        seq: 11, name: 'Putéoli', nameEn: 'Puteoli', lat: 40.8240, lng: 14.1223,
        province: 'Itália', mode: 'sea',
        acts: [{ book: 44, chapter: 28, verse: 13, label: 'At 28:13–14' }],
        note: 'Desembarque definitivo na Itália; recebidos por cristãos locais por sete dias.'
      },
      {
        seq: 12, name: 'Praça de Ápio', nameEn: 'Forum of Appius', lat: 41.4517, lng: 13.0283,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 15, label: 'At 28:15' }],
        note: 'Irmãos de Roma vêm ao encontro de Paulo pela Via Ápia, dando-lhe ânimo.'
      },
      {
        seq: 13, name: 'Três Vendas', nameEn: 'Three Taverns', lat: 41.5861, lng: 12.8783,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 15, label: 'At 28:15' }],
        note: 'Segundo grupo de irmãos romanos acolhe Paulo na reta final da Via Ápia.'
      },
      {
        seq: 14, name: 'Roma', nameEn: 'Rome', lat: 41.8902, lng: 12.4922,
        province: 'Itália', mode: 'land',
        acts: [{ book: 44, chapter: 28, verse: 16, label: 'At 28:16–31' }],
        lettersWrittenHere: [
          { book: 49, chapter: 1, verse: 1, label: 'Efésios' },
          { book: 50, chapter: 1, verse: 1, label: 'Filipenses' },
          { book: 51, chapter: 1, verse: 1, label: 'Colossenses' },
          { book: 57, chapter: 1, verse: 1, label: 'Filemom' }
        ],
        lettersAddressed: [{ book: 45, chapter: 1, verse: 1, label: 'Romanos' }],
        note: 'Dois anos em casa alugada sob guarda militar, pregando o Reino de Deus e ensinando acerca do Senhor Jesus Cristo com toda ousadia.'
      }
    ]
  }
];

// ============================================================================
// 2. PROVÍNCIAS ROMANAS DO SÉCULO I (polígonos georreferenciados simplificados)
// ============================================================================
const ROMAN_PROVINCES = [
  {
    id: 'italia', name: 'Itália', capital: 'Roma', color: '#8e44ad',
    labelAt: [42.0, 13.3],
    polygon: [[44.2, 10.0], [43.5, 13.7], [41.5, 16.2], [38.0, 16.0], [38.2, 15.2], [40.7, 13.9], [41.9, 12.2], [44.2, 10.0]]
  },
  {
    id: 'sicilia', name: 'Sicília', capital: 'Siracusa', color: '#9b59b6',
    labelAt: [37.5, 14.2],
    polygon: [[38.2, 12.5], [38.3, 15.6], [36.7, 15.2], [37.0, 13.5], [38.2, 12.5]]
  },
  {
    id: 'macedonia', name: 'Macedônia', capital: 'Tessalônica', color: '#2980b9',
    labelAt: [40.9, 22.8],
    polygon: [[41.9, 20.5], [41.6, 24.9], [40.2, 24.4], [39.9, 22.7], [40.0, 20.2], [41.9, 20.5]]
  },
  {
    id: 'achaia', name: 'Acaia', capital: 'Corinto', color: '#3498db',
    labelAt: [38.1, 22.6],
    polygon: [[39.8, 20.8], [39.4, 23.3], [37.6, 24.2], [36.5, 22.5], [37.8, 21.1], [39.8, 20.8]]
  },
  {
    id: 'creta', name: 'Creta', capital: 'Gortina', color: '#16a085',
    labelAt: [35.2, 24.9],
    polygon: [[35.6, 23.5], [35.4, 26.3], [34.9, 26.1], [35.0, 23.5], [35.6, 23.5]]
  },
  {
    id: 'asia', name: 'Ásia (Ásia Menor)', capital: 'Éfeso', color: '#27ae60',
    labelAt: [38.5, 28.1],
    polygon: [[40.2, 26.1], [40.0, 29.8], [37.1, 29.9], [36.6, 27.3], [38.5, 26.2], [40.2, 26.1]]
  },
  {
    id: 'galatia', name: 'Galácia (e Pisídia/Licaônia)', capital: 'Ancira', color: '#d35400',
    labelAt: [38.6, 32.3],
    polygon: [[40.5, 30.2], [40.2, 34.4], [37.2, 33.7], [37.4, 30.6], [39.0, 29.9], [40.5, 30.2]]
  },
  {
    id: 'pamphylia_lycia', name: 'Lícia e Panfília', capital: 'Perge / Mirra', color: '#e67e22',
    labelAt: [36.7, 30.4],
    polygon: [[37.3, 28.8], [37.2, 32.2], [36.1, 31.8], [36.1, 29.0], [37.3, 28.8]]
  },
  {
    id: 'cilicia', name: 'Cilícia', capital: 'Tarso', color: '#c0392b',
    labelAt: [36.9, 34.7],
    polygon: [[37.6, 32.4], [37.4, 36.4], [36.5, 36.1], [36.2, 33.0], [37.6, 32.4]]
  },
  {
    id: 'cyprus', name: 'Chipre', capital: 'Pafos', color: '#f39c12',
    labelAt: [35.0, 33.2],
    polygon: [[35.7, 34.6], [34.6, 33.1], [35.0, 32.2], [35.4, 33.6], [35.7, 34.6]]
  },
  {
    id: 'syria', name: 'Síria', capital: 'Antioquia', color: '#e74c3c',
    labelAt: [35.1, 36.8],
    polygon: [[37.2, 35.9], [36.9, 38.5], [33.1, 37.3], [33.1, 35.1], [36.2, 35.8], [37.2, 35.9]]
  },
  {
    id: 'judea', name: 'Judeia (e Galileia/Samaria)', capital: 'Cesareia / Jerusalém', color: '#1abc9c',
    labelAt: [31.9, 35.2],
    polygon: [[33.2, 35.0], [33.1, 35.9], [31.0, 35.7], [31.1, 34.3], [32.6, 34.8], [33.2, 35.0]]
  },
  {
    id: 'egypt', name: 'Egito', capital: 'Alexandria', color: '#b7950b',
    labelAt: [30.1, 31.3],
    polygon: [[31.5, 29.3], [31.2, 33.3], [27.5, 33.5], [27.5, 29.5], [31.5, 29.3]]
  }
];

// ============================================================================
// 3. PRINCIPAIS ESTRADAS ROMANAS ANTIGAS PERCORRIDAS POR PAULO
// ============================================================================
const ROMAN_ROADS = [
  {
    id: 'via_egnatia',
    name: 'Via Egnatia',
    note: 'Principal estrada imperial ligando o Mar Adriático à Trácia; percorrida por Paulo entre Neápolis, Filipos, Anfípolis, Apolônia e Tessalônica (At 16–17).',
    coords: [[41.32, 19.45], [41.11, 20.80], [40.80, 21.40], [40.6401, 22.9444], [40.6350, 23.4850], [40.8244, 23.8481], [41.0131, 24.2869], [40.9396, 24.4069], [41.05, 26.30]]
  },
  {
    id: 'via_appia',
    name: 'Via Ápia (Via Appia)',
    note: 'Estrada consular romana percorrida por Paulo de Putéoli, Praça de Ápio e Três Vendas até Roma (At 28:13–16).',
    coords: [[40.8240, 14.1223], [41.10, 13.85], [41.29, 13.25], [41.4517, 13.0283], [41.5861, 12.8783], [41.8902, 12.4922]]
  },
  {
    id: 'via_sebaste',
    name: 'Via Sebaste (Ásia Menor)',
    note: 'Rede rodoviária da Galácia e Pisídia ligando Perge, Antioquia da Pisídia, Icônio, Listra e Derbe (1ª e 2ª viagens).',
    coords: [[36.9608, 30.8533], [37.75, 30.65], [38.3056, 31.1897], [37.8716, 32.4846], [37.5750, 32.2389], [37.3536, 33.1642], [37.18, 34.78], [36.9165, 34.8952], [36.2021, 36.1604]]
  },
  {
    id: 'asia_royal_road',
    name: 'Estrada Ocidental da Ásia (Éfeso–Trôade–Laodiceia)',
    note: 'Corredor que ligava Éfeso às Sete Igrejas do Apocalipse, ao vale do Lico (Colossos/Laodiceia) e ao porto de Trôade.',
    coords: [[39.7506, 26.1567], [39.4906, 26.3369], [39.1325, 27.1842], [38.4237, 27.1428], [37.9411, 27.3419], [37.8358, 29.1086], [38.3056, 31.1897]]
  },
  {
    id: 'via_maris',
    name: 'Via Maris / Estrada Costeira do Levante',
    note: 'Rota costeira milenar conectando Antioquia, Tiro, Ptolemaida, Cesareia e o acesso a Jerusalém e ao Egito.',
    coords: [[36.2021, 36.1604], [34.88, 35.88], [33.5606, 35.3758], [33.2705, 35.1966], [32.9278, 35.0818], [32.5000, 34.8917], [31.7781, 35.2353]]
  }
];

function findGeoFiles(rootDir) {
  const geoDir = path.join(rootDir, 'geo');
  if (!fs.existsSync(geoDir)) return [];
  const results = [];
  const queue = [geoDir];
  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        queue.push(full);
      } else if (ent.isFile() && /\.(?:geojson|json)$/i.test(ent.name)) {
        results.push(full);
      }
    }
  }
  return results;
}

function simplifyCoordsRing(coords, maxPts = 24) {
  if (!Array.isArray(coords) || coords.length <= maxPts) return coords;
  const step = Math.max(1, Math.floor(coords.length / maxPts));
  const out = [];
  for (let i = 0; i < coords.length; i += step) {
    out.push(coords[i]);
  }
  const last = coords[coords.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function roundCoordPair(pair) {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const lon = Number(pair[0]);
  const lat = Number(pair[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return [Math.round(lon * 10000) / 10000, Math.round(lat * 10000) / 10000];
}

function compactGeometry(geom) {
  if (!geom || typeof geom !== 'object' || !geom.type) return null;
  if (geom.type === 'Point') {
    const pt = roundCoordPair(geom.coordinates);
    return pt ? { type: 'Point', coordinates: pt } : null;
  }
  if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
    const line = simplifyCoordsRing(geom.coordinates, 36).map(roundCoordPair).filter(Boolean);
    return line.length >= 2 ? { type: 'LineString', coordinates: line } : null;
  }
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    const ring = simplifyCoordsRing(geom.coordinates[0], 28).map(roundCoordPair).filter(Boolean);
    return ring.length >= 4 ? { type: 'Polygon', coordinates: [ring] } : null;
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const polys = [];
    for (const poly of geom.coordinates.slice(0, 4)) {
      if (Array.isArray(poly) && Array.isArray(poly[0])) {
        const ring = simplifyCoordsRing(poly[0], 22).map(roundCoordPair).filter(Boolean);
        if (ring.length >= 4) polys.push([ring]);
      }
    }
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

function extractLinkedPlacesSummary(geojsonPath) {
  if (!geojsonPath || !fs.existsSync(geojsonPath)) {
    return {
      v: 1,
      source: 'Theographic Linked Places Format (fallback)',
      totalFeatures: 0,
      nonPointFeatures: [],
      historicalVariants: {}
    };
  }

  const parsed = JSON.parse(fs.readFileSync(geojsonPath, 'utf8'));
  const features = Array.isArray(parsed && parsed.features) ? parsed.features : [];
  const nonPointFeatures = [];
  const historicalVariants = {};

  for (const feat of features) {
    if (!feat || typeof feat !== 'object') continue;
    const props = feat.properties || {};
    const title = String(props.title || props.name || '').trim();
    if (!title) continue;

    // Captura variantes históricas de nomes com idioma/época quando presentes no Linked Places Format
    const rawNames = Array.isArray(feat.names) ? feat.names : (Array.isArray(props.names) ? props.names : []);
    const variants = [];
    const seenVar = new Set([title.toLowerCase()]);
    for (const item of rawNames) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (clean && !seenVar.has(clean.toLowerCase())) {
          seenVar.add(clean.toLowerCase());
          variants.push({ name: clean });
        }
      } else if (item && typeof item === 'object') {
        const nm = String(item.toponym || item.name || '').trim();
        if (!nm || seenVar.has(nm.toLowerCase())) continue;
        seenVar.add(nm.toLowerCase());
        const entry = { name: nm };
        if (item.lang) entry.lang = String(item.lang).trim();
        if (item.citation && item.citation.label) entry.source = String(item.citation.label).trim();
        variants.push(entry);
      }
    }

    if (variants.length) {
      historicalVariants[title.toLowerCase()] = variants.slice(0, 8);
    }

    // Preserva geometrias não-pontuais (polígonos/linhas de regiões, rios, mares) para renderizar no Leaflet
    const geom = feat.geometry;
    if (geom && geom.type && geom.type !== 'Point') {
      const compact = compactGeometry(geom);
      if (compact) {
        nonPointFeatures.push({
          title,
          featureType: String(props.featureType || props.type || '').trim(),
          geometry: compact
        });
      }
    }
  }

  return {
    v: 1,
    source: 'Theographic Bible Metadata — Linked Places Format (CC BY-SA 4.0)',
    rawUrl: 'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/geo/bible-places.geojson',
    totalFeatures: features.length,
    nonPointCount: nonPointFeatures.length,
    variantPlaceCount: Object.keys(historicalVariants).length,
    nonPointFeatures,
    historicalVariants
  };
}

function writeSafeJson(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(payload);
  fs.writeFileSync(filePath, text, 'utf8');
  return (Buffer.byteLength(text, 'utf8') / 1024).toFixed(1);
}

function buildGeoLayers() {
  let tmpDir = '';
  let discoveredGeoFiles = [];
  let linkedPlacesPayload = {
    v: 1,
    source: 'Theographic Linked Places Format (fallback)',
    rawUrl: 'https://raw.githubusercontent.com/robertrouse/theographic-bible-metadata/master/geo/bible-places.geojson',
    totalFeatures: 0,
    nonPointCount: 0,
    variantPlaceCount: 0,
    nonPointFeatures: [],
    historicalVariants: {}
  };

  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theographic-geo-'));
    console.log('[build-geo-layers] Clonando pasta geo/ de Theographic Bible Metadata...');
    execFileSync('git', ['clone', '--depth', '1', THEOGRAPHIC_REPO_URL, tmpDir], {
      stdio: 'pipe',
      timeout: 120000
    });

    discoveredGeoFiles = findGeoFiles(tmpDir);
    console.log(
      '[build-geo-layers] Arquivos encontrados em geo/:',
      discoveredGeoFiles.map((f) => path.relative(tmpDir, f)).join(', ') || 'nenhum'
    );

    const lpfPath = discoveredGeoFiles.find((f) => path.basename(f).toLowerCase() === 'bible-places.geojson');
    if (lpfPath) {
      linkedPlacesPayload = extractLinkedPlacesSummary(lpfPath);
    }
  } catch (err) {
    console.warn(
      `::warning::[build-geo-layers] Falha ao clonar Theographic geo/: ${err && err.message ? err.message : String(err)} — mantendo camadas curadas completas.`
    );
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (err) {
        // Ignora erro na remoção do temporário
      }
    }
  }

  const paulPayload = {
    v: 1,
    source: 'Atos dos Apóstolos + Theographic Bible Metadata / Viz.Bible (CC BY-SA 4.0)',
    discoveredRepoGeoFiles: discoveredGeoFiles.map((f) => path.basename(f)),
    journeys: PAUL_JOURNEYS,
    provinces: ROMAN_PROVINCES,
    roads: ROMAN_ROADS
  };

  const paulKb = writeSafeJson(OUT_PAUL_FILE, paulPayload);
  const lpfKb = writeSafeJson(OUT_LINKED_PLACES_FILE, linkedPlacesPayload);

  console.log(
    `[build-geo-layers] Gerado ${OUT_PAUL_FILE} (${paulKb} KB): ` +
    `${PAUL_JOURNEYS.length} viagens de Paulo, ${ROMAN_PROVINCES.length} províncias romanas, ${ROMAN_ROADS.length} estradas antigas.`
  );
  console.log(
    `[build-geo-layers] Gerado ${OUT_LINKED_PLACES_FILE} (${lpfKb} KB): ` +
    `${linkedPlacesPayload.totalFeatures} feições LPF, ${linkedPlacesPayload.nonPointCount} geometrias de área/linha, ${linkedPlacesPayload.variantPlaceCount} locais com variantes históricas.`
  );
}

buildGeoLayers();
