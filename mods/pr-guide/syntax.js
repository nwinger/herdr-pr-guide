// A small tokenizer for diff lines. The colors are in themes.js.

export { palette, THEME_NAMES } from "./themes.js";

const KEYWORDS = new Set(("abstract and as assert async await break case catch class const continue debugger def default defer del delete do elif else end enum except export extends final finally fn for from func function go if impl implements import in instanceof interface is lambda let match mod module mut namespace new not of or package pass private protected pub public raise readonly return select self static struct super switch then this throw trait try type typeof unless until use using val var void when where while with yield " +
  "true false null nil None True False undefined").split(" "));

const HASH = /\.(py|rb|sh|bash|zsh|fish|ya?ml|toml|tf|pl|r|exs?|nix|conf|ini|env|graphql|gql)$|(^|\/)(Dockerfile|Makefile|Gemfile|Rakefile|\.gitignore|\.env[^/]*)$/i;
const DASH = /\.(sql|lua|hs|elm)$/i;
const MARKUP = /\.(html?|xml|svg|vue|svelte|md|mdx)$/i;
const PLAIN = /\.(md|mdx|txt|csv|lock|sum)$/i;

/** The comment style of a file, from its name. */
export function language(path) {
  if (PLAIN.test(path)) return "plain";
  if (HASH.test(path)) return "hash";
  if (DASH.test(path)) return "dash";
  if (MARKUP.test(path)) return "markup";
  return "slash";
}

const COMMENT = { hash: "#.*", dash: "--.*", slash: "\\/\\/.*|\\/\\*.*?(?:\\*\\/|$)", markup: "<!--.*?(?:-->|$)" };
const scanners = {};
function scanner(lang) {
  return scanners[lang] ??= new RegExp(
    `(${COMMENT[lang]})|("(?:\\\\.|[^"\\\\])*"?|'(?:\\\\.|[^'\\\\])*'?|\`(?:\\\\.|[^\`\\\\])*\`?)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)|(\\s+)|([^\\sA-Za-z_$\\d"'\`]+?)`, "gy");
}

/**
 * Splits one line into colored parts: [{ t: text, c: color name }].
 * It sees one line only, so a line in the middle of a long comment or string gets code colors.
 */
export function tokenize(text, lang) {
  if (lang === "plain" || text.length > 400) return [{ t: text, c: "text" }];
  const re = scanner(lang), out = [];
  re.lastIndex = 0;
  let m, space = "";
  const push = (t, c) => {
    const last = out.at(-1);
    if (last && last.c === c) last.t += space + t; else out.push({ t: space + t, c });
    space = "";
  };
  while ((m = re.exec(text)) !== null) {
    if (m[0] === "") { re.lastIndex++; continue; }
    const end = re.lastIndex;
    if (m[1]) push(m[1], "comment");
    else if (m[2]) push(m[2], /^\s*:/.test(text.slice(end)) && lang !== "hash" ? "property" : "string");
    else if (m[3]) push(m[3], "numeric");
    else if (m[4]) {
      const word = m[4], after = text.slice(end, end + 2), before = text[m.index - 1];
      if (before !== "." && KEYWORDS.has(word)) push(word, "keyword");
      else if (after[0] === "(") push(word, "fn");
      else if (after[0] === ":" && after[1] !== ":" && before !== "?" && (before === undefined || /[\s{,(]/.test(before))) push(word, "property");
      else if (/^[A-Z]/.test(word) && before !== ".") push(word, /^[A-Z0-9_]+$/.test(word) ? "constant" : "type");
      else push(word, "text");
    }
    else if (m[5]) space += m[5]; // goes in front of the next part: no part is only spaces
    else push(m[6], "text"); // punctuation has the text color, so it joins the plain parts
  }
  if (space) { if (out.length) out.at(-1).t += space; else out.push({ t: space, c: "text" }); }
  // Many small parts cost draw time: after 30 parts the rest of the line is one plain part.
  if (out.length > 30) return [...out.slice(0, 30), { t: out.slice(30).map(p => p.t).join(""), c: "text" }];
  return out.length ? out : [{ t: " ", c: "text" }];
}
