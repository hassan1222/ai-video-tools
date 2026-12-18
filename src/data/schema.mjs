// Structured data (JSON-LD) for search engines, built from the same tool list the site uses.
import { TOOLS, SITE_NAME, CATEGORIES } from '../../assets/lib/tools.js';
import { SITE_URL } from '../site.mjs';

export function pageSchema(page, faq = [], steps = []) {
  const out = [];
  const tool = TOOLS.find((t) => t.id === page);
  if (page === 'home') {
    out.push({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: `${SITE_URL}/` });
    out.push({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Free AI tools', itemListElement: TOOLS.filter((t) => t.ready).map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.long, url: `${SITE_URL}/${t.href}` })) });
  }
  if (tool?.ready) {
    const cat = CATEGORIES.find((c) => c[0] === tool.cat);
    out.push({ '@context': 'https://schema.org', '@type': 'WebApplication', name: tool.long, description: tool.desc, url: `${SITE_URL}/${tool.href}`, applicationCategory: 'MultimediaApplication', operatingSystem: 'Any (runs in a web browser)', browserRequirements: 'Requires JavaScript', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } });
    out.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Home', `${SITE_URL}/`], [cat[1], `${SITE_URL}/#${cat[0]}`], [tool.name, `${SITE_URL}/${tool.href}`]].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });
  }
  if (steps.length) out.push({ '@context': 'https://schema.org', '@type': 'HowTo', name: `How to use ${tool?.long ?? page}`, step: steps.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text })) });
  if (faq.length) out.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  return out;
}
