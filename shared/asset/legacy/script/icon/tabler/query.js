const ZH_CHAR_RE = /[\u3400-\u9fff]/;

export function buildLexicon(lex) {
  const arr = {};
  let max = 0;
  Object.keys(lex).forEach((key) => {
    arr[key] = String(lex[key]).split(" ");
    if (key.length > max) max = key.length;
  });
  return { arr, max };
}

function matchWord(icon, tok) {
  let s = -1;
  if (icon.n === tok) s = 0;
  else if (icon.n.indexOf(tok) === 0) s = 8;
  else if (icon.n.indexOf("-" + tok) !== -1) s = 14;
  else if (icon.n.indexOf(tok) !== -1) s = 20;
  if (s === -1) {
    for (let j = 0; j < icon.tags.length; j++) {
      const tg = icon.tags[j];
      if (tg === tok) {
        s = 26;
        break;
      }
      if (tg.indexOf(tok) === 0) {
        if (s === -1 || s > 32) s = 32;
      } else if (tg.indexOf(tok) !== -1) {
        if (s === -1) s = 38;
      }
    }
  }
  if (s === -1 && icon.c && icon.c.toLowerCase().indexOf(tok) !== -1) s = 46;
  return s;
}

function segmentZh(token, lexicon) {
  const parts = [];
  let i = 0;
  while (i < token.length) {
    let hit = "";
    for (let len = Math.min(lexicon.max, token.length - i); len >= 1; len--) {
      const sub = token.substr(i, len);
      if (Object.prototype.hasOwnProperty.call(lexicon.arr, sub)) {
        hit = sub;
        break;
      }
    }
    if (hit) {
      parts.push(hit);
      i += hit.length;
    } else {
      parts.push(token.charAt(i));
      i += 1;
    }
  }
  return parts;
}

export function buildQueryTerms(tokens, lexicon) {
  const preds = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (ZH_CHAR_RE.test(tok)) {
      const parts = segmentZh(tok, lexicon);
      for (let j = 0; j < parts.length; j++) {
        preds.push({ zh: parts[j], words: lexicon.arr[parts[j]] || [] });
      }
    } else {
      preds.push({ zh: null, words: [tok] });
    }
  }
  return preds;
}

export function scoreIcon(icon, preds, getZhText) {
  let total = 0;
  let zhCat = null;
  for (let k = 0; k < preds.length; k++) {
    const pred = preds[k];
    let s = -1;
    for (let w = 0; w < pred.words.length; w++) {
      const ms = matchWord(icon, pred.words[w]);
      if (ms !== -1 && (s === -1 || ms < s)) s = ms;
    }
    if (pred.zh) {
      if (zhCat === null) zhCat = getZhText(icon);
      if (s === -1 && zhCat.indexOf(pred.zh) !== -1) s = 46;
    }
    if (s === -1) return -1;
    total += s;
  }
  return total;
}

export function sortEntries(res, sort, relevance) {
  res.sort((a, b) => {
    if (relevance && a.score !== b.score) return a.score - b.score;
    const an = a.i.n;
    const bn = b.i.n;
    if (sort === "name-desc") return an < bn ? 1 : an > bn ? -1 : 0;
    return an < bn ? -1 : an > bn ? 1 : 0;
  });
}
