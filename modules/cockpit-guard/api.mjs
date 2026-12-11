// Read-only views for the panel. Restoring is always left to the user.
import { checkpointStore, diffSince, existingRefs, restoreCommands, stateStore } from './guard.mjs';

export default function createApi(ctx, { execFn, platform = process.platform } = {}) {
  const checkpoints = checkpointStore(ctx.dataDir);
  const state = stateStore(ctx.dataDir);

  return {
    routes: {
      'GET /checkpoints': async () => {
        const items = checkpoints.list();
        const refsByRepo = new Map();
        for (const it of items) {
          if (!refsByRepo.has(it.repoRoot)) refsByRepo.set(it.repoRoot, existingRefs(it.repoRoot, { execFn }));
        }
        return { items: items.map(it => ({ ...it, exists: refsByRepo.get(it.repoRoot).has(it.ref), commands: restoreCommands(it, platform) })) };
      },
      'GET /stats': async () => {
        const s = state.load();
        return {
          totalTrips: Number(s.totalTrips) || 0,
          totalRedToGreen: Number(s.totalRedToGreen) || 0,
          greenStreak: Number(s.greenStreak) || 0,
          lastTool: s.lastTool || null,
          trips: (s.trips || []).slice(0, 10)
        };
      },
      'GET /diff': async ({ url }) => {
        const id = String(url.searchParams.get('id') || '');
        const entry = checkpoints.list().find(it => it.id === id);
        if (!entry) return { found: false, text: '' };
        return { found: true, text: diffSince(entry, { execFn }) };
      }
    }
  };
}
