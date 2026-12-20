/**
 * Atualização do Go Bible pelo GitHub (pedido do Fabio, 18/12/2026).
 *
 * O repositório fabioyshiaki/estudo-biblico é público, então a consulta à
 * release mais nova não precisa de chave/token embutido. O APK precisa ser
 * publicado como asset de Release pelo workflow (artefato do Actions exige
 * autenticação e expira); ver AGENTS.md §4.15 e docs/atualizacao-apk.md.
 *
 * Regras: no máximo uma consulta por abertura, intervalo mínimo entre
 * consultas automáticas, silêncio total sem atualização/sem internet na
 * consulta automática, instalação sempre pela confirmação do Android
 * (nunca silenciosa), atualização por cima (mesmo appId, dados e módulos
 * preservados). Fora do pré-voo: rede nunca bloqueia a abertura.
 */

import { nativeBridge } from '../bridge/native-bridge.js';

const RELEASES_LATEST_URL =
  'https://api.github.com/repos/fabioyshiaki/estudo-biblico/releases/latest';
const LAST_CHECK_KEY = 'go_bible_update_last_check_v1';
const IGNORED_KEY = 'go_bible_update_ignored_version_v1';
const MIN_AUTO_INTERVAL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;

let checkedThisOpening = false;
let dialogEl = null;

export function installedVersionCode() {
  const info = typeof window !== 'undefined' ? window.__APP_BUILD_INFO__ : null;
  const code = info ? Number(info.versionCode) : 0;
  return Number.isFinite(code) ? code : 0;
}

/** Extrai o versionCode de "v1.0.123", "1.0.123" ou "go-bible-1.0.123.apk". */
export function parseVersionCode(text) {
  const s = String(text || '');
  const dotted = s.match(/1\.0\.(\d+)/);
  if (dotted) return Number(dotted[1]);
  const tail = s.match(/(\d+)(?:\.apk)?\s*$/i);
  return tail ? Number(tail[1]) : 0;
}

/** -1 mais velha, 0 igual, 1 mais nova que a instalada. */
export function compareVersionCodes(installed, remote) {
  const a = Number(installed) || 0;
  const b = Number(remote) || 0;
  if (b > a) return 1;
  if (b < a) return -1;
  return 0;
}

export function pickApkAsset(release) {
  const assets = release && Array.isArray(release.assets) ? release.assets : [];
  return assets.find((a) => a && /\.apk$/i.test(String(a.name || ''))
    && String(a.browser_download_url || '').startsWith('https://')) || null;
}

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (!n) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function formatDate(iso) {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

async function fetchLatestRelease() {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : 0;
  try {
    const res = await fetch(RELEASES_LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: controller ? controller.signal : undefined
    });
    if (res.status === 404) return { status: 'no-release' };
    if (!res.ok) return { status: 'error', httpStatus: res.status };
    const release = await res.json();
    const asset = pickApkAsset(release);
    if (!asset) return { status: 'no-asset' };
    const remoteCode = parseVersionCode(release.tag_name) || parseVersionCode(asset.name);
    if (!remoteCode) return { status: 'no-asset' };
    const digest = String(asset.digest || '');
    return {
      status: 'ok',
      remoteCode,
      versionName: `1.0.${remoteCode}`,
      publishedAt: release.published_at || '',
      assetName: String(asset.name || `go-bible-1.0.${remoteCode}.apk`),
      downloadUrl: String(asset.browser_download_url),
      sizeBytes: Number(asset.size) || 0,
      sha256: digest.startsWith('sha256:') ? digest.slice('sha256:'.length) : ''
    };
  } catch (err) {
    return { status: 'offline' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function closeDialog() {
  if (dialogEl && dialogEl.parentNode) dialogEl.parentNode.removeChild(dialogEl);
  dialogEl = null;
}

function showUpdateDialog(update) {
  closeDialog();
  const bits = [`Versão ${update.versionName}`];
  const date = formatDate(update.publishedAt);
  if (date) bits.push(date);
  const size = formatSize(update.sizeBytes);
  if (size) bits.push(size);

  dialogEl = document.createElement('div');
  dialogEl.setAttribute('role', 'dialog');
  dialogEl.setAttribute('aria-label', 'Atualização disponível');
  dialogEl.style.cssText = [
    'position:fixed', 'left:50%', 'bottom:18px', 'transform:translateX(-50%)',
    'z-index:99990', 'width:min(440px,calc(100vw - 24px))',
    'background:var(--bg-card,#fff)', 'color:var(--text-main,#1a1a1a)',
    'border:1px solid var(--border,#d8dee6)', 'border-radius:14px',
    'box-shadow:0 10px 34px rgba(0,0,0,.22)', 'padding:14px 16px',
    'font-family:var(--font-ui,system-ui,sans-serif)'
  ].join(';');
  dialogEl.innerHTML = `
    <div style="font-size:15px;font-weight:700;margin-bottom:3px;">Atualização disponível</div>
    <div style="font-size:13px;color:var(--text-muted,#5b6675);">${bits.join(' • ')}</div>
    <div data-update-status style="font-size:13px;margin-top:8px;display:none;"></div>
    <div data-update-progress-wrap style="display:none;margin-top:8px;height:6px;border-radius:3px;background:var(--border,#d8dee6);overflow:hidden;">
      <div data-update-progress style="height:100%;width:0%;background:var(--accent,#1d4ed8);transition:width .2s;"></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
      <button type="button" data-update-install
        style="border:0;border-radius:999px;padding:8px 16px;background:var(--accent,#1d4ed8);color:var(--accent-text,#fff);font-weight:700;font-size:13px;cursor:pointer;">
        Baixar e instalar</button>
      <button type="button" data-update-later
        style="border:1px solid var(--border,#d8dee6);border-radius:999px;padding:8px 14px;background:transparent;color:inherit;font-size:13px;cursor:pointer;">
        Agora não</button>
      <button type="button" data-update-ignore
        style="border:0;background:transparent;color:var(--text-muted,#5b6675);font-size:12.5px;cursor:pointer;padding:8px 4px;">
        Não lembrar desta versão</button>
    </div>`;
  document.body.appendChild(dialogEl);

  const statusEl = dialogEl.querySelector('[data-update-status]');
  const progressWrap = dialogEl.querySelector('[data-update-progress-wrap]');
  const progressEl = dialogEl.querySelector('[data-update-progress]');
  const installBtn = dialogEl.querySelector('[data-update-install]');
  let downloadedPath = '';

  const setStatus = (text) => {
    statusEl.textContent = text || '';
    statusEl.style.display = text ? 'block' : 'none';
  };

  dialogEl.querySelector('[data-update-later]').addEventListener('click', closeDialog);
  dialogEl.querySelector('[data-update-ignore]').addEventListener('click', () => {
    try { window.localStorage.setItem(IGNORED_KEY, String(update.remoteCode)); } catch (err) { /* sem persistência */ }
    closeDialog();
  });

  installBtn.addEventListener('click', async () => {
    installBtn.disabled = true;
    try {
      if (downloadedPath) {
        // Já baixado: só reabre o instalador (ex.: depois de permitir
        // "instalar aplicativos desconhecidos" nas configurações).
        const res = await nativeBridge.installDownloadedApk(downloadedPath);
        if (res && res.needsInstallPermission) {
          setStatus('Permita "instalar aplicativos desconhecidos" para o Go Bible na tela que abriu e toque de novo em Instalar.');
          installBtn.textContent = 'Instalar';
          installBtn.disabled = false;
          return;
        }
        setStatus('Instalador do Android aberto. Confirme a atualização por cima — dados e módulos ficam como estão.');
        return;
      }
      setStatus('Baixando atualização…');
      progressWrap.style.display = 'block';
      const off = nativeBridge.onApkDownloadProgress((p) => {
        const pct = Math.max(0, Math.min(100, Number(p && p.percent) || 0));
        progressEl.style.width = `${pct}%`;
        setStatus(`Baixando atualização… ${pct}%`);
      });
      let res;
      try {
        res = await nativeBridge.downloadAndInstallApk({
          url: update.downloadUrl,
          fileName: update.assetName,
          expectedSize: update.sizeBytes,
          sha256: update.sha256
        });
      } finally {
        if (typeof off === 'function') off();
      }
      if (res && res.path) downloadedPath = String(res.path);
      progressEl.style.width = '100%';
      if (res && res.needsInstallPermission) {
        setStatus('Download pronto. Permita "instalar aplicativos desconhecidos" para o Go Bible na tela que abriu e toque em Instalar.');
        installBtn.textContent = 'Instalar';
        installBtn.disabled = false;
        return;
      }
      setStatus('Instalador do Android aberto. Confirme a atualização por cima — dados e módulos ficam como estão.');
    } catch (err) {
      progressWrap.style.display = 'none';
      setStatus('Não foi possível baixar a atualização. Confira a internet e tente de novo.');
      installBtn.textContent = downloadedPath ? 'Instalar' : 'Tentar de novo';
      installBtn.disabled = false;
    }
  });
}

/**
 * Consulta a release mais nova. Automática: silêncio total sem novidade,
 * sem internet ou sem release. Manual (Configurações): devolve mensagem
 * em pt-BR para mostrar na tela. Nunca lança.
 */
export async function checkForAppUpdate({ manual = false } = {}) {
  try {
    if (!nativeBridge.isNative()) {
      return manual ? 'A atualização pelo GitHub funciona no aplicativo Android instalado.' : '';
    }
    if (!manual) {
      if (checkedThisOpening) return '';
      checkedThisOpening = true;
      let last = 0;
      try { last = Number(window.localStorage.getItem(LAST_CHECK_KEY)) || 0; } catch (err) { /* segue */ }
      if (Date.now() - last < MIN_AUTO_INTERVAL_MS) return '';
    }
    try { window.localStorage.setItem(LAST_CHECK_KEY, String(Date.now())); } catch (err) { /* segue */ }

    const latest = await fetchLatestRelease();
    if (latest.status === 'no-release' || latest.status === 'no-asset') {
      return manual
        ? 'Ainda não há APK publicado como Release no GitHub. Assim que o workflow publicar, a atualização aparece aqui.'
        : '';
    }
    if (latest.status !== 'ok') {
      return manual ? 'Não foi possível consultar o GitHub agora. Confira a internet e tente de novo.' : '';
    }

    const installed = installedVersionCode();
    if (compareVersionCodes(installed, latest.remoteCode) <= 0) {
      return manual
        ? `Você já está na versão mais recente publicada (1.0.${Math.max(installed, latest.remoteCode)}).`
        : '';
    }
    if (!manual) {
      let ignored = 0;
      try { ignored = Number(window.localStorage.getItem(IGNORED_KEY)) || 0; } catch (err) { /* segue */ }
      if (ignored === latest.remoteCode) return '';
    }
    showUpdateDialog(latest);
    return manual ? `Atualização ${latest.versionName} disponível.` : '';
  } catch (err) {
    return manual ? 'Não foi possível verificar atualização agora.' : '';
  }
}

/** Agenda a consulta automática depois da abertura/pré-voo, sem travar o uso. */
export function scheduleAppUpdateCheck() {
  window.setTimeout(() => { checkForAppUpdate().catch(() => {}); }, 1500);
}
