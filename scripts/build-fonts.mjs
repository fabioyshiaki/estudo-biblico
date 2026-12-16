// build-fonts.mjs — baixa as fontes OFL do design system (Inter, Literata e
// Noto Serif Hebrew) do Google Fonts para www/vendor/fonts/ no build.
//
// As fontes são binárias (woff2) e NÃO vão versionadas no repositório
// (www/vendor/fonts/*.woff2 está no .gitignore); quem as gera é este script,
// chamado pelo "prepare" do package.json: o `npm install` do workflow roda
// antes do `npx cap sync`, então as fontes entram no APK sem passo próprio
// no workflow. No CI (variável CI presente) falha de download derruba o
// build; local, sem internet, o prepare só avisa em pt-BR e não quebra o
// `npm install` — rodar `npm run prepare` com internet gera as fontes.
// As URLs são as versionadas do fonts.gstatic.com (estáveis) e cada arquivo
// é conferido por tamanho e SHA-256: se o Google trocar o arquivo, o build
// falha com mensagem clara em vez de embutir uma fonte diferente em silêncio.
//
// Subsets: os mesmos referenciados por www/css/tokens.css
// (latin, latin-ext e greek de Inter/Literata; hebrew de Noto Serif Hebrew),
// mais latin/latin-ext de Noto Serif Hebrew, que já acompanhavam o conjunto.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'www', 'vendor', 'fonts');

// Licença: SIL Open Font License 1.1 (Inter, Literata, Noto Serif Hebrew).
const FONTS = [
  {
    file: 'Inter-latin.woff2',
    url: 'https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2',
    bytes: 48368,
    sha256: '7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90',
  },
  {
    file: 'Inter-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7SUc.woff2',
    bytes: 85164,
    sha256: '8bfb02595f5ea5b0869793008207c2b3cd9f8bebb4760c53f761c23c5d80b110',
  },
  {
    file: 'Inter-greek.woff2',
    url: 'https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1pL7SUc.woff2',
    bytes: 18908,
    sha256: '3200c2fa36ae1ea9bf3090889e9c3fb97cab4422df551400eb46c2dca3c93ae3',
  },
  {
    file: 'Literata-latin.woff2',
    url: 'https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_HWTA.woff2',
    bytes: 85672,
    sha256: '7478e1920209e51dcc235d151d2056a0a6e3c54b4436f7030d256f231fe09b58',
  },
  {
    file: 'Literata-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J__WTFCW.woff2',
    bytes: 70804,
    sha256: '334990a82ce173e5169f5f0946c679f7d8c1ee8608eb29b56f85284802c712c9',
  },
  {
    file: 'Literata-greek.woff2',
    url: 'https://fonts.gstatic.com/s/literata/v40/or3PQ6P12-iJxAIgLa78DkTtAoDhk0oVpaK3YLanFLHpPf2TbLi4J_LWTFCW.woff2',
    bytes: 32004,
    sha256: '440c36e0fc081d064a111fac7eefbc5b8e0f9bc5ee1e108609b327b6936482d5',
  },
  {
    file: 'NotoSerifHebrew-hebrew.woff2',
    url: 'https://fonts.gstatic.com/s/notoserifhebrew/v30/k3k0o9MMPvpLmixYH7euCwmkS9DohjX1-kRyiqyBqIxnoLbp93i9IKrXKF_qVAwSMGo1v2Qx.woff2',
    bytes: 7808,
    sha256: '5fd3fc127fc1b627673a85979750526b70c2ac6feaecfadd3d2321d7dedc8585',
  },
  {
    file: 'NotoSerifHebrew-latin.woff2',
    url: 'https://fonts.gstatic.com/s/notoserifhebrew/v30/k3k0o9MMPvpLmixYH7euCwmkS9DohjX1-kRyiqyBqIxnoLbp93i9IKrXKF_qVAwSMGg1vw.woff2',
    bytes: 11852,
    sha256: 'c5446f84bec8038d6a644c83695cc8e97d2065c02504d78c42b509facc965414',
  },
  {
    file: 'NotoSerifHebrew-latin-ext.woff2',
    url: 'https://fonts.gstatic.com/s/notoserifhebrew/v30/k3k0o9MMPvpLmixYH7euCwmkS9DohjX1-kRyiqyBqIxnoLbp93i9IKrXKF_qVAwSMGY1v2Qx.woff2',
    bytes: 7024,
    sha256: 'd9969cb30026525ca06217edf7f64165a9aa473c9781d46387164c24c6797d45',
  },
];

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function confere(font, buffer) {
  if (buffer.length !== font.bytes) {
    throw new Error(
      `${font.file}: tamanho ${buffer.length} bytes, esperado ${font.bytes}. ` +
      'O arquivo no Google Fonts mudou; atualize bytes/sha256 em scripts/build-fonts.mjs.'
    );
  }
  const hash = sha256(buffer);
  if (hash !== font.sha256) {
    throw new Error(
      `${font.file}: SHA-256 ${hash}, esperado ${font.sha256}. ` +
      'O arquivo no Google Fonts mudou; atualize bytes/sha256 em scripts/build-fonts.mjs.'
    );
  }
}

async function baixa(font) {
  let ultimoErro = null;
  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await fetch(font.url, { signal: AbortSignal.timeout(30000) });
      if (!resposta.ok) {
        throw new Error(`HTTP ${resposta.status} ao baixar ${font.file} de ${font.url}`);
      }
      return Buffer.from(await resposta.arrayBuffer());
    } catch (erro) {
      ultimoErro = erro;
      if (tentativa < 3) {
        await new Promise((resolve) => { setTimeout(resolve, tentativa * 1000); });
      }
    }
  }
  throw new Error(`Não consegui baixar ${font.file} (${font.url}): ${ultimoErro.message}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let baixadas = 0;
  let reaproveitadas = 0;

  for (const font of FONTS) {
    const destino = path.join(OUT_DIR, font.file);
    if (fs.existsSync(destino)) {
      try {
        confere(font, fs.readFileSync(destino));
        reaproveitadas += 1;
        continue;
      } catch {
        // Arquivo local divergente: baixa de novo por cima.
      }
    }
    const buffer = await baixa(font);
    confere(font, buffer);
    const temporario = `${destino}.tmp`;
    fs.writeFileSync(temporario, buffer);
    fs.renameSync(temporario, destino);
    baixadas += 1;
    console.log(`Fonte baixada e conferida: ${font.file} (${font.bytes} bytes)`);
  }

  console.log(
    `Fontes prontas em www/vendor/fonts/: ${FONTS.length} arquivos ` +
    `(${baixadas} baixados, ${reaproveitadas} já estavam conferidos).`
  );
}

main().catch((erro) => {
  const viaPrepare = process.argv.includes('--prepare');
  const noCI = Boolean(process.env.CI);
  if (viaPrepare && !noCI) {
    // npm install local sem internet não pode quebrar por causa das fontes:
    // avisa com clareza e segue; o app usa fontes do sistema até gerá-las.
    console.warn(
      'AVISO: não consegui baixar as fontes do design system ' +
      `(Inter, Literata, Noto Serif Hebrew): ${erro.message}\n` +
      'O npm install continua normalmente. Com internet, rode ' +
      '"npm run prepare" para gerar as fontes em www/vendor/fonts/.'
    );
    return;
  }
  console.error(
    `ERRO ao gerar as fontes: ${erro.message}\n` +
    'Sem as fontes o APK sairia com tipografia do sistema; ' +
    'corrija a conexão (ou bytes/sha256, se o Google Fonts mudou) e rode de novo.'
  );
  process.exit(1);
});
