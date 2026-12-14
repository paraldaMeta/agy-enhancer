import { parentPort, workerData } from 'node:worker_threads';
import { importSurface } from '../lib/core.mjs';

const { mod, ctx } = workerData;
const handle = await importSurface(mod, 'hook');
if (Date.now() < ctx.deadline) {
  parentPort.postMessage(await handle({ ...ctx, getOptions: () => ctx.options,
    isEnabled: () => Date.now() < ctx.deadline, log() {} }));
}
