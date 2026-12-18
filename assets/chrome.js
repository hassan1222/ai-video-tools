// Draws the header and footer. Loaded first and kept tiny so the chrome appears with the page, not after the tool's own code.
import { renderChrome } from './lib/ui.js';
const b = document.body;
renderChrome(b.dataset.page, b.dataset.base || '../');
