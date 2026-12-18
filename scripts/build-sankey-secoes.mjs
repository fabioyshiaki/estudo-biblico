#!/usr/bin/env node
/**
 * Gera SankeySecoes.ebapp (Estúdio Visual → Sankey de Seções) a partir dos
 * dados públicos do OpenBible.info: como 20 traduções inglesas dividem cada
 * livro em seções (perícopes). Cada fluxo = seção que começa num versículo,
 * termina noutro e é seguida pela seção do versículo seguinte; o número é
 * quantas das 20 traduções têm exatamente essa seção.
 * Fonte: https://www.openbible.info/labs/bible-section-sankeys/
 * Dados: https://a.openbible.info/data/bible-section-counts.txt (CC BY)
 * Uso: node scripts/build-sankey-secoes.mjs [caminho-de-saida]
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SOURCE_URL = 'https://a.openbible.info/data/bible-section-counts.txt';
// Códigos da fonte na ordem canônica 1..66 (ids de www/js/core/canon.js).
const BOOK_CODES = [
  'Gen', 'Exod', 'Lev', 'Num', 'Deut', 'Josh', 'Judg', 'Ruth', '1Sam', '2Sam',
  '1Kgs', '2Kgs', '1Chr', '2Chr', 'Ezra', 'Neh', 'Esth', 'Job', 'Ps', 'Prov',
  'Eccl', 'Song', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos', 'Joel', 'Amos',
  'Obad', 'Jonah', 'Mic', 'Nah', 'Hab', 'Zeph', 'Hag', 'Zech', 'Mal', 'Matt',
  'Mark', 'Luke', 'John', 'Acts', 'Rom', '1Cor', '2Cor', 'Gal', 'Eph', 'Phil',
  'Col', '1Thess', '2Thess', '1Tim', '2Tim', 'Titus', 'Phlm', 'Heb', 'Jas',
  '1Pet', '2Pet', '1John', '2John', '3John', 'Jude', 'Rev'
];

function parseRef(ref) {
  const m = String(ref || '').match(/^(.+)\.(\d+)\.(\d+)$/);
  if (!m) throw new Error(`Referência inesperada na fonte: ${ref}`);
  return { code: m[1], chapter: Number(m[2]), verse: Number(m[3]) };
}

async function main() {
  const outPath = process.argv[2]
    || join(homedir(), 'workspace/your_files/SankeySecoes.ebapp');
  const res = await fetch(SOURCE_URL);
  if (!res.ok) throw new Error(`Download falhou: HTTP ${res.status} ${SOURCE_URL}`);
  const text = await res.text();

  const books = BOOK_CODES.map((code, i) => ({ id: i + 1, codigoFonte: code, fluxos: [] }));
  const byCode = new Map(books.map((b) => [b.codigoFonte, b]));
  let total = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [startRef, endRef, nextRef, countRaw] = line.split('\t');
    const start = parseRef(startRef);
    const end = parseRef(endRef);
    const next = parseRef(nextRef);
    const count = Number(countRaw);
    const book = byCode.get(start.code);
    if (!book || end.code !== start.code || next.code !== start.code) {
      throw new Error(`Fluxo entre livros ou livro desconhecido: ${line}`);
    }
    if (!(count >= 1 && count <= 20)) throw new Error(`Contagem fora de 1..20: ${line}`);
    // [início cap, início ver, fim cap, fim ver, próximo cap, próximo ver, traduções]
    // próximo == fim só no último versículo do livro (nó "fim" do diagrama).
    book.fluxos.push([start.chapter, start.verse, end.chapter, end.verse,
      next.chapter, next.verse, count]);
    total += 1;
  }
  const empty = books.filter((b) => !b.fluxos.length);
  if (empty.length) throw new Error(`Livros sem fluxos: ${empty.map((b) => b.codigoFonte).join(', ')}`);
  books.forEach((b) => b.fluxos.sort((a, z) => a[0] - z[0] || a[1] - z[1] || a[4] - z[4] || a[5] - z[5]));

  const dados = {
    versao: 1,
    traducoes: 20,
    fonte: 'OpenBible.info — Bible Section (Pericopes) Sankey Diagrams',
    fonteUrl: 'https://www.openbible.info/labs/bible-section-sankeys/',
    dadosUrl: SOURCE_URL,
    licenca: 'CC BY (Creative Commons Attribution), conforme a página da fonte',
    nota: 'Divisões de seção de 20 traduções inglesas; referências na versificação da fonte, que pode divergir da ARC (ex.: títulos dos Salmos). Não é texto bíblico.',
    livros: books
  };
  const manifesto = {
    id: 'sankey-secoes',
    titulo: 'Sankey de Seções (perícopes)',
    livros: books.length,
    fluxos: total,
    traducoes: 20,
    fonte: dados.fonte,
    fonteUrl: dados.fonteUrl,
    licenca: dados.licenca,
    geradoEm: new Date().toISOString().slice(0, 10)
  };

  rmSync(outPath, { force: true });
  const db = new DatabaseSync(outPath);
  db.exec(`
    CREATE TABLE Details (title TEXT, description TEXT, abbreviation TEXT,
      information TEXT, version TEXT, publishDate TEXT, year TEXT,
      author TEXT, publisher TEXT, language TEXT, strongs INTEGER,
      rightToLeft INTEGER);
    CREATE TABLE EbAppMeta (chave TEXT PRIMARY KEY, valor TEXT);
    CREATE TABLE EbDados (chave TEXT, parte INTEGER, dados TEXT,
      PRIMARY KEY(chave, parte));
  `);
  const info = 'Diagramas de Sankey das seções (perícopes) dos 66 livros: altura da barra = '
    + 'quantas das 20 traduções inglesas têm título de seção naquele versículo; banda = onde '
    + 'a seção termina e qual seção vem depois. Rótulos em português (livros e referências no '
    + 'padrão ARC); as divisões são das traduções inglesas da fonte, não da ARC. '
    + 'Fonte dos dados: OpenBible.info, "Bible Section (Pericopes) Sankey Diagrams" '
    + '(https://www.openbible.info/labs/bible-section-sankeys/), arquivo '
    + 'bible-section-counts.txt, sob Creative Commons Attribution (CC BY). '
    + 'Alterações: reorganização compacta por livro para o Go Bible e rótulos pt-BR.';
  db.prepare('INSERT INTO Details VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'Sankey de Seções (perícopes)', info, 'SankeySecoes', info, '1.0',
    manifesto.geradoEm, manifesto.geradoEm.slice(0, 4),
    'OpenBible.info (dados, CC BY); Go Bible (módulo)', 'Go Bible', 'pt', 0, 0);
  const meta = db.prepare('INSERT INTO EbAppMeta VALUES (?,?)');
  meta.run('tipo', 'aplicacao');
  meta.run('id', 'sankey-secoes');
  meta.run('versao_esquema', '1');
  meta.run('licenca', 'CC BY');
  meta.run('aplicacao_destino', 'Estúdio Visual · Sankey de Seções');
  const put = db.prepare('INSERT INTO EbDados VALUES (?,?,?)');
  for (const [key, value] of [['dados', dados], ['manifesto', manifesto]]) {
    const json = JSON.stringify(value);
    const CHUNK = 400000;
    for (let i = 0, parte = 0; i < json.length; i += CHUNK, parte += 1) {
      put.run(key, parte, json.slice(i, i + CHUNK));
    }
  }
  db.exec('VACUUM');
  db.close();

  const size = statSync(outPath).size;
  const sha = createHash('sha256').update(readFileSync(outPath)).digest('hex');
  console.log(JSON.stringify({ outPath, sizeBytes: size, sha256: sha, livros: books.length, fluxos: total }, null, 2));
}

main().catch((err) => { console.error(err.message); process.exit(1); });
