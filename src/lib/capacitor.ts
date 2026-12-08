import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { ThemeMode } from '../types/finance';

export function isNativeCapacitor(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const CUSTOM_API_BASE_KEY = 'financehub_ai_base_url';

export function getCustomApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(CUSTOM_API_BASE_KEY) ?? '';
    return saved.trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setCustomApiBaseUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(CUSTOM_API_BASE_KEY, clean);
    } else {
      localStorage.removeItem(CUSTOM_API_BASE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function getApiBaseUrl(): string {
  const custom = getCustomApiBaseUrl();
  if (custom) return custom;
  const raw = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return raw.trim().replace(/\/+$/, '');
}

export function hasConfiguredApiBackend(): boolean {
  if (!isNativeCapacitor()) return true;
  return getApiBaseUrl().length > 0;
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

export async function syncStatusBarTheme(theme: ThemeMode): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({
      color: theme === 'dark' ? '#0B1120' : '#FFFFFF',
    });
    await StatusBar.setStyle({
      style: theme === 'dark' ? Style.Dark : Style.Light,
    });
  } catch {
    // Ignore on platforms where StatusBar plugin is unavailable
  }
}

export function registerAndroidBackButton(onBack: () => boolean): () => void {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return () => {};
  }

  let removed = false;
  const listenerPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (handled) return;
    if (canGoBack) {
      window.history.back();
    } else {
      void CapApp.exitApp();
    }
  });

  return () => {
    if (removed) return;
    removed = true;
    void listenerPromise.then((handle) => handle.remove());
  };
}

export async function exportCsvFile(filename: string, csvContent: string): Promise<'shared' | 'downloaded'> {
  if (isNativeCapacitor()) {
    const result = await Filesystem.writeFile({
      path: filename,
      data: csvContent,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      text: 'Laporan transaksi FINANCE HUB',
      url: result.uri,
      dialogTitle: 'Simpan atau Bagikan CSV',
    });
    return 'shared';
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export interface ApkUpdateInfo {
  versionName: string;
  versionCode: number;
  downloadUrl: string;
  releasePageUrl: string;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeCapacitor()) {
    await Browser.open({ url });
    return;
  }
  window.location.assign(url);
}

export async function checkAndroidApkUpdate(): Promise<ApkUpdateInfo | null> {
  if (!isNativeCapacitor() || Capacitor.getPlatform() !== 'android') {
    return null;
  }
  const repo = ((import.meta.env.VITE_GITHUB_REPO as string | undefined) ?? '').trim();
  if (!repo) return null;

  try {
    const info = await CapApp.getInfo();
    const currentCode = Number.parseInt(info.build, 10);
    if (!Number.isFinite(currentCode)) return null;

    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: { name?: string; browser_download_url?: string }[];
    };
    const tag = data.tag_name ?? '';
    const match = tag.match(/(\d+)$/);
    if (!match) return null;

    const remoteRun = Number.parseInt(match[1], 10);
    const remoteCode = 100 + remoteRun;
    if (!Number.isFinite(remoteCode) || remoteCode <= currentCode) {
      return null;
    }

    const apkAsset = data.assets?.find((a) => a.name?.endsWith('.apk') && a.browser_download_url);
    return {
      versionName: tag.replace(/^apk-/, ''),
      versionCode: remoteCode,
      downloadUrl: apkAsset?.browser_download_url ?? data.html_url ?? '',
      releasePageUrl: data.html_url ?? '',
    };
  } catch {
    return null;
  }
}

