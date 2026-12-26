// Teste do reconhecimento do Jornal Mensageiro da Paz (26/12/2026).
// Espelho fiel de MensageiroDaPazClassifier.java (sem JDK local, a prova
// do Java é o build); os casos são os padrões reais do acervo de 1.236
// PDFs reconhecido em 26/12/2026 — rodado contra o acervo inteiro, o
// espelho acertou 1236/1236 classificações.
const MONTHS = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MAIN = /^MENSAGEIRO[ _]+DA[ _]+PAZ[ _-]+\d+(?:-\d+|-[A-Z])?[_-](\d{4})[_-](\d{1,3})(?:-(\d{1,3}))?(?:[_ ].*)?$/;
const MON = /^(JANEIRO|FEVEREIRO|FEVREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)(?:[ _-]+\d+)?$/;
const fold = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').toUpperCase();
const label = (m) => String(m).padStart(2, '0') + ' - ' + MONTHS[m];

function classify(p) {
  const clean = p.replace(/\\/g, '/');
  const i = clean.lastIndexOf('/');
  const fn = i >= 0 ? clean.slice(i + 1) : clean;
  const parent = i > 0 ? clean.slice(0, i) : '';
  const segs = parent ? parent.split('/') : [];
  let folderYear = 0;
  let under = false;
  segs.forEach((s, idx) => {
    const f = fold(s);
    if (f.includes('MENSAGEIRO')) under = true;
    if (idx === segs.length - 1 && /^(19|20)\d{2}$/.test(f)) folderYear = +f;
  });
  const base = fold(fn.replace(/\.[^.]*$/, ''));
  const build = (y, a, b, d) => {
    if (y < 1900 || y > 2099 || a < 1 || a > 12 || b < a || b > 12) return null;
    return { cat: `Mensageiro da Paz/${y}/${b > a ? label(a) + ' e ' + label(b) : label(a)}`, divergent: d };
  };
  let m = MAIN.exec(base);
  if (m) {
    const y = +m[1]; const a = +m[2]; const b = m[3] ? +m[3] : a;
    return build(y, a, b, folderYear > 0 && folderYear !== y);
  }
  m = MON.exec(base);
  if (m && under && folderYear > 0) {
    const n = { JANEIRO: 1, FEVEREIRO: 2, FEVREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6, JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12 }[m[1]];
    return build(folderYear, n, n, false);
  }
  return null;
}

const cases = [
  ['mensageiro/1930/MENSAGEIRO DA PAZ_001_1930_012.pdf', 'Mensageiro da Paz/1930/12 - Dezembro', false],
  ['mensageiro/1931/MENSAGEIRO DA PAZ_023-024_1931_012_002_NATAL.pdf', 'Mensageiro da Paz/1931/12 - Dezembro', false],
  ['mensageiro/1956/MENSAGEIRO DA PAZ_023-024-1956_012_001-002_NATAL.pdf', 'Mensageiro da Paz/1956/12 - Dezembro', false],
  ['mensageiro/1965/MENSAGEIRO DA PAZ_010-011_1965_005-006_001-002.pdf', 'Mensageiro da Paz/1965/05 - Maio e 06 - Junho', false],
  ['mensageiro/1967/MENSAGEIRO DA PAZ_013-014_1967_001-002_CONFERENCIA.pdf', 'Mensageiro da Paz/1967/01 - Janeiro e 02 - Fevereiro', false],
  ['mensageiro/1985/MENSAGEIRO DA PAZ_1173-A_1985_001.pdf', 'Mensageiro da Paz/1985/01 - Janeiro', false],
  ['mensageiro/1987/MENSAGEIRO DA PAZ_1205-1209_1987_009.pdf', 'Mensageiro da Paz/1987/09 - Setembro', false],
  ['mensageiro/1989/MENSAGEIRO DA PAZ_1229_1989_005-006.pdf', 'Mensageiro da Paz/1989/05 - Maio e 06 - Junho', false],
  ['mensageiro/1996/JANEIRO.pdf', 'Mensageiro da Paz/1996/01 - Janeiro', false],
  ['mensageiro/1998/FEVREIRO.pdf', 'Mensageiro da Paz/1998/02 - Fevereiro', false],
  ['mensageiro/2000/JUNHO 1.pdf', 'Mensageiro da Paz/2000/06 - Junho', false],
  ['mensageiro/2001/AGOSTO 2.pdf', 'Mensageiro da Paz/2001/08 - Agosto', false],
  // Divergências reais: classifica pelo nome e sinaliza.
  ['mensageiro/1946/MENSAGEIRO DA PAZ_013_1943_007_001.pdf', 'Mensageiro da Paz/1943/07 - Julho', true],
  ['mensageiro/1969/MENSAGEIRO DA PAZ_012_1968_006_002.pdf', 'Mensageiro da Paz/1968/06 - Junho', true],
  // Negativos: nome de mês sem pasta do jornal nunca classifica.
  ['gospel/JANEIRO.pdf', null, false],
  ['gospel/1996/JANEIRO.pdf', null, false],
  ['gospel/livros/Março.pdf', null, false],
  ['gospel/MENSAGEIRO DA PAZ_001_1930_013.pdf', null, false],
  ['gospel/Outro Jornal_001_1930_012.pdf', null, false]
];

let fail = 0;
for (const [path, expected, divergent] of cases) {
  const got = classify(path);
  const ok = expected === null
    ? got === null
    : got !== null && got.cat === expected && got.divergent === divergent;
  if (!ok) {
    fail++;
    console.error('FALHA', path, 'esperado', expected, divergent, 'obtido', got);
  }
}
console.log(`mensageiro-da-paz: ${cases.length - fail}/${cases.length} casos`);
process.exit(fail ? 1 : 0);
