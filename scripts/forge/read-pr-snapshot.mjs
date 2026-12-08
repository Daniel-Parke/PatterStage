import { pathToFileURL } from 'node:url';
import { readPrSnapshot } from '../../src/lib/work/read-pr-snapshot.mjs';

export { readPrSnapshot };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node read-pr-snapshot.mjs <PR URL>');
    const snapshot = await readPrSnapshot(process.argv[2]);
    console.log(JSON.stringify(snapshot, null, 2));
    if (snapshot.completeness !== 'complete') process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
