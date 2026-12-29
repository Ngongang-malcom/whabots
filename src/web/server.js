import http from 'node:http';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { scoreRepository } from '../db/repository.js';
import { GAME_RULES } from '../data/rules.js';
import { GAME_CATEGORIES, GAMES_CATALOG } from './gamesCatalog.js';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPhone(num = '') {
  const digits = String(num || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('237') && digits.length === 12) {
    return `+237 ${digits.slice(3, 6)} ${digits.slice(6, 9)} ${digits.slice(9)}`;
  }
  return `+${digits}`;
}

function formatRelativeTime(ts) {
  if (!ts) return 'Aucun';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'à l’instant';
  if (diffSec < 60) return `il y a ${diffSec} s`;
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `il y a ${h}h ${remM}m` : `il y a ${h}h`;
  const d = Math.floor(h / 24);
  return `il y a ${d}j`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `il y a ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h < 24) return remM > 0 ? `il y a ${h}h ${remM}m` : `il y a ${h}h`;
  const d = Math.floor(h / 24);
  return `il y a ${d}j`;
}

function readFormBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 10_000) req.destroy();
    });
    req.on('end', () => resolve(new URLSearchParams(body)));
    req.on('error', () => resolve(new URLSearchParams()));
  });
}

function isValidAdminCode(raw = '') {
  const input = String(raw || '').trim();
  if (!input) return false;
  const upper = input.toUpperCase();
  const claimCode = (process.env.OWNER_CLAIM_CODE || '').trim().toUpperCase();
  const dashboardPin = (process.env.DASHBOARD_PIN || '').trim().toUpperCase();
  if (claimCode && upper === claimCode) return true;
  if (dashboardPin && upper === dashboardPin) return true;

  const digits = input.replace(/\D/g, '');
  if (digits.length >= 9) {
    for (const ownerNum of config.ownerNumbers || []) {
      if (ownerNum && (digits === ownerNum || digits.endsWith(ownerNum) || ownerNum.endsWith(digits))) {
        return true;
      }
    }
  }
  return false;
}

function renderAppShell({
  title,
  activeNav,
  refreshMeta = '',
  storageLabel,
  healthLabel,
  healthTone,
  bodyHtml,
  extraScript = '',
}) {
  const botName = escapeHtml(config.botName);
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  ${refreshMeta}
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600;700&family=Fira+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --color-primary: #0F172A;
      --color-on-primary: #FFFFFF;
      --color-secondary: #1E293B;
      --color-background: #020617;
      --color-foreground: #F8FAFC;
      --color-card: #0E1223;
      --color-card-alt: #13192E;
      --color-muted: #1A1E2F;
      --color-muted-foreground: #94A3B8;
      --color-border: #263147;
      --color-border-strong: #334155;
      --color-accent: #16A34A;
      --color-accent-hover: #15803D;
      --color-accent-soft: rgba(22, 163, 74, 0.16);
      --color-accent-fg: #4ADE80;
      --color-amber: #F59E0B;
      --color-amber-soft: rgba(245, 158, 11, 0.16);
      --color-amber-fg: #FCD34D;
      --color-destructive: #DC2626;
      --color-destructive-soft: rgba(220, 38, 38, 0.16);
      --color-destructive-fg: #FCA5A5;
      --color-ring: #38BDF8;
      --font-sans: "Fira Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --font-mono: "Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--color-background);
      color: var(--color-foreground);
      font-family: var(--font-sans);
      font-size: 16px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .app-shell {
      display: grid;
      grid-template-columns: 248px minmax(0, 1fr);
      min-height: 100vh;
    }

    /* Sidebar desktop */
    .sidebar {
      background: var(--color-card);
      border-right: 1px solid var(--color-border);
      padding: 20px 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: sticky;
      top: 0;
      height: 100vh;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 4px 8px 18px;
      border-bottom: 1px solid var(--color-border);
      margin-bottom: 16px;
    }
    .brand-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: var(--color-accent-soft);
      border: 1px solid rgba(22, 163, 74, 0.45);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .brand-name {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: var(--color-foreground);
    }
    .brand-sub {
      margin: 1px 0 0;
      font-size: 12px;
      color: var(--color-muted-foreground);
    }

    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .nav-link {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 8px;
      color: var(--color-muted-foreground);
      text-decoration: none;
      font-size: 14.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.18s ease, color 0.18s ease;
    }
    .nav-link:hover {
      background: var(--color-muted);
      color: var(--color-foreground);
    }
    .nav-link.is-active {
      background: var(--color-secondary);
      color: var(--color-foreground);
      font-weight: 600;
      border: 1px solid var(--color-border-strong);
    }
    .nav-badge {
      margin-left: auto;
      font-family: var(--font-mono);
      font-size: 12px;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--color-muted);
      color: var(--color-muted-foreground);
    }

    .sidebar-foot {
      border-top: 1px solid var(--color-border);
      padding: 14px 8px 0;
      display: grid;
      gap: 8px;
      font-size: 12.5px;
      color: var(--color-muted-foreground);
    }
    .sidebar-health {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--color-foreground);
      font-weight: 500;
    }

    /* Mobile topbar (< 900px) */
    .mobile-bar {
      display: none;
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--color-card);
      border-bottom: 1px solid var(--color-border);
      padding: 10px 14px;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .mobile-nav {
      display: flex;
      gap: 6px;
    }
    .mobile-tab {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
      padding: 0 12px;
      border-radius: 8px;
      text-decoration: none;
      font-size: 14px;
      font-weight: 500;
      color: var(--color-muted-foreground);
      border: 1px solid transparent;
    }
    .mobile-tab.is-active {
      background: var(--color-secondary);
      color: var(--color-foreground);
      border-color: var(--color-border-strong);
      font-weight: 600;
    }

    .main-area {
      min-width: 0;
      padding: 28px 28px 64px;
    }
    .main-inner {
      max-width: 960px;
      margin: 0 auto;
    }

    .page-head {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      margin-bottom: 22px;
    }
    .page-title {
      margin: 0 0 4px;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .page-desc {
      margin: 0;
      font-size: 14.5px;
      color: var(--color-muted-foreground);
    }

    /* Status strip */
    .kpi-grid {
      display: grid;
      grid-template-columns: 1.35fr 1fr 1fr;
      gap: 14px;
      margin-bottom: 26px;
    }
    .kpi-card {
      background: var(--color-card);
      border: 1px solid var(--color-border);
      border-radius: 10px;
      padding: 14px 16px;
    }
    .kpi-label {
      font-size: 12.5px;
      color: var(--color-muted-foreground);
      margin-bottom: 6px;
    }
    .kpi-val {
      font-size: 15px;
      font-weight: 600;
      color: var(--color-foreground);
      display: flex;
      align-items: center;
      gap: 8px;
      font-variant-numeric: tabular-nums;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      display: inline-block;
      flex-shrink: 0;
    }
    .dot-ok { background: var(--color-accent); box-shadow: 0 0 8px rgba(22, 163, 74, 0.65); }
    .dot-wait { background: var(--color-amber); }
    .dot-err { background: var(--color-destructive); }
    .dot-muted { background: var(--color-muted-foreground); }

    .alert-box {
      background: var(--color-destructive-soft);
      border: 1px solid rgba(220, 38, 38, 0.45);
      color: var(--color-destructive-fg);
      border-radius: 8px;
      padding: 12px 16px;
      font-size: 14px;
      margin-bottom: 20px;
    }

    .section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 12px;
    }
    .section-title {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--color-muted-foreground);
    }
    .section-meta {
      font-family: var(--font-mono);
      font-size: 12.5px;
      color: var(--color-muted-foreground);
    }

    /* Device cards */
    .devices-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 16px;
      margin-bottom: 26px;
    }
    .device-card {
      background: var(--color-card);
      border: 1px solid var(--color-border);
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .device-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 18px 12px;
      border-bottom: 1px solid var(--color-border);
    }
    .device-title {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
    }
    .device-phone {
      margin: 3px 0 0;
      font-family: var(--font-mono);
      font-size: 13px;
      color: var(--color-muted-foreground);
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .tone-ok { background: var(--color-accent-soft); color: var(--color-accent-fg); }
    .tone-ok .dot { background: var(--color-accent); }
    .tone-wait { background: var(--color-amber-soft); color: var(--color-amber-fg); }
    .tone-wait .dot { background: var(--color-amber); }
    .tone-err { background: var(--color-destructive-soft); color: var(--color-destructive-fg); }
    .tone-err .dot { background: var(--color-destructive); }
    .tone-muted { background: var(--color-muted); color: var(--color-muted-foreground); }
    .tone-muted .dot { background: var(--color-muted-foreground); }

    .device-body { padding: 16px 18px; flex: 1; }
    .metric-table {
      background: var(--color-background);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      overflow: hidden;
      margin-bottom: 12px;
    }
    .metric-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 12px;
      font-size: 13.5px;
    }
    .metric-row + .metric-row { border-top: 1px solid var(--color-border); }
    .metric-k { color: var(--color-muted-foreground); }
    .metric-v { font-family: var(--font-mono); font-size: 13px; color: var(--color-foreground); text-align: right; }

    .pair-panel {
      background: var(--color-background);
      border: 1px solid var(--color-border);
      border-radius: 8px;
      padding: 14px;
    }
    .pair-label {
      font-size: 11.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--color-muted-foreground);
      margin-bottom: 8px;
    }
    .pair-code {
      font-family: var(--font-mono);
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.16em;
      background: var(--color-muted);
      border: 1px solid var(--color-border-strong);
      border-radius: 8px;
      padding: 10px 14px;
      display: inline-block;
      margin-bottom: 10px;
    }
    .qr-wrap { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .qr-img { background: #ffffff; padding: 8px; border-radius: 8px; display: block; }
    .qr-steps { margin: 0; padding-left: 18px; font-size: 13.5px; color: var(--color-muted-foreground); }
    .qr-steps li + li { margin-top: 4px; }

    .note-text { margin: 0; font-size: 13.5px; color: var(--color-muted-foreground); }
    .err-text { color: var(--color-destructive-fg); }
    code {
      font-family: var(--font-mono);
      font-size: 12.5px;
      background: var(--color-muted);
      border: 1px solid var(--color-border);
      padding: 1px 6px;
      border-radius: 4px;
      color: var(--color-foreground);
    }

    .device-foot {
      padding: 12px 18px;
      border-top: 1px solid var(--color-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .foot-actions { display: flex; align-items: center; gap: 8px; }
    .inline-form { margin: 0; }

    /* Buttons & Inputs (min 44px touch target) */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      min-width: 44px;
      padding: 0 16px;
      border-radius: 8px;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.15s ease;
    }
    .btn:active { transform: scale(0.98); }
    .btn-primary {
      background: var(--color-accent);
      color: #052e16;
      border-color: var(--color-accent);
    }
    .btn-primary:hover { background: var(--color-accent-hover); color: #ffffff; }
    .btn-secondary {
      background: var(--color-secondary);
      color: var(--color-foreground);
      border-color: var(--color-border-strong);
    }
    .btn-secondary:hover { background: var(--color-muted); }
    .btn-danger-ghost {
      background: transparent;
      color: var(--color-muted-foreground);
      padding: 0 12px;
    }
    .btn-danger-ghost:hover {
      background: var(--color-destructive-soft);
      color: var(--color-destructive-fg);
      border-color: rgba(220, 38, 38, 0.45);
    }
    .id-chip {
      min-height: 36px;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--color-muted-foreground);
      font-family: var(--font-mono);
      font-size: 12px;
      cursor: pointer;
    }
    .id-chip:hover {
      background: var(--color-muted);
      border-color: var(--color-border);
      color: var(--color-foreground);
    }

    .connect-card {
      background: var(--color-card);
      border: 1px solid var(--color-border-strong);
      border-radius: 10px;
      padding: 20px;
    }
    .connect-card h2 { margin: 0 0 4px; font-size: 17px; font-weight: 600; }
    .connect-card p { margin: 0 0 16px; font-size: 14px; color: var(--color-muted-foreground); }
    .fields-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 16px;
    }
    .field label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      color: var(--color-foreground);
      margin-bottom: 6px;
    }
    .field input, .search-input {
      width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      background: var(--color-background);
      border: 1px solid var(--color-border-strong);
      border-radius: 8px;
      color: var(--color-foreground);
      font-family: inherit;
      font-size: 14.5px;
    }
    .field input::placeholder, .search-input::placeholder { color: var(--color-muted-foreground); }
    .form-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }

    /* /jeux catalog */
    .filter-bar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 12px;
      margin-bottom: 20px;
      align-items: center;
    }
    .cat-tabs {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .cat-tab {
      min-height: 44px;
      padding: 0 14px;
      border-radius: 8px;
      border: 1px solid var(--color-border);
      background: var(--color-card);
      color: var(--color-muted-foreground);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.18s ease, color 0.18s ease, border-color 0.18s ease;
    }
    .cat-tab:hover { color: var(--color-foreground); border-color: var(--color-border-strong); }
    .cat-tab.is-selected {
      background: var(--color-secondary);
      border-color: var(--color-border-strong);
      color: var(--color-foreground);
      font-weight: 600;
    }
    .games-table {
      background: var(--color-card);
      border: 1px solid var(--color-border);
      border-radius: 10px;
      overflow: hidden;
      margin-bottom: 24px;
    }
    .game-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 13px 16px;
      flex-wrap: wrap;
      transition: background-color 0.15s ease;
    }
    .game-row + .game-row { border-top: 1px solid var(--color-border); }
    .game-row:hover { background: var(--color-card-alt); }
    .game-main {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1 1 280px;
      min-width: 0;
    }
    .game-num {
      width: 30px;
      height: 30px;
      border-radius: 7px;
      background: var(--color-muted);
      border: 1px solid var(--color-border);
      color: var(--color-muted-foreground);
      font-family: var(--font-mono);
      font-size: 12.5px;
      font-weight: 600;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .game-title { font-size: 15px; font-weight: 600; color: var(--color-foreground); }
    .game-desc { font-size: 13.5px; color: var(--color-muted-foreground); }
    .game-actions { display: flex; align-items: center; gap: 8px; }
    .cmd-chip {
      min-height: 44px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--color-border-strong);
      background: var(--color-background);
      color: var(--color-foreground);
      font-family: var(--font-mono);
      font-size: 12.5px;
      cursor: pointer;
    }
    .cmd-chip:hover { border-color: var(--color-accent); }

    .btn:focus-visible, input:focus-visible, .cat-tab:focus-visible, .cmd-chip:focus-visible, .nav-link:focus-visible, .mobile-tab:focus-visible, .id-chip:focus-visible {
      outline: 2px solid var(--color-ring);
      outline-offset: 2px;
    }

    dialog {
      background: var(--color-card);
      color: var(--color-foreground);
      border: 1px solid var(--color-border-strong);
      border-radius: 12px;
      padding: 22px;
      width: calc(100% - 32px);
      max-width: 430px;
    }
    dialog::backdrop { background: rgba(2, 6, 23, 0.78); }
    dialog h3 { margin: 0 0 6px; font-size: 17px; font-weight: 700; }
    dialog p { margin: 0 0 14px; font-size: 14px; color: var(--color-muted-foreground); }
    .rule-cmds { font-family: var(--font-mono); font-size: 13px; color: var(--color-accent-fg); margin-bottom: 12px; }
    .rule-list { margin: 0 0 18px; padding-left: 18px; font-size: 14px; }
    .rule-list li + li { margin-top: 6px; }
    .dialog-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { transition: none !important; }
    }

    @media (max-width: 900px) {
      .app-shell { grid-template-columns: 1fr; }
      .sidebar { display: none; }
      .mobile-bar { display: flex; }
      .main-area { padding: 20px 14px 52px; }
      .kpi-grid { grid-template-columns: 1fr; }
      .fields-grid { grid-template-columns: 1fr; }
      .filter-bar { grid-template-columns: 1fr; }
      .btn-primary { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="app-shell">
    <aside class="sidebar" aria-label="Menu principal">
      <div>
        <div class="brand">
          <div class="brand-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M5 6.5C5 5.12 6.12 4 7.5 4H16.5C17.88 4 19 5.12 19 6.5V14.5C19 15.88 17.88 17 16.5 17H10.2L6.2 20V17H7.5C6.12 17 5 15.88 5 14.5V6.5Z" stroke="#4ADE80" stroke-width="1.85" stroke-linejoin="round"/>
              <path d="M9 8.5L12 11.7L15 8.5M12 11.7V14.2" stroke="#F8FAFC" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <div>
            <div class="brand-name">${botName} · WhaBots</div>
            <div class="brand-sub">Ops &amp; Jeux WhatsApp</div>
          </div>
        </div>
        <nav class="nav-list">
          <a href="/" class="nav-link ${activeNav === 'console' ? 'is-active' : ''}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="M8 20h8M12 16v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
            Console
          </a>
          <a href="/jeux" class="nav-link ${activeNav === 'jeux' ? 'is-active' : ''}">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3" stroke="currentColor" stroke-width="1.8"/><path d="M7 12h4M9 10v4M15.5 11h.01M17.5 13h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
            Catalogue des jeux
            <span class="nav-badge">40</span>
          </a>
        </nav>
      </div>
      <div class="sidebar-foot">
        <div class="sidebar-health">
          <span class="dot dot-${healthTone}" aria-hidden="true"></span>
          <span>${escapeHtml(healthLabel)}</span>
        </div>
        <div>Stockage : ${escapeHtml(storageLabel)}</div>
      </div>
    </aside>

    <div>
      <header class="mobile-bar">
        <div class="brand" style="padding:0;border:0;margin:0;">
          <div class="brand-icon" style="width:32px;height:32px;" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <path d="M5 6.5C5 5.12 6.12 4 7.5 4H16.5C17.88 4 19 5.12 19 6.5V14.5C19 15.88 17.88 17 16.5 17H10.2L6.2 20V17H7.5C6.12 17 5 15.88 5 14.5V6.5Z" stroke="#4ADE80" stroke-width="1.85" stroke-linejoin="round"/>
              <path d="M9 8.5L12 11.7L15 8.5M12 11.7V14.2" stroke="#F8FAFC" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>
          <span class="brand-name">${botName}</span>
        </div>
        <nav class="mobile-nav" aria-label="Navigation">
          <a href="/" class="mobile-tab ${activeNav === 'console' ? 'is-active' : ''}">Console</a>
          <a href="/jeux" class="mobile-tab ${activeNav === 'jeux' ? 'is-active' : ''}">40 Jeux</a>
        </nav>
      </header>

      <main class="main-area">
        <div class="main-inner">
          ${bodyHtml}
        </div>
      </main>
    </div>
  </div>
  ${extraScript}
</body>
</html>`;
}

export function startStatusServer(sessionManager) {
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      const devices = sessionManager.getSessionsStatus();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          botName: config.botName,
          storage: scoreRepository.getMode(),
          totalDevices: devices.length,
          connectedDevices: devices.filter((d) => d.connected).length,
        })
      );
      return;
    }

    if (urlPath === '/sessions/add' && req.method === 'POST') {
      const form = await readFormBody(req);
      if (!isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      const label = form.get('label') || '';
      const pairingPhone = form.get('pairingPhone') || '';
      try {
        await sessionManager.createSession({ label, pairingPhone });
      } catch (err) {
        console.error('Erreur ajout appareil :', err.message);
      }
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    const resetMatch = urlPath.match(/^\/sessions\/([^/]+)\/reset$/);
    if (resetMatch && req.method === 'POST') {
      const targetId = decodeURIComponent(resetMatch[1]);
      const dev = sessionManager.getSessionsStatus().find((d) => d.id === targetId);
      const form = await readFormBody(req);
      if (dev?.connected && !isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      await sessionManager.resetSession(targetId);
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    const deleteMatch = urlPath.match(/^\/sessions\/([^/]+)\/delete$/);
    if (deleteMatch && req.method === 'POST') {
      const form = await readFormBody(req);
      if (!isValidAdminCode(form.get('adminCode'))) {
        res.writeHead(303, { Location: '/?auth=denied' });
        res.end();
        return;
      }
      await sessionManager.deleteSession(decodeURIComponent(deleteMatch[1]));
      res.writeHead(303, { Location: '/' });
      res.end();
      return;
    }

    const devices = sessionManager.getSessionsStatus();
    const connectedDevices = devices.filter((d) => d.connected);
    const connectedCount = connectedDevices.length;
    const storageLabel = scoreRepository.getMode() === 'supabase' ? 'Supabase (PostgreSQL)' : 'Mémoire locale';
    const latestRxAt = Math.max(0, ...devices.map((d) => d.lastRxAt || 0));
    const latestTxAt = Math.max(0, ...devices.map((d) => d.lastTxAt || 0));
    const hasTxError = connectedDevices.some(
      (d) => d.lastTxErrAt && (!d.lastTxAt || d.lastTxErrAt > d.lastTxAt)
    );

    let globalHealthText = 'Hors ligne';
    let globalTone = 'muted';
    if (connectedCount > 0) {
      if (hasTxError) {
        globalHealthText = 'Connecté · Erreur d’envoi';
        globalTone = 'err';
      } else if (latestTxAt > 0) {
        globalHealthText = 'Connecté · Répond';
        globalTone = 'ok';
      } else if (latestRxAt > 0) {
        globalHealthText = 'Connecté · Reçoit sans réponse';
        globalTone = 'wait';
      } else {
        globalHealthText = 'Connecté · En attente';
        globalTone = 'wait';
      }
    }

    if (urlPath === '/') {
      const authDenied = (req.url || '').includes('auth=denied');
      const anyWaiting = devices.some((d) => !d.connected && !d.qrPaused);
      const serverStartedLabel = formatDuration(process.uptime());

      const cardsHtml = await Promise.all(
        devices.map(async (dev) => {
          const safeId = escapeHtml(dev.id);
          const actionPathReset = `/sessions/${encodeURIComponent(dev.id)}/reset`;
          const actionPathDelete = `/sessions/${encodeURIComponent(dev.id)}/delete`;
          const phoneFormatted = formatPhone(dev.phoneNumber);

          let tone = 'wait';
          let statusLabel = 'Initialisation';
          let bodyBlock = '';

          if (dev.connected) {
            const devHasErr = dev.lastTxErrAt && (!dev.lastTxAt || dev.lastTxErrAt > dev.lastTxAt);
            if (devHasErr) {
              tone = 'err';
              statusLabel = 'Erreur d’envoi';
            } else if (dev.lastTxAt) {
              tone = 'ok';
              statusLabel = 'Répond';
            } else {
              tone = 'wait';
              statusLabel = 'Connecté · En attente';
            }

            const rxText = dev.lastRxAt ? formatRelativeTime(dev.lastRxAt) : 'Aucun depuis le démarrage';
            const txText = dev.lastTxAt ? formatRelativeTime(dev.lastTxAt) : 'Aucune depuis le démarrage';

            bodyBlock = `
              <div class="metric-table">
                <div class="metric-row">
                  <span class="metric-k">Dernier message reçu</span>
                  <span class="metric-v">${escapeHtml(rxText)}</span>
                </div>
                <div class="metric-row">
                  <span class="metric-k">Dernière réponse envoyée</span>
                  <span class="metric-v">${escapeHtml(txText)}</span>
                </div>
              </div>
              ${
                devHasErr && dev.lastTxErrMsg
                  ? `<p class="note-text err-text">Dernière erreur : ${escapeHtml(dev.lastTxErrMsg)}</p>`
                  : `<p class="note-text">Commandes actives : <code>${escapeHtml(config.prefix)}aide</code> ou <code>${escapeHtml(config.botName)} …</code></p>`
              }
            `;
          } else if (dev.pairingCode) {
            tone = 'wait';
            statusLabel = 'Code prêt';
            bodyBlock = `
              <div class="pair-panel">
                <div class="pair-label">Code d’appairage à 8 chiffres</div>
                <div class="pair-code">${escapeHtml(dev.pairingCode)}</div>
                <p class="note-text">WhatsApp → Appareils connectés → Connecter un appareil → Connecter avec le numéro de téléphone.</p>
              </div>
            `;
          } else if (dev.qr) {
            tone = 'wait';
            statusLabel = 'Attente de scan';
            const dataUrl = await QRCode.toDataURL(dev.qr, {
              width: 220,
              margin: 1,
              color: { dark: '#020617', light: '#ffffff' },
            });
            bodyBlock = `
              <div class="pair-panel qr-wrap">
                <img src="${dataUrl}" alt="QR WhatsApp" class="qr-img" width="176" height="176" />
                <div>
                  <div class="pair-label">Connexion par QR</div>
                  <ol class="qr-steps">
                    <li>Ouvrir WhatsApp sur le téléphone</li>
                    <li>Appareils connectés &gt; Connecter un appareil</li>
                    <li>Pointer la caméra vers ce code</li>
                  </ol>
                </div>
              </div>
            `;
          } else if (dev.qrPaused) {
            tone = 'muted';
            statusLabel = 'En veille';
            bodyBlock = `
              <p class="note-text">Appairage en pause après expiration. Cliquez sur <strong>Relancer l’appairage</strong> pour générer un nouveau code.</p>
            `;
          } else {
            bodyBlock = `<p class="note-text">Préparation de la connexion WhatsApp…</p>`;
          }

          const resetBtnHtml = dev.connected
            ? `<button type="button" class="btn btn-secondary" data-modal-action="${actionPathReset}" data-modal-title="Réinitialiser ${escapeHtml(dev.label)}" data-modal-desc="La session WhatsApp actuelle sera déconnectée pour générer un nouveau code d’appairage.">Réinitialiser</button>`
            : `<form method="POST" action="${actionPathReset}" class="inline-form"><button type="submit" class="btn btn-secondary">Relancer l’appairage</button></form>`;

          return `
            <article class="device-card">
              <div class="device-head">
                <div>
                  <h3 class="device-title">${escapeHtml(dev.label)}</h3>
                  <p class="device-phone">${phoneFormatted ? escapeHtml(phoneFormatted) : 'Numéro non associé'}</p>
                </div>
                <span class="pill tone-${tone}">
                  <span class="dot" aria-hidden="true"></span>
                  ${statusLabel}
                </span>
              </div>
              <div class="device-body">${bodyBlock}</div>
              <div class="device-foot">
                <div class="foot-actions">
                  ${resetBtnHtml}
                  <button type="button" class="btn btn-danger-ghost" data-modal-action="${actionPathDelete}" data-modal-title="Supprimer ${escapeHtml(dev.label)}" data-modal-desc="Cette action supprime définitivement la session et ses clés locales.">Supprimer</button>
                </div>
                <button type="button" class="id-chip" data-copy-id="${safeId}" title="Copier l’identifiant">${safeId}</button>
              </div>
            </article>
          `;
        })
      );

      const bodyHtml = `
        <div class="page-head">
          <div>
            <h1 class="page-title">Console ${escapeHtml(config.botName)}</h1>
            <p class="page-desc">Supervision en direct de la connexion WhatsApp et gestion des appareils.</p>
          </div>
        </div>

        ${authDenied ? '<div class="alert-box" role="alert">Code d’accès refusé. Vérifiez votre code ou numéro administrateur.</div>' : ''}

        <section class="kpi-grid" aria-label="État du service">
          <div class="kpi-card">
            <div class="kpi-label">État de ${escapeHtml(config.botName)}</div>
            <div class="kpi-val"><span class="dot dot-${globalTone}" aria-hidden="true"></span>${escapeHtml(globalHealthText)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Dernière réponse envoyée</div>
            <div class="kpi-val">${escapeHtml(latestTxAt ? formatRelativeTime(latestTxAt) : 'Aucune depuis le démarrage')}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Serveur démarré</div>
            <div class="kpi-val">${escapeHtml(serverStartedLabel)}</div>
          </div>
        </section>

        <div class="section-head">
          <h2 class="section-title">Appareils enregistrés</h2>
          <span class="section-meta">${devices.length} / 5 max</span>
        </div>

        ${
          devices.length > 0
            ? `<section class="devices-grid">${cardsHtml.join('\n')}</section>`
            : '<div class="device-card" style="padding:20px;margin-bottom:26px;"><p class="note-text">Aucun appareil configuré. Utilisez le formulaire ci-dessous pour connecter WhatsApp.</p></div>'
        }

        <section class="connect-card" aria-labelledby="connect-title">
          <h2 id="connect-title">Connecter un nouvel appareil</h2>
          <p>Saisissez votre numéro WhatsApp pour recevoir un <strong>code d’appairage à 8 chiffres</strong> sur un seul téléphone, ou laissez ce champ vide pour utiliser un <strong>QR code</strong>.</p>
          <form method="POST" action="/sessions/add">
            <div class="fields-grid">
              <div class="field">
                <label for="f-label">Nom de l’appareil</label>
                <input id="f-label" type="text" name="label" placeholder="Ex : Appareil 1" autocomplete="off" />
              </div>
              <div class="field">
                <label for="f-phone">Numéro WhatsApp (optionnel)</label>
                <input id="f-phone" type="text" name="pairingPhone" placeholder="2376XXXXXXXX" autocomplete="off" />
              </div>
              <div class="field">
                <label for="f-code">Code d’accès admin</label>
                <input id="f-code" type="password" name="adminCode" placeholder="Code ou numéro admin" required autocomplete="current-password" />
              </div>
            </div>
            <div class="form-foot">
              <span class="note-text">Ce numéro sert uniquement à générer le code d’appairage (format international sans <code>+</code>).</span>
              <button type="submit" class="btn btn-primary">Connecter l’appareil</button>
            </div>
          </form>
        </section>

        <dialog id="confirm-dialog">
          <form method="POST" id="confirm-form">
            <h3 id="confirm-title">Confirmation</h3>
            <p id="confirm-desc"></p>
            <div class="field">
              <label for="confirm-code">Code d’accès administrateur</label>
              <input id="confirm-code" type="password" name="adminCode" required />
            </div>
            <div class="dialog-actions">
              <button type="button" class="btn btn-secondary" id="confirm-cancel">Annuler</button>
              <button type="submit" class="btn btn-primary">Confirmer</button>
            </div>
          </form>
        </dialog>
      `;

      const extraScript = `
        <script>
          (function () {
            const dlg = document.getElementById('confirm-dialog');
            const form = document.getElementById('confirm-form');
            const title = document.getElementById('confirm-title');
            const desc = document.getElementById('confirm-desc');
            const codeInput = document.getElementById('confirm-code');
            document.querySelectorAll('[data-modal-action]').forEach((btn) => {
              btn.addEventListener('click', () => {
                form.action = btn.getAttribute('data-modal-action');
                title.textContent = btn.getAttribute('data-modal-title') || 'Confirmation';
                desc.textContent = btn.getAttribute('data-modal-desc') || '';
                codeInput.value = '';
                dlg.showModal();
                codeInput.focus();
              });
            });
            document.querySelectorAll('[data-copy-id]').forEach((btn) => {
              btn.addEventListener('click', async () => {
                const val = btn.getAttribute('data-copy-id') || '';
                if (!val) return;
                try {
                  await navigator.clipboard.writeText(val);
                  const prev = btn.textContent;
                  btn.textContent = 'Copié';
                  setTimeout(() => { btn.textContent = prev; }, 1400);
                } catch {}
              });
            });
            document.getElementById('confirm-cancel').addEventListener('click', () => dlg.close());
            dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
          })();
        </script>
      `;

      const html = renderAppShell({
        title: `${config.botName} · WhaBots Console`,
        activeNav: 'console',
        refreshMeta: anyWaiting ? '<meta http-equiv="refresh" content="6" />' : '',
        storageLabel,
        healthLabel: globalHealthText,
        healthTone: globalTone,
        bodyHtml,
        extraScript,
      });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (urlPath === '/jeux') {
      const prefix = escapeHtml(config.prefix);
      const catTabsHtml = GAME_CATEGORIES.map(
        (c, idx) =>
          `<button type="button" class="cat-tab ${idx === 0 ? 'is-selected' : ''}" data-filter-cat="${escapeHtml(c.id)}" aria-pressed="${idx === 0 ? 'true' : 'false'}">${escapeHtml(c.label)} (${c.count})</button>`
      ).join('');

      const sectionsHtml = GAME_CATEGORIES.filter((c) => c.id !== 'all')
        .map((cat) => {
          const items = GAMES_CATALOG.filter((g) => g.category === cat.id);
          const rows = items
            .map((g) => {
              const ruleEntry = GAME_RULES[g.ruleKey];
              const rulesJson = escapeHtml(
                JSON.stringify({
                  title: ruleEntry?.title || g.name,
                  cmd: `${config.prefix}${g.cmd}`,
                  shortcut: `${config.prefix}${g.num}`,
                  rules: ruleEntry?.rules || [g.desc],
                })
              );
              return `
                <div class="game-row" data-cat="${escapeHtml(g.category)}" data-search="${escapeHtml((g.name + ' ' + g.cmd + ' ' + g.desc + ' ' + g.num).toLowerCase())}">
                  <div class="game-main">
                    <span class="game-num">${g.num}</span>
                    <div>
                      <div class="game-title">${escapeHtml(g.name)}</div>
                      <div class="game-desc">${escapeHtml(g.desc)}</div>
                    </div>
                  </div>
                  <div class="game-actions">
                    <button type="button" class="cmd-chip" data-copy-cmd="${prefix}${escapeHtml(g.cmd)}" title="Copier la commande">${prefix}${escapeHtml(g.cmd)}</button>
                    <button type="button" class="btn btn-secondary" data-rule='${rulesJson}'>Règles</button>
                  </div>
                </div>
              `;
            })
            .join('\n');

          return `
            <section class="cat-section" data-cat-section="${escapeHtml(cat.id)}">
              <div class="section-head">
                <h2 class="section-title">${escapeHtml(cat.label)}</h2>
                <span class="section-meta">${items.length} jeux</span>
              </div>
              <div class="games-table">${rows}</div>
            </section>
          `;
        })
        .join('\n');

      const bodyHtml = `
        <div class="page-head">
          <div>
            <h1 class="page-title">Catalogue des 40 jeux</h1>
            <p class="page-desc">Cliquez sur une commande pour la copier, ou ouvrez les règles complètes d’un jeu.</p>
          </div>
        </div>

        <div class="filter-bar">
          <input id="game-search" type="search" class="search-input" placeholder="Rechercher un jeu, un thème ou une commande…" aria-label="Rechercher un jeu" />
          <div class="cat-tabs" role="group" aria-label="Filtrer par catégorie">${catTabsHtml}</div>
        </div>

        ${sectionsHtml}
        <div id="empty-msg" class="device-card" style="display:none;padding:24px;text-align:center;"><p class="note-text">Aucun jeu ne correspond à votre recherche.</p></div>

        <dialog id="rule-dialog">
          <h3 id="rule-title">Règles</h3>
          <div id="rule-cmds" class="rule-cmds"></div>
          <ul id="rule-list" class="rule-list"></ul>
          <div class="dialog-actions">
            <button type="button" class="btn btn-primary" id="rule-close">Fermer</button>
          </div>
        </dialog>
      `;

      const extraScript = `
        <script>
          (function () {
            let activeCat = 'all';
            const searchInput = document.getElementById('game-search');
            const sections = [...document.querySelectorAll('.cat-section')];
            const emptyMsg = document.getElementById('empty-msg');

            function applyFilter() {
              const q = (searchInput.value || '').trim().toLowerCase();
              let total = 0;
              sections.forEach((sec) => {
                const cat = sec.getAttribute('data-cat-section');
                const catAllowed = activeCat === 'all' || activeCat === cat;
                let count = 0;
                sec.querySelectorAll('.game-row').forEach((row) => {
                  const ok = catAllowed && (!q || (row.getAttribute('data-search') || '').includes(q));
                  row.style.display = ok ? '' : 'none';
                  if (ok) { count += 1; total += 1; }
                });
                sec.style.display = count > 0 ? '' : 'none';
              });
              emptyMsg.style.display = total === 0 ? 'block' : 'none';
            }

            document.querySelectorAll('[data-filter-cat]').forEach((btn) => {
              btn.addEventListener('click', () => {
                activeCat = btn.getAttribute('data-filter-cat') || 'all';
                document.querySelectorAll('[data-filter-cat]').forEach((b) => {
                  const sel = b === btn;
                  b.classList.toggle('is-selected', sel);
                  b.setAttribute('aria-pressed', sel ? 'true' : 'false');
                });
                applyFilter();
              });
            });
            searchInput.addEventListener('input', applyFilter);

            document.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
              btn.addEventListener('click', async () => {
                const val = btn.getAttribute('data-copy-cmd') || '';
                if (!val) return;
                try {
                  await navigator.clipboard.writeText(val);
                  const prev = btn.textContent;
                  btn.textContent = 'Copié';
                  setTimeout(() => { btn.textContent = prev; }, 1200);
                } catch {}
              });
            });

            const dlg = document.getElementById('rule-dialog');
            const rTitle = document.getElementById('rule-title');
            const rCmds = document.getElementById('rule-cmds');
            const rList = document.getElementById('rule-list');
            document.querySelectorAll('[data-rule]').forEach((btn) => {
              btn.addEventListener('click', () => {
                const data = JSON.parse(btn.getAttribute('data-rule') || '{}');
                rTitle.textContent = data.title || 'Règles';
                rCmds.textContent = (data.cmd || '') + '  •  Raccourci : ' + (data.shortcut || '');
                rList.innerHTML = '';
                (data.rules || []).forEach((line) => {
                  const li = document.createElement('li');
                  li.textContent = String(line).replace(/\\*/g, '');
                  rList.appendChild(li);
                });
                dlg.showModal();
              });
            });
            document.getElementById('rule-close').addEventListener('click', () => dlg.close());
            dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
          })();
        </script>
      `;

      const html = renderAppShell({
        title: `40 Jeux · ${config.botName} WhaBots`,
        activeNav: 'jeux',
        storageLabel,
        healthLabel: globalHealthText,
        healthTone: globalTone,
        bodyHtml,
        extraScript,
      });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });

  const port = config.port;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Console web disponible sur http://0.0.0.0:${port}`);
  });

  return server;
}
