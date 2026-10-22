/**
 * Offline / wait-for-local-server page shown when the renderer
 * cannot reach http://127.0.0.1:<port> yet (often still booting).
 *
 * Retries probe via main-process IPC first — only navigate when the
 * server is actually up, so a failed countdown does not flash-reload.
 */

function generateErrorHtml (port, appUrl) {
  const target = appUrl || `http://127.0.0.1:${port}/index.html`
  // Escape for embedding in JS string + HTML text
  const safeUrl = String(target).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  const displayUrl = String(target)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>正在连接本地服务</title>
  <style>
    :root {
      --bg0: #0f1419;
      --bg1: #1a2332;
      --card: rgba(255, 255, 255, 0.06);
      --border: rgba(255, 255, 255, 0.1);
      --text: #e8eef7;
      --muted: #9aabb8;
      --accent: #3d8bfd;
      --accent-soft: rgba(61, 139, 253, 0.18);
      --warn: #f0b429;
    }
    * { box-sizing: border-box; }
    html, body {
      height: 100%;
      margin: 0;
    }
    body {
      font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      color: var(--text);
      background:
        radial-gradient(1200px 600px at 20% -10%, #1e3a5f 0%, transparent 55%),
        radial-gradient(900px 500px at 100% 20%, #243b2e 0%, transparent 50%),
        linear-gradient(160deg, var(--bg0), var(--bg1));
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 32px 20px;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: min(520px, 100%);
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 36px 32px 28px;
      backdrop-filter: blur(12px);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
    }
    .pulse {
      width: 56px;
      height: 56px;
      margin: 0 auto 20px;
      border-radius: 50%;
      background: var(--accent-soft);
      display: grid;
      place-items: center;
      position: relative;
    }
    .pulse::before {
      content: "";
      position: absolute;
      inset: -6px;
      border-radius: 50%;
      border: 2px solid rgba(61, 139, 253, 0.35);
      animation: ring 1.6s ease-out infinite;
    }
    .pulse-dot {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 16px rgba(61, 139, 253, 0.7);
    }
    @keyframes ring {
      0% { transform: scale(0.85); opacity: 0.9; }
      100% { transform: scale(1.35); opacity: 0; }
    }
    h1 {
      margin: 0 0 8px;
      font-size: 22px;
      font-weight: 650;
      text-align: center;
      letter-spacing: 0.02em;
    }
    .sub {
      margin: 0 0 22px;
      text-align: center;
      color: var(--muted);
      font-size: 14px;
      line-height: 1.55;
    }
    .url {
      display: block;
      margin: 10px auto 0;
      padding: 8px 12px;
      width: fit-content;
      max-width: 100%;
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.25);
      color: #c5d4ea;
      font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
      font-size: 12px;
      word-break: break-all;
    }
    .actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 8px 0 18px;
    }
    .btn {
      appearance: none;
      border: none;
      border-radius: 10px;
      padding: 12px 18px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      transition: transform 0.12s ease, background 0.15s ease, opacity 0.15s;
      font-family: inherit;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary {
      background: linear-gradient(180deg, #4d97ff, #2f78e8);
      color: #fff;
      box-shadow: 0 8px 20px rgba(47, 120, 232, 0.35);
    }
    .btn-primary:hover { filter: brightness(1.06); }
    .btn-primary.is-busy {
      opacity: 0.75;
      cursor: wait;
    }
    .btn-ghost {
      background: transparent;
      color: var(--muted);
      border: 1px solid var(--border);
    }
    .btn-ghost:hover {
      color: var(--text);
      border-color: rgba(255, 255, 255, 0.22);
    }
    .status {
      text-align: center;
      font-size: 13px;
      color: var(--warn);
      min-height: 1.4em;
      margin-bottom: 8px;
    }
    details {
      border-top: 1px solid var(--border);
      padding-top: 14px;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.55;
    }
    details summary {
      cursor: pointer;
      color: #b7c6da;
      font-weight: 560;
      margin-bottom: 8px;
    }
    details ul {
      margin: 8px 0 0;
      padding-left: 18px;
    }
    .en {
      opacity: 0.85;
      font-size: 12px;
      margin-top: 6px;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="pulse" aria-hidden="true"><div class="pulse-dot"></div></div>
    <h1>本地服务启动中</h1>
    <p class="sub">
      后端可能还在初始化，稍等片刻后重试即可。<br>
      <span class="en">Local server may still be starting up.</span>
      <span class="url">${displayUrl}</span>
    </p>
    <div class="status" id="status">将在 <b id="sec">3</b> 秒后自动重试…</div>
    <div class="actions">
      <button type="button" class="btn btn-primary" id="retryBtn">立即重试 / Retry now</button>
      <button type="button" class="btn btn-ghost" id="pauseBtn">暂停自动重试</button>
    </div>
    <details>
      <summary>仍无法连接时 / If it keeps failing</summary>
      <ul>
        <li>开发模式请保持终端里的 <code>npm start</code> 不要关</li>
        <li>确认代理 / VPN / Proxifier 未拦截 <code>127.0.0.1</code></li>
        <li>检查防火墙是否拦截了本地端口 ${port}</li>
        <li>托盘「重启」会尝试拉起 Vite + 会话后端</li>
      </ul>
      <p class="en">Proxy, VPN, or firewall tools sometimes block localhost traffic.</p>
    </details>
  </div>
  <script>
    (function () {
      var TARGET = '${safeUrl}';
      var AUTO_SEC = 3;
      var timer = null;
      var left = AUTO_SEC;
      var paused = false;
      var busy = false;
      var statusEl = document.getElementById('status');
      var secEl = document.getElementById('sec');
      var retryBtn = document.getElementById('retryBtn');
      var pauseBtn = document.getElementById('pauseBtn');

      function setBusy (v) {
        busy = v;
        retryBtn.classList.toggle('is-busy', v);
        retryBtn.disabled = v;
        retryBtn.textContent = v
          ? '正在检测… / Checking…'
          : '立即重试 / Retry now';
      }

      function probe () {
        if (window.api && typeof window.api.runGlobalAsync === 'function') {
          // Dev: revive Vite first if it died, then ping UI URL
          return window.api.runGlobalAsync('ensureDevFrontend')
            .catch(function () { return null; })
            .then(function () {
              return window.api.runGlobalAsync('pingAppUrl');
            })
            .then(function (ok) { return !!ok; })
            .catch(function () { return false; });
        }
        // Fallback without preload: avoid navigation flash — treat as not ready
        return Promise.resolve(false);
      }

      function go () {
        if (busy) return;
        setBusy(true);
        statusEl.textContent = '正在检测本地服务…';
        probe().then(function (ok) {
          if (ok) {
            statusEl.textContent = '已连接，正在进入…';
            // Only navigate when the host is up — prevents flash loop
            window.location.replace(TARGET);
            return;
          }
          setBusy(false);
          if (paused) {
            statusEl.textContent = '服务尚未就绪，可稍后再试。';
            return;
          }
          statusEl.innerHTML = '服务尚未就绪，将在 <b id="sec">' + AUTO_SEC + '</b> 秒后继续检测…';
          secEl = document.getElementById('sec');
          startAuto();
        });
      }

      function tick () {
        if (paused) return;
        left -= 1;
        if (left <= 0) {
          go();
          return;
        }
        secEl.textContent = String(left);
        statusEl.innerHTML = '将在 <b id="sec">' + left + '</b> 秒后自动重试…';
        secEl = document.getElementById('sec');
      }

      function startAuto () {
        clearInterval(timer);
        left = AUTO_SEC;
        paused = false;
        pauseBtn.textContent = '暂停自动重试';
        statusEl.innerHTML = '将在 <b id="sec">' + left + '</b> 秒后自动重试…';
        secEl = document.getElementById('sec');
        timer = setInterval(tick, 1000);
      }

      retryBtn.addEventListener('click', function () {
        clearInterval(timer);
        go();
      });

      pauseBtn.addEventListener('click', function () {
        if (!paused) {
          paused = true;
          clearInterval(timer);
          pauseBtn.textContent = '继续自动重试';
          statusEl.textContent = '已暂停自动重试，可点上方按钮手动检测。';
        } else {
          startAuto();
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          clearInterval(timer);
          go();
        }
      });

      startAuto();
    })();
  </script>
</body>
</html>`
}

module.exports = generateErrorHtml
