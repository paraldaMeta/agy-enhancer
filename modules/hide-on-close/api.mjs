import { spawn } from 'node:child_process';

export function hideCommand(platform = process.platform) {
  if (platform === 'darwin') {
    return ['/usr/bin/osascript', ['-e', 'tell application "System Events" to set visible of first application process whose name is "Antigravity" to false']];
  }
  return null;
}

export default function createApi(ctx, { spawnImpl = spawn, platform = process.platform } = {}) {
  return {
    rpc: {
      async hide() {
        const cmd = hideCommand(platform);
        if (cmd) {
          const child = spawnImpl(cmd[0], cmd[1], { detached: true, stdio: 'ignore', shell: false });
          child.unref?.();
          return { ok: true, via: 'osascript' };
        }
        await ctx.cdp.evaluate('globalThis.electronNative?.minimize?.()');
        return { ok: true, via: 'minimize' };
      }
    }
  };
}
