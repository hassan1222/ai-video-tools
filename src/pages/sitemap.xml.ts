import { TOOLS } from '../../assets/lib/tools.js';
import { SITE_URL } from '../site.mjs';
const pages = ['', ...TOOLS.filter((t) => t.ready).map((t) => t.href), 'privacy/', 'credits/'];
export const GET = () => new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${SITE_URL}/${p}</loc></url>`).join('\n')}\n</urlset>\n`, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
