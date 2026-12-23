import { TOOLS, SITE_NAME } from '../../assets/lib/tools.js';
import { GUIDES } from '../data/guides.mjs';
import { SITE_URL } from '../site.mjs';
// A plain-text summary for AI assistants and search engines (see llmstxt.org).
const tools = TOOLS.filter((t) => t.ready);
const body = `# ${SITE_NAME}

> Free AI tools for video, image and audio that run entirely in the browser. No sign-up, no watermark, and files are never uploaded.

## Tools
${tools.map((t) => `- [${t.long}](${SITE_URL}/${t.href}): ${t.desc}`).join('\n')}

${tools.map((t) => {
  const g = GUIDES[t.id];
  return g ? `## ${t.long}\n${g.answer}\n\nSteps:\n${g.steps.map(([a, b], i) => `${i + 1}. ${a}. ${b}`).join('\n')}\n` : '';
}).join('\n')}
## Privacy
Every tool processes files inside the visitor's browser. Some tools download a small AI model the first time and keep it in the browser.
- [Privacy](${SITE_URL}/privacy/)
- [Credits](${SITE_URL}/credits/)
`;
export const GET = () => new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
