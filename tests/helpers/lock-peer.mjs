import { acquireLock, releaseLock } from '../../lib/cdp/supervisor.mjs';

const lock = process.argv[2];
process.on('message', message => {
  if (message === 'try') process.send(acquireLock(lock));
  if (message === 'stop') {
    releaseLock(lock);
    process.disconnect();
  }
});
process.send('ready');
