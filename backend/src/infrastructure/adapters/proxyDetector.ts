import { connect } from 'node:net';
import { runCommand } from '../process/runCommand.js';

/**
 * Локальные прокси популярных VPN-программ: v2rayN / Happ (10808 socks, 10809 http),
 * Nekoray / NekoBox / Hiddify (2080, 12334), Clash / Clash Verge (7890, 7897), Shadowsocks (1080).
 * VPN-расширение браузера прокси для других программ не даёт — его здесь не найти.
 */
export const DEFAULT_PROXY_CANDIDATES = [
  'socks5://127.0.0.1:10808',
  'http://127.0.0.1:10809',
  'socks5://127.0.0.1:2080',
  'socks5://127.0.0.1:12334',
  'http://127.0.0.1:7890',
  'http://127.0.0.1:7897',
  'socks5://127.0.0.1:1080',
];

/** Открыт ли порт на этом компьютере (быстро, без запросов в интернет). */
export function portOpen(host: string, port: number, timeoutMs = 300): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean): void => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Системный прокси Windows (его включают VPN-программы в режиме «системный прокси»). */
async function windowsSystemProxy(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  try {
    const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    const enabled = (await runCommand('reg', ['query', key, '/v', 'ProxyEnable'], { timeoutMs: 3000 })).stdout;
    if (!/0x1\b/.test(enabled)) return null;
    const server = (await runCommand('reg', ['query', key, '/v', 'ProxyServer'], { timeoutMs: 3000 })).stdout.match(/ProxyServer\s+REG_SZ\s+(\S+)/)?.[1];
    if (!server) return null;
    // «host:port» или «http=host:port;https=…;socks=…»
    const parts = Object.fromEntries(server.split(';').map((p) => (p.includes('=') ? p.split('=') : ['all', p])));
    const value = parts['https'] ?? parts['http'] ?? parts['all'] ?? (parts['socks'] ? `socks5://${parts['socks']}` : null);
    if (!value) return null;
    return /^\w+:\/\//.test(value) ? value : `http://${value}`;
  } catch {
    return null;
  }
}

/** Прокси, которые сейчас слушают на этом компьютере: системный — первым. */
export async function detectLocalProxies(candidates?: string[]): Promise<string[]> {
  // HTTPS_PROXY yt-dlp и так учитывает сам; явный список (тесты, настройки) проверяется как есть
  const system = candidates ? null : await windowsSystemProxy();
  const list = [...new Set([...(system ? [system] : []), ...(candidates ?? DEFAULT_PROXY_CANDIDATES)])];
  const open = await Promise.all(
    list.map(async (proxy) => {
      try {
        const url = new URL(proxy);
        return (await portOpen(url.hostname, Number(url.port))) ? proxy : null;
      } catch {
        return null;
      }
    }),
  );
  return open.filter((p): p is string => p !== null);
}
