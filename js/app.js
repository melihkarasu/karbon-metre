/* Standalone Runtime Shim (karbon-metre) — zero-backend, zero-login, localStorage-only via VibeRuntime */
window.__VIBE_STANDALONE__ = true;
window.__VIBE_APP_ID__ = "karbon-metre";
if (typeof window.isLoggedIn !== 'function') window.isLoggedIn = function () { return false; };
if (typeof window.getCurrentUser !== 'function') window.getCurrentUser = function () { return null; };
if (typeof window.syncAppUserData !== 'function') window.syncAppUserData = async function () { return null; };
if (typeof window.saveAppUserData !== 'function') window.saveAppUserData = async function (aid, k, v) {
  return window.VibeRuntime ? window.VibeRuntime.storage.set(aid, k, v) : false;
};

// XSS Prevention: HTML escape utility
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeCopyToClipboard(text, msg) {
  if (window.copyToClipboard) {
    window.copyToClipboard(text, msg);
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (window.showToast) window.showToast('' + (msg || 'Panoya kopyalandı!'));
    }).catch(() => fallbackExecCopy(text, msg));
  } else {
    fallbackExecCopy(text, msg);
  }
}
function fallbackExecCopy(text, msg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    if (window.showToast) window.showToast('' + (msg || 'Panoya kopyalandı!'));
  } catch(e) {
    if (window.showToast) window.showToast('Kopyalama başarısız');
  }
  document.body.removeChild(ta);
}

const STORAGE_KEY = 'vibe_carbon_scans';
function isKarbonStandalone() {
  if (typeof window !== 'undefined' && window.__VIBE_STANDALONE__ === true) return true;
  if (typeof window !== 'undefined' && window.VibeRuntime && window.VibeRuntime.isStandalone === true) return true;
  try {
    const h = (window.location && window.location.hostname) || '';
    const p = (window.location && window.location.protocol) || '';
    return p === 'file:' || h.endsWith('.github.io');
  } catch (_) { return false; }
}

function escapeBadgeXml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildInlineCarbonBadgeUri(data) {
  const host = escapeBadgeXml(String(data.cleanHost || 'website').slice(0, 14));
  const co2 = escapeBadgeXml(`${Number(data.co2Grams || 0).toFixed(2)}g CO2`);
  const grade = escapeBadgeXml(data.grade || 'B');
  const bgCol = data.isGreen ? '#059669' : '#334155';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="28" viewBox="0 0 220 28" fill="none"><rect width="220" height="28" rx="6" fill="#0f172a"/><rect width="130" height="28" rx="6" fill="#1e293b"/><rect x="130" width="90" height="28" rx="6" fill="${bgCol}"/><text x="12" y="18" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="11" font-weight="600">${host}</text><text x="142" y="18" fill="#ffffff" font-family="system-ui,sans-serif" font-size="11" font-weight="700">${co2} • ${grade}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

async function analyzeCarbonStandalone(rawUrl) {
  let targetUrl = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(targetUrl)) targetUrl = 'https://' + targetUrl;
  const parsed = new URL(targetUrl);
  const hostname = parsed.hostname.toLowerCase();
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|\[::1\])/.test(hostname)) {
    throw new Error('Yerel ağ ve iç IP adresleri taranamaz.');
  }
  const t0 = Date.now();
  let isGreen = false;
  let hostingProvider = null;
  try {
    const gwRes = await fetch(`https://api.thegreenwebfoundation.org/greencheck/${encodeURIComponent(hostname)}`);
    if (gwRes.ok) {
      const gwData = await gwRes.json();
      isGreen = Boolean(gwData.green);
      hostingProvider = gwData.hosted_by || null;
    }
  } catch (_) {}
  const durationMs = Date.now() - t0;
  // Tarayıcı CORS nedeniyle sayfa bayt boyutu ölçülemediğinde 500 KB tahmini referans kullanılır (SWD modeli).
  const bytes = 500 * 1024;
  const gb = bytes / (1024 * 1024 * 1024);
  const carbonIntensity = isGreen ? 50 : 442;
  const co2Grams = Math.max(0.02, gb * 0.81 * carbonIntensity);
  let grade = 'B'; let cleanerThan = 75;
  if (co2Grams <= 0.095) { grade = 'A+'; cleanerThan = 95; }
  else if (co2Grams <= 0.186) { grade = 'A'; cleanerThan = 85; }
  else if (co2Grams <= 0.341) { grade = 'B'; cleanerThan = 72; }
  else if (co2Grams <= 0.493) { grade = 'C'; cleanerThan = 58; }
  else if (co2Grams <= 0.656) { grade = 'D'; cleanerThan = 42; }
  else if (co2Grams <= 0.846) { grade = 'E'; cleanerThan = 25; }
  else { grade = 'F'; cleanerThan = 10; }
  return {
    success: true,
    url: targetUrl,
    cleanHost: hostname,
    bytes,
    durationMs,
    encoding: 'tahmini (CORS)',
    compressed: false,
    isGreen,
    hostingProvider,
    co2Grams: parseFloat(co2Grams.toFixed(4)),
    grade,
    cleanerThan,
    timestamp: new Date().toISOString()
  };
}
        let currentAnalysis = null;

        // 1. Karbon Analizi Çalıştır
        async function runCarbonAnalysis(customUrl = null) {
          const url = customUrl || document.getElementById('input-site-url').value.trim();
          if (!url) return;

          showLoading(true);

          try {
            let data;
            if (isKarbonStandalone()) {
              data = await analyzeCarbonStandalone(url);
            } else {
              const res = await fetch(`/api/carbon/analyze?url=${encodeURIComponent(url)}`);
              data = await res.json();
            }

            if (!data.success) {
              throw new Error(data.error || 'Analiz başarısız');
            }

            currentAnalysis = data;
            renderResults(data);
            saveToRecentScans(data);
          } catch(err) {
            showToast('Analiz sırasında bir hata oluştu: ' + err.message);
          } finally {
            showLoading(false);
          }
        }

        function quickAnalyze(url) {
          document.getElementById('input-site-url').value = url;
          runCarbonAnalysis(url);
        }

        function showLoading(show) {
          const spin = document.getElementById('loading-spinner');
          const resBox = document.getElementById('analysis-results');
          if (show) {
            spin.classList.remove('hidden');
            resBox.classList.add('hidden');
          } else {
            spin.classList.add('hidden');
          }
        }

        // 2. Analiz Sonuçlarını Ekrana Çiz
        function renderResults(data) {
          document.getElementById('analysis-results').classList.remove('hidden');

          // URL ve Zaman
          document.getElementById('res-site-url').innerText = data.cleanHost;
          document.getElementById('res-timestamp').innerText = new Date(data.timestamp).toLocaleString('tr-TR');

          // Eko Notu (A+, A, B, C...)
          const gradeBadge = document.getElementById('res-grade-badge');
          gradeBadge.innerText = data.grade;
          gradeBadge.className = `w-24 h-24 rounded-full border-4 flex items-center justify-center font-black text-4xl shadow-inner mb-3 eco-grade-${data.grade.replace('+', '-plus')}`;

          document.getElementById('res-cleaner-pct').innerText = `Web sayfalarının %${data.cleanerThan}'inden daha temiz`;
          document.getElementById('res-co2-grams').innerText = data.co2Grams.toFixed(3);

          // Yeşil Hosting Rozeti
          const hostBadge = document.getElementById('res-green-host-badge');
          if (data.isGreen) {
            hostBadge.className = 'px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/20 text-emerald-300 flex items-center gap-2 text-xs font-bold shrink-0';
            window.vibeSetHTML(hostBadge, `<span><svg class="w-4 h-4 inline-block shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg></span> <span>Yeşil Hosting (${escapeHtml(data.hostingProvider || 'Yenilenebilir')})</span>`);
          } else {
            hostBadge.className = 'px-3 py-1.5 rounded-xl border border-mistral-hairline bg-white text-mistral-slate flex items-center gap-2 text-xs font-bold shrink-0';
            window.vibeSetHTML(hostBadge, `<span><svg class="w-4 h-4 inline-block shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></span> <span>Standart Şebeke Elektriği</span>`);
          }

          // Teknik Metrikler
          const kb = (data.bytes / 1024).toFixed(0);
          document.getElementById('res-page-size').innerText = kb > 1024 ? (kb / 1024).toFixed(2) + ' MB' : kb + ' KB';
          document.getElementById('res-ttfb').innerText = data.durationMs + ' ms';
          document.getElementById('res-compression').innerText = data.compressed ? `Aktif (${data.encoding})` : 'Kapalı';

          // Simülasyonu güncelle
          updateSimulatedImpact();

          // Rozet Oluştur
          generateBadgePreview(data);

          // Sayfayı yumuşakça kaydır
          document.getElementById('analysis-results').scrollIntoView({ behavior: 'smooth' });
        }

        // 3. Yıllık Etki Simülasyonu
        function updateSimulatedImpact() {
          if (!currentAnalysis) return;

          const visitors = parseInt(document.getElementById('input-visitors-slider').value) || 10000;
          document.getElementById('slider-visitors-label').innerText = visitors.toLocaleString('tr-TR') + ' / ay';

          const annualViews = visitors * 12;
          const annualCo2Kg = (annualViews * currentAnalysis.co2Grams) / 1000;

          document.getElementById('sim-annual-co2').innerText = annualCo2Kg.toFixed(1) + ' kg';

          // 1 ağaç yılda ~21 kg CO2 emer
          const trees = Math.max(1, Math.round(annualCo2Kg / 21));
          document.getElementById('sim-trees').innerText = trees + ' Ağaç';

          // Elektrikli araç km hesabı (~0.18 kg CO2 / kWh -> ~5.5 km / kg CO2)
          const evKm = Math.round(annualCo2Kg * 5.5);
          document.getElementById('sim-ev-km').innerText = evKm.toLocaleString('tr-TR') + ' km';

          // Akıllı telefon şarjı (~8 gram CO2 / tam şarj)
          const phones = Math.round((annualCo2Kg * 1000) / 8.2);
          document.getElementById('sim-phones').innerText = phones.toLocaleString('tr-TR') + ' Kez';
        }

        // 4. Gömülebilir Rozet Oluşturucu
        function generateBadgePreview(data) {
          const badgeUrl = isKarbonStandalone()
            ? buildInlineCarbonBadgeUri(data)
            : `${window.location.origin}/api/carbon/badge?url=${encodeURIComponent(data.cleanHost)}`;
          const container = document.getElementById('badge-preview-container');

          window.vibeSetHTML(container, `
            <img src="${badgeUrl}" alt="Eko-Skor Rozeti" class="shadow-lg rounded-md">
          `);

          const targetHref = isKarbonStandalone() ? window.location.href : `${window.location.origin}/app/karbon-metre`;
          const htmlCode = `<a href="${escapeHtml(targetHref)}" target="_blank" rel="noopener noreferrer"><img src="${badgeUrl}" alt="Web Karbon Ayak İzi" /></a>`;
          const mdCode = `[![Web Karbon Ayak İzi](${badgeUrl})](${targetHref})`;

          document.getElementById('badge-snippet-html').value = htmlCode;
          document.getElementById('badge-snippet-md').value = mdCode;
        }

        function copyBadgeSnippet() {
          const htmlSnippet = document.getElementById('badge-snippet-html').value;
          navigator.clipboard.writeText(htmlSnippet).then(() => {
            showToast('HTML rozet kodu panoya kopyalandı!');
          });
        }

        // 5. Son Taramalar Geçmişi (Storage)
        function getRecentScans() {
          try {
            return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
          } catch(e) {
            return [];
          }
        }

        function saveToRecentScans(data) {
          let list = getRecentScans();
          list = list.filter(item => item.cleanHost !== data.cleanHost);
          list.unshift({
            cleanHost: data.cleanHost,
            co2Grams: data.co2Grams,
            grade: data.grade,
            isGreen: data.isGreen,
            date: new Date().toLocaleDateString('tr-TR')
          });
          if (list.length > 8) list = list.slice(0, 8);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
          renderRecentScans();
        }

        function renderRecentScans() {
          const grid = document.getElementById('recent-scans-grid');
          const empty = document.getElementById('recent-scans-empty');
          const list = getRecentScans();

          if (list.length === 0) {
            grid.replaceChildren();
            empty.classList.remove('hidden');
            return;
          }

          empty.classList.add('hidden');
          window.vibeSetHTML(grid, list.map(item => `
            <div class="p-4 rounded-2xl bg-white border border-mistral-hairline hover:border-lime-500/40 transition cursor-pointer flex items-center justify-between" data-vibe-onclick="quickAnalyze|${window.vibeEncodeToken('https://' + item.cleanHost)}">
              <div class="min-w-0 pr-2">
                <h4 class="font-bold text-xs text-mistral-ink truncate">${escapeHtml(item.cleanHost)}</h4>
                <div class="flex items-center gap-1.5 text-[10px] text-mistral-slate mt-0.5">
                  <span class="font-mono text-lime-400 font-bold">${item.co2Grams.toFixed(2)}g CO2</span>
                  <span>•</span>
                  <span>${escapeHtml(item.date)}</span>
                </div>
              </div>
              <span class="w-8 h-8 rounded-full border-2 flex items-center justify-center text-xs font-black shrink-0 eco-grade-${item.grade.replace('+', '-plus')}">
                ${escapeHtml(item.grade)}
              </span>
            </div>
          `).join(''));
        }

        async function clearRecentScans() {
          if (!(await window.VibeRuntime.confirm('Tüm geçmiş analiz kayıtlarını silmek istediğinize emin misiniz?', { title: 'Geçmişi Temizle', confirmLabel: 'Tümünü Sil' }))) return;
          localStorage.removeItem(STORAGE_KEY);
          renderRecentScans();
        }

        function showToast(msg) {
          const toast = document.getElementById('carbon-toast');
          toast.innerText = msg;
          toast.classList.remove('hidden');
          setTimeout(() => toast.classList.add('hidden'), 3500);
        }

        // Başlangıç
        document.addEventListener('DOMContentLoaded', () => {
          renderRecentScans();
        });
window.quickAnalyze = quickAnalyze;
