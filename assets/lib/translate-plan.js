// Pure logic of the subtitle translator: which models are needed, how captions become whole sentences, and how the translation goes back on the captions.

/** Languages, with the code Whisper uses for speech. `to`: can be translated into. */
export const LANGS = [
  { id: 'en', name: 'English', speech: 'english', to: true }, { id: 'hi', name: 'Hindi', speech: 'hindi', to: true }, { id: 'es', name: 'Spanish', speech: 'spanish', to: true },
  { id: 'fr', name: 'French', speech: 'french', to: true }, { id: 'de', name: 'German', speech: 'german', to: true }, { id: 'pt', name: 'Portuguese', speech: 'portuguese', to: true },
  { id: 'it', name: 'Italian', speech: 'italian', to: true }, { id: 'ar', name: 'Arabic', speech: 'arabic', to: true }, { id: 'zh', name: 'Chinese', speech: 'chinese', to: true },
  { id: 'ru', name: 'Russian', speech: 'russian', to: true }, { id: 'uk', name: 'Ukrainian', speech: 'ukrainian', to: true }, { id: 'id', name: 'Indonesian', speech: 'indonesian', to: true },
  { id: 'nl', name: 'Dutch', speech: 'dutch', to: true }, { id: 'vi', name: 'Vietnamese', speech: 'vietnamese', to: true }, { id: 'cs', name: 'Czech', speech: 'czech', to: true },
  { id: 'sv', name: 'Swedish', speech: 'swedish', to: true }, { id: 'da', name: 'Danish', speech: 'danish', to: true }, { id: 'ro', name: 'Romanian', speech: 'romanian', to: true },
  { id: 'ur', name: 'Urdu', speech: 'urdu' }, { id: 'tr', name: 'Turkish', speech: 'turkish' }, { id: 'pl', name: 'Polish', speech: 'polish' }, { id: 'ja', name: 'Japanese', speech: 'japanese' }, { id: 'ko', name: 'Korean', speech: 'korean' },
];
export const langName = (id) => LANGS.find((l) => l.id === id)?.name ?? id;

/* OPUS-MT models by Helsinki-NLP, converted by Xenova. Pinned versions. Apache-2.0, except en-de, zh-en and ru-en, which are CC-BY-4.0 (credited on the Credits page). */
const M = (name, revision, prefix = '') => ({ id: `Xenova/opus-mt-${name}`, revision, prefix });
const FROM_EN = {
  hi: M('en-hi', '7aad72006a1588a9c3485ed6203aed99eebbc872'), es: M('en-es', '4b002a4c7edd54a7ced58877258b87f7efd3f892'), fr: M('en-fr', '28726206f80896b90035bd99cccd5cc1e151f916'),
  de: M('en-de', '1ca130c44c4c5441ef16d48aae521a424ab644f7'), pt: M('en-ROMANCE', '9d2ba69ac80c8e8453c3d9a1e2323a0e7b8ca3cd', '>>pt<< '), it: M('en-it', '075406e3c8c2c30634d4a1bd8f00c21d9e162011'),
  ar: M('en-ar', '034a684356c19021a187cda4d7f823298b913921', '>>ara<< '), zh: M('en-zh', '046f55aec303cdee3e0318604406d4df20f1e8ea', '>>cmn_Hans<< '), ru: M('en-ru', 'e050376e960175e8ddc5cff85025dc8436cddd68'),
  uk: M('en-uk', 'e6ca587292984b343fd829b6430ed55858496525'), id: M('en-id', 'b3b41f654c2fb3286d007dee1da7b0f47fd27d82'), nl: M('en-nl', 'c3a0541231a7329b4492809fc2bd7ab7d2ceb0bc'),
  vi: M('en-vi', '30bcd461c0d7338ad106b36314d3eedc2d4e998c', '>>vie<< '), cs: M('en-cs', 'ed163ca109a93297e2f055eb3397bd33230141ad'), sv: M('en-sv', '33d522d806c041cdebecd549c558d22a2b9b4ea4'),
  da: M('en-da', '33862dc071a5cc43e821e60742553c501c587e77'), ro: M('en-ro', '3d816891778276930df2a45cbfb70689b3fe8981'),
};
const mul = M('mul-en', '72a05e47cee89c718a9db4dc70d02fef3bc39de8'), romance = M('ROMANCE-en', 'f60feaabe8bb435a5871e7702b25f53a01e770f8');
const TO_EN = {
  hi: M('hi-en', '99853100ed9d932987a6816e8cf7b1b6742a6116'), es: M('es-en', 'eadfd7c658a9d8929ac3b8e996b68a68e2c7d480'), fr: M('fr-en', '6b166a182780e118c997879d0ad5be4b53671644'),
  de: M('de-en', '399dfd68706739fffd503f876093e455ae268a06'), pt: romance, ro: romance, it: M('it-en', 'fd0b89b9c052adc1f2f64152f555aa17353728be'), ar: M('ar-en', '09c7556866400dcc53562ba8d7035119e7d9a2c1'),
  zh: M('zh-en', '39d480d52a9ea3065a1f117adfe4dbc55de10e6f'), ru: M('ru-en', 'afe8c6c738ec81b6d033fd8f44f9678a639a7c67'), uk: M('uk-en', 'b2ad6afa424aaeff8913ff350860b7a7b7c0a607'),
  id: M('id-en', 'c38ef36c843b71177da903442835c3c870975fd6'), nl: M('nl-en', '82c42d95d1508037cbe7172d85fd4e940a2f3584'), vi: M('vi-en', '541dfd72ec07e8f1563795e0224408ad8d729e80'),
  pl: M('pl-en', 'aeaf0e003b045248c28a559a5ce6027b54ebdaba'), tr: M('tr-en', '78247f41f354af036d24e6f0f8a3d02c6806f96e'), ja: M('ja-en', '1a906cfaaf7c8f4193f67f5885c082aa6dbd9d16'), ko: M('ko-en', 'd9fa1ac6008242100fecb4fff9b0a5917a1be81f'),
  ur: mul, cs: mul, sv: mul, da: mul,
};
/** The models to run, in order. Languages other than English go through English. */
export function route(from, to) {
  if (from === to) return [];
  const steps = []; if (from !== 'en') steps.push(TO_EN[from]); if (to !== 'en') steps.push(FROM_EN[to]);
  if (steps.some((s) => !s)) throw new Error(`No translation from ${langName(from)} to ${langName(to)}.`);
  return steps;
}

const STOP = {
  en: 'the and you is to of that it what this have for are with not we your was', es: 'el la que de y en los se no es por una para con está pero como muy a hoy qué dónde me te mi más si este esta son lo al del ya', fr: 'le la les et des que est pas vous je une dans pour nous il avec ce sur où vais tu à mon ça',
  de: 'der die und ich das ist nicht sie es ein wir du mit zu auf eine den war wie wo euch hast was dir mir', pt: 'o que não de e uma você para com os é em um mas isso eu muito são a do da vou hoje onde meu você', it: 'il che non di è la un per sono con una ma ho mi della questo gli più a dove oggi come sei ti lo',
  nl: 'de het een en ik je dat van is niet we op zijn maar met hebben voor ook', id: 'yang dan di ini itu saya tidak untuk dengan kita anda akan ada dari ke bisa kamu juga', ro: 'și nu este în de la un să o cu pe că ce mai sunt pentru din eu',
  sv: 'och att det är jag en som på inte för med har du vi till den av men', da: 'og at det er jeg en på ikke for med har du vi til den af men der', cs: 'a je to se na že v jsem si ale jak tak co jsme pro když ne by',
  pl: 'nie to się i w na jest że co jak do z tak ale mnie za już jestem', tr: 'bir ve bu ne için de da çok ben mi değil var o ama daha gibi sen evet',
};
const WORDS = Object.fromEntries(Object.entries(STOP).map(([k, v]) => [k, new Set(v.split(' '))]));
// Letters that only a few languages use say more than short words do.
const LETTERS = { es: /[¿¡ñ]/g, pt: /[ãõ]/g, de: /ß/g, cs: /[ěřů]/g, pl: /[ąęłżźśćń]/g, tr: /[ığş]/g, ro: /[țşșă]/g, da: /[æø]/g, sv: /[äö]/g };
/** Best guess of the language of some text, or null. */
export function guessLanguage(text) {
  const n = (re) => (text.match(re) ?? []).length, all = n(/\p{L}/gu); if (!all) return null;
  if (n(/[\u3040-\u30ff]/g) > all * 0.1) return 'ja'; if (n(/[\uac00-\ud7af]/g) > all * 0.3) return 'ko'; if (n(/[\u4e00-\u9fff]/g) > all * 0.3) return 'zh'; if (n(/[\u0900-\u097f]/g) > all * 0.3) return 'hi';
  if (n(/[\u0600-\u06ff]/g) > all * 0.3) return n(/[ٹڈڑےںہھگپچ]/g) > all * 0.04 ? 'ur' : 'ar';
  if (n(/[\u0400-\u04ff]/g) > all * 0.3) return /[іїєґ]/i.test(text) ? 'uk' : 'ru';
  if (n(/[ơưđạảấầẩẫậắằẳẵặẹẻẽếềểễệịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi) > all * 0.06) return 'vi';
  const low = text.toLowerCase(), words = low.match(/\p{L}+/gu) ?? []; let best = null, top = 0, second = 0;
  for (const [k, set] of Object.entries(WORDS)) { const s = words.filter((w, i) => set.has(w) && words.indexOf(w) === i).length + 2 * new Set(low.match(LETTERS[k]) ?? []).size; if (s > top) { second = top; top = s; best = k; } else if (s > second) second = s; }
  return top && (top > second || words.length < 4) ? best : null;
}

const ENDS = /[.!?…。！？।۔؟]["'”’»)\]]*$/;
/** Captions that belong to one sentence are translated together, because half a sentence translates badly. Returns arrays of caption indexes. */
export function groupCues(cues, { maxGap = 1.2, maxChars = 260, maxCues = 6 } = {}) {
  const out = []; let cur = [], chars = 0;
  cues.forEach((c, i) => {
    const prev = cues[i - 1], text = c.text.trim();
    if (cur.length && (c.start - prev.end > maxGap || chars + text.length > maxChars || cur.length >= maxCues || isPlain(text) || isPlain(prev.text) || ENDS.test(prev.text.trim()) || /^[-–♪[(]/.test(text))) { out.push(cur); cur = []; chars = 0; }
    cur.push(i); chars += text.length;
  });
  if (cur.length) out.push(cur); return out;
}
/** Cuts text into sentences (the models are trained on single sentences) and never returns a piece longer than `max`. */
export function sentences(text, max = 300) {
  const flat = text.replace(/\s+/g, ' ').trim(), parts = flat.match(/[^.!?…。！？।۔؟]+(?:[.!?…。！？।۔؟]+["'”’»)\]]*(?=\s|$|[^\d\s])|[.!?…](?=\d)|$)|[.!?…。！？।۔؟]+/g) ?? [], out = [];
  for (const p of parts) { const last = out.at(-1); if (last !== undefined && /\d[.]$/.test(last) && /^\d/.test(p)) out[out.length - 1] += p; else if (/^[\s.!?…。！？।۔؟]+$/.test(p) && last !== undefined) out[out.length - 1] += p.trim(); else out.push(p.trim()); }
  return out.filter(Boolean).flatMap((s) => { const r = []; while (s.length > max) { let k = s.lastIndexOf(' ', max); if (k < max / 2) k = max; r.push(s.slice(0, k).trim()); s = s.slice(k).trim(); } if (s) r.push(s); return r; })
    // A name or label in front ("John: …", "Part 7: …") goes on its own, because the models sometimes leave it out.
    .flatMap((p) => { const m = /^([^:.!?]{1,24}:)\s+(\S.*)$/su.exec(p); return m ? [m[1], m[2]] : [p]; });
}
/** Nothing to translate: music signs, numbers, punctuation. */
export const isPlain = (s) => !/\p{L}/u.test(s);

const NO_SPACE = /[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]/;
/** Shares a translation out over the captions it came from, by their length. Breaks between words, and after punctuation when one is near. */
export function shareOut(text, weights) {
  const t = text.replace(/\s+/g, ' ').trim(), n = weights.length; if (n === 1) return [t];
  const sep = NO_SPACE.test(t) ? '' : ' ', units = sep ? t.split(' ') : Array.from(t), upTo = [0];
  for (const u of units) upTo.push(upTo.at(-1) + u.length + sep.length);
  const all = upTo.at(-1), sum = weights.reduce((a, b) => a + b, 0) || 1, out = []; let from = 0, goal = 0;
  for (let k = 0; k < n; k++) {
    goal += all * weights[k] / sum; const left = n - 1 - k; let best = left ? Math.min(units.length, from + 1) : units.length;
    if (left) {
      let cost = Infinity;
      for (let j = Math.min(units.length, from + 1); j <= Math.max(from + 1, units.length - left) && j <= units.length; j++) {
        const stop = /[,.;:!?…、，。！？।۔؟،]["'”’»)\]]*$/.test(units[j - 1]), bad = !sep && /^[、，。！？]/.test(units[j] ?? ''), c = Math.abs(upTo[j] - goal) - (stop ? all * 0.08 : 0) + (bad ? all : 0);
        if (c < cost) { cost = c; best = j; }
      }
    }
    out.push(units.slice(from, best).join(sep).trim()); from = best;
  }
  return out;
}
/** Cleans the small mistakes these models make: runs of dots or the same words again and again. */
export function tidy(out, source) {
  let t = out.replace(/\s+/g, ' ').trim();
  t = t.replace(/(\S+(?:\s+\S+){0,5}?)(?:[\s,.]+\1){2,}(?=[\s,.!?]|$)/giu, '$1');
  t = t.replace(/([.。।۔])\1{1,}$/u, /(\.\.\.|…)\s*$/.test(source) ? '…' : '$1').replace(/([!?])\1{2,}/g, '$1');
  if (!/[.!?…。！？।۔؟:,"'”’»)\]]\s*$/.test(source)) t = t.replace(/[.。।۔]+$/u, '');
  return t;
}
