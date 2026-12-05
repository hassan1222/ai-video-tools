import { start, openPage } from '../e2e/helpers.mjs';
import { systemInfo, record, browserRssMb } from './harness.mjs';
const ctx = await start();
const { page } = await openPage(ctx, '/');
const info = await systemInfo(page);
console.log(JSON.stringify(info, null, 2));
record('baseline', 'system', info);
console.log('RSS probe (MB) of browser tree:', Math.round(browserRssMb('/home/user/ai-tools/tests/.profile')));
await ctx.close();
