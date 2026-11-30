"""Builds themes.js for the pr-guide mod from VS Code theme files.

Run: python3 -I build_themes.py <shiki dist dir> <extra dir> <linear dir> <out file>
It reads theme files as data only. It runs no code from them.

Sources (all MIT):
- <shiki dist dir>: `npm pack @shikijs/themes` (4.6.0), then the folder package/dist.
- <extra dir>: one <slug>.json for each "extra" theme of MENU, from these GitHub repositories:
  alabaster-dark    gargakshit/vscode-theme-alabaster-dark  themes/alabaster-dark-color-theme.json (a port; tonsky has no dark file)
  atom-one-dark     akamud/vscode-theme-onedark             themes/OneDark.json
  cobalt2           wesbos/cobalt2-vscode                   theme/cobalt2.json
  darcula           rokoroku/vscode-theme-darcula           themes/darcula.json
  edge-dark         sainnhe/edge-vscode                     themes/edge-dark.json
  halcyon           bchiang7/halcyon-vscode                 themes/halcyon-color-theme.json
  iceberg-dark      cocopon/vscode-iceberg-theme            themes/iceberg.color-theme.json
  modern-dark       microsoft/vscode  extensions/theme-defaults/themes/dark_modern.json (+ dark-plus.json, dark-vs.json)
  one-monokai       azemoh/vscode-one-monokai               themes/OneMonokai-color-theme.json
  shades-of-purple  ahmadawais/shades-of-purple-vscode      themes/shades-of-purple-color-theme.json
  sonokai           sainnhe/sonokai-vscode                  themes/sonokai-default.json
- <linear dir>: linear-dark.json, linear-light.json, linear-colorblind-dark.json, linear-midnight.json.
  They come from Linear's public web bundle (static.linear.app/client/assets/VSCodeThemeHelper.*.js, 2026-11-30).
  Midnight has fixed token colors there. Linear computes Dark, Light and Colorblind from the app theme
  (LCH roles); the files hold the values for the standard app themes at default contrast.
"""
import json
import re
import sys
from pathlib import Path

SHIKI, EXTRA, LINEAR, OUT = (Path(a) for a in sys.argv[1:5])

# Menu order of Linear's code view. (name, source, file slug)
MENU = [
    ("Alabaster Dark", "extra", "alabaster-dark"),
    ("Andromeda", "shiki", "andromeeda"),
    ("Atom One Dark", "extra", "atom-one-dark"),
    ("Ayu Dark", "shiki", "ayu-dark"),
    ("Ayu Mirage", "shiki", "ayu-mirage"),
    ("Catppuccin Frappé", "shiki", "catppuccin-frappe"),
    ("Catppuccin Macchiato", "shiki", "catppuccin-macchiato"),
    ("Catppuccin Mocha", "shiki", "catppuccin-mocha"),
    ("Cobalt2", "extra", "cobalt2"),
    ("Darcula", "extra", "darcula"),
    ("Dracula", "shiki", "dracula"),
    ("Edge Dark", "extra", "edge-dark"),
    ("Everforest Dark", "shiki", "everforest-dark"),
    ("GitHub Dark", "shiki", "github-dark"),
    ("GitHub Dark Dimmed", "shiki", "github-dark-dimmed"),
    ("Gruvbox Dark", "shiki", "gruvbox-dark-medium"),
    ("Halcyon", "extra", "halcyon"),
    ("Houston", "shiki", "houston"),
    ("Iceberg Dark", "extra", "iceberg-dark"),
    ("Modern Dark", "extra", "modern-dark"),
    ("Night Owl", "shiki", "night-owl"),
    ("Nord", "shiki", "nord"),
    ("One Dark Pro", "shiki", "one-dark-pro"),
    ("One Monokai", "extra", "one-monokai"),
    ("Palenight", "shiki", "material-theme-palenight"),
    ("Rosé Pine", "shiki", "rose-pine"),
    ("Rosé Pine Moon", "shiki", "rose-pine-moon"),
    ("Shades of Purple", "extra", "shades-of-purple"),
    ("Solarized Dark", "shiki", "solarized-dark"),
    ("Sonokai", "extra", "sonokai"),
    ("Synthwave '84", "shiki", "synthwave-84"),
    ("Tokyo Night", "shiki", "tokyo-night"),
    ("Vitesse Dark", "shiki", "vitesse-dark"),
]

# Token name of the mod -> TextMate scopes to try, in order.
TOKENS = {
    "comment": ["comment.line.double-slash"],
    "keyword": ["keyword.control.flow", "storage.type"],
    "string": ["string.quoted.double"],
    "numeric": ["constant.numeric.decimal"],
    "constant": ["variable.other.constant", "constant.language"],
    "fn": ["entity.name.function", "support.function", "meta.function-call"],
    "type": ["entity.name.type.class", "support.type", "support.class", "entity.name.class"],
    "property": ["meta.object-literal.key", "support.type.property-name.json", "variable.other.property"],
    "punct": ["punctuation.separator", "punctuation"],
}


def strip_jsonc(text):
    """Removes comments and trailing commas outside strings."""
    out, i, n = [], 0, len(text)
    while i < n:
        ch = text[i]
        if ch == '"':
            j = i + 1
            while j < n and text[j] != '"':
                j += 2 if text[j] == "\\" else 1
            out.append(text[i:j + 1]); i = j + 1
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
        elif text.startswith("/*", i):
            i = text.find("*/", i + 2); i = n if i < 0 else i + 2
        else:
            out.append(ch); i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def read_shiki(slug):
    text = (SHIKI / f"{slug}.mjs").read_text()
    m = re.search(r'JSON\.parse\((".*")\)\)\s*$', text, re.S)
    return json.loads(json.loads(m.group(1)))


def read_extra(slug):
    theme = json.loads(strip_jsonc((EXTRA / f"{slug}.json").read_text()))
    inc = theme.get("include")
    if inc:  # VS Code built-in themes include a base file from the same folder.
        base = read_extra(Path(inc).stem.replace("_", "-"))
        theme = {
            **base, **theme,
            "colors": {**base.get("colors", {}), **theme.get("colors", {})},
            "tokenColors": base.get("tokenColors", []) + theme.get("tokenColors", []),
        }
    return theme


def rgb(hex_):
    h = hex_.lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h)
    a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)], a


def to_hex(c):
    return "#" + "".join(f"{max(0, min(255, round(v))):02x}" for v in c)


def mix(a, b, w):
    """a and b are hex colors. w is the share of b."""
    (ra, _), (rb, _) = rgb(a), rgb(b)
    return to_hex([x + (y - x) * w for x, y in zip(ra, rb)])


def solid(color, bg, lo=None, hi=None):
    """Blends a color with alpha over bg. lo and hi limit the alpha."""
    c, a = rgb(color)
    if lo is not None:
        a = max(lo, min(hi, a))
    return mix(bg, to_hex(c), a)


def rules(theme):
    out = []
    for i, r in enumerate(theme.get("tokenColors", [])):
        fg = (r.get("settings") or {}).get("foreground")
        if not fg or not re.fullmatch(r"#[0-9a-fA-F]{3,8}", fg):
            continue
        scope = r.get("scope")
        if scope is None:
            out.append((i, "", fg)); continue
        for s in (scope.split(",") if isinstance(scope, str) else scope):
            s = s.strip()
            if s and " " not in s and "-" not in s.split(".")[0]:  # no parent selectors
                out.append((i, s, fg))
    return out


def resolve(rs, target):
    """The color of the most specific rule that matches the scope. A later rule wins a tie."""
    best = None
    for i, sel, fg in rs:
        if sel and (target == sel or target.startswith(sel + ".")):
            key = (len(sel), i)
            if best is None or key > best[0]:
                best = (key, fg)
    return best[1] if best else None


def first(colors, *keys):
    for k in keys:
        if colors.get(k):
            return colors[k]
    return None


def hue_sat(color):
    import colorsys
    (r, g, b), _ = rgb(color)
    h, s, _v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    return h * 360, s


def hued(colors, bg, lo, hi, *keys):
    """The first color of the keys that has a hue between lo and hi (degrees, can wrap)."""
    for k in keys:
        if not colors.get(k):
            continue
        c = solid(colors[k], bg)
        h, s = hue_sat(c)
        if s >= 0.2 and ((lo <= h <= hi) if lo < hi else (h >= lo or h <= hi)):
            return c
    return None


def palette(theme):
    colors = theme.get("colors", {})
    rs = rules(theme)
    bg = solid(colors["editor.background"], "#000000")
    fg = (first(colors, "editor.foreground", "foreground") or next((c for _, s, c in rs if s == ""), None)
          or first(colors, "terminal.foreground") or resolve(rs, "variable.other.readwrite"))
    fg = solid(fg, bg)
    p = {
        "card": bg, "header": mix(bg, fg, 0.03), "line": mix(bg, fg, 0.09), "hunk": mix(bg, fg, 0.045),
        "text": fg,
    }
    num = first(colors, "editorLineNumber.foreground")
    p["number"] = solid(num, bg) if num else mix(bg, fg, 0.4)
    for name, scopes in TOKENS.items():
        hit = next((c for c in (resolve(rs, s) for s in scopes) if c), None)
        p[name] = solid(hit, bg) if hit else fg
    green = hued(colors, bg, 60, 200, "gitDecoration.addedResourceForeground", "editorGutter.addedBackground", "terminal.ansiGreen", "terminal.ansiBrightGreen") or "#2f9e5a"
    red = hued(colors, bg, 320, 40, "gitDecoration.deletedResourceForeground", "editorGutter.deletedBackground", "terminal.ansiRed", "terminal.ansiBrightRed") or "#b5484a"
    add = first(colors, "diffEditor.insertedLineBackground", "diffEditor.insertedTextBackground")
    rem = first(colors, "diffEditor.removedLineBackground", "diffEditor.removedTextBackground")
    p["addBg"] = solid(add, bg, 0.08, 0.16) if add and rgb(add)[1] < 1 else mix(bg, green, 0.12)
    p["delBg"] = solid(rem, bg, 0.08, 0.16) if rem and rgb(rem)[1] < 1 else mix(bg, red, 0.12)
    p["addBar"], p["addNumber"] = mix(bg, green, 0.75), green
    p["delBar"], p["delNumber"] = mix(bg, red, 0.75), red
    return p


HEAD = """// Code themes for the diff. One palette for each theme of Linear's code view menu.
// build_themes.py made this file from the original theme files (see its header). Do not edit it by hand.
// Token colors come from the theme's tokenColors. The colors card, text and number come from its editor colors.
// The colors header, line and hunk are mixes of the theme background and foreground.
// Public themes: the add and delete colors come from the theme's diff, git or terminal colors.
// Linear themes: all values come from Linear's public web bundle, for the standard app themes at default contrast.

"""

TAIL = """};

export const THEME_NAMES = Object.keys(THEMES);

/** The palette of a theme. Without a known name: Linear Dark, or Linear Light in a light appearance. */
export function palette(dark, name) {
  return THEMES[name] ?? (dark ? THEMES["Linear Dark"] : LINEAR_LIGHT);
}
"""


def linear_palette(slug):
    t = json.loads((LINEAR / f"{slug}.json").read_text())
    c, css = t["colors"], t["cssVariables"]
    theme = {"colors": {"editor.background": c["editorBackground"], "editor.foreground": c["editorForeground"],
                        "editorLineNumber.foreground": c["lineNumberForeground"]}, "tokenColors": t["tokenColors"]}
    p = palette(theme)
    p["line"] = c["editorGroupBorder"]
    p.update(addBg=css["--diff-view-inserted-bg"], delBg=css["--diff-view-removed-bg"],
             addBar=css["--diff-view-gutter-added-fg"], addNumber=css["--diff-view-gutter-added-soft-fg"],
             delBar=css["--diff-view-gutter-removed-fg"], delNumber=css["--diff-view-gutter-removed-soft-fg"])
    return p


def js(p):
    return "{ " + ", ".join(f'{k}: "{v}"' for k, v in p.items()) + " }"


def main():
    lines, missing = [], []
    head = HEAD + f"const LINEAR_LIGHT = {js(linear_palette('linear-light'))};\n\nexport const THEMES = {{\n"
    for name, slug in [("Linear Dark", "linear-dark"), ("Linear Colorblind", "linear-colorblind-dark"), ("Linear Midnight", "linear-midnight")]:
        lines.append(f'  "{name}": {js(linear_palette(slug))},')
    for name, source, slug in MENU:
        try:
            theme = read_shiki(slug) if source == "shiki" else read_extra(slug)
            p = palette(theme)
        except Exception as e:  # a missing or broken file must not stop the others
            missing.append(f"{name}: {type(e).__name__}: {e}")
            continue
        body = ", ".join(f'{k}: "{v}"' for k, v in p.items())
        origin = "@shikijs/themes " + slug if source == "shiki" else slug
        lines.append(f"  {json.dumps(name, ensure_ascii=False)}: {{ {body} }}, // {origin}")
    OUT.write_text(head + "\n".join(lines) + "\n" + TAIL)
    print(f"{len(lines)} themes written to {OUT}")
    for m in missing:
        print("MISSING", m)


main()
