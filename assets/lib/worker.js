// Create a module worker that INHERITS the page's Content-Security-Policy.
// A worker loaded straight from a URL gets its policy from that file's HTTP headers (GitHub Pages cannot set any), so the page's
// CSP would not restrict it. A worker started from a blob: URL inherits the creating page's policy, so `connect-src` also limits
// what the AI worker can contact. The blob only imports the real worker script; relative imports inside it keep working.
export function createWorker(url) {
  const href = new URL(url, location.href).href;
  const blob = new Blob([`import ${JSON.stringify(href)};`], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  const worker = new Worker(blobUrl, { type: 'module' });
  worker.__blobUrl = blobUrl;
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30_000);     // the worker has fetched it by then
  return worker;
}
