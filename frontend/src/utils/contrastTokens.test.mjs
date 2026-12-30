import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const accentsCss = readFileSync(
  new URL("../styles/accents.css", import.meta.url),
  "utf8",
);
const themesCss = readFileSync(
  new URL("../styles/themes.css", import.meta.url),
  "utf8",
);

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  const x = Math.max(0, Math.min(1, c));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function hexToLinear(hex) {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  return [
    srgbToLinear(parseInt(full.slice(0, 2), 16) / 255),
    srgbToLinear(parseInt(full.slice(2, 4), 16) / 255),
    srgbToLinear(parseInt(full.slice(4, 6), 16) / 255),
  ];
}

function oklchToOklab(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  return [L, C * Math.cos(h), C * Math.sin(h)];
}

function oklabToLinearSrgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function linearSrgbToOklab(r, g, b) {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function inGamut(rgb) {
  return rgb.every((ch) => ch >= 0 && ch <= 1);
}

function clamp01(rgb) {
  return rgb.map((ch) => Math.max(0, Math.min(1, ch)));
}

function deltaEOK(c1, c2) {
  const dl = c1[0] - c2[0];
  const da = c1[1] - c2[1];
  const db = c1[2] - c2[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

function oklchToLinearCss4(L, C, hDeg) {
  const origin = oklchToOklab(L, C, hDeg);
  const raw = oklabToLinearSrgb(...origin);
  if (inGamut(raw)) return raw;
  let lo = 0;
  let hi = C;
  let clipped = clamp01(raw);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) * 0.5;
    const candLab = oklchToOklab(L, mid, hDeg);
    const candRgb = oklabToLinearSrgb(...candLab);
    if (inGamut(candRgb)) {
      lo = mid;
    } else {
      clipped = clamp01(candRgb);
      if (deltaEOK(linearSrgbToOklab(...clipped), candLab) < 0.02) {
        return clipped;
      }
      hi = mid;
    }
  }
  return clipped;
}

function oklchToLinearChromaMap(L, C, hDeg) {
  const raw = oklabToLinearSrgb(...oklchToOklab(L, C, hDeg));
  if (inGamut(raw)) return raw;
  let lo = 0;
  let hi = C;
  let best = [0, 0, 0];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) * 0.5;
    const cand = oklabToLinearSrgb(...oklchToOklab(L, mid, hDeg));
    if (inGamut(cand)) {
      lo = mid;
      best = cand;
    } else {
      hi = mid;
    }
  }
  return best;
}

function oklchToLinearClip(L, C, hDeg) {
  return clamp01(oklabToLinearSrgb(...oklchToOklab(L, C, hDeg)));
}

function mixSrgb(c1, w1, c2) {
  const w2 = 1 - w1;
  return [
    srgbToLinear(w1 * linearToSrgb(c1[0]) + w2 * linearToSrgb(c2[0])),
    srgbToLinear(w1 * linearToSrgb(c1[1]) + w2 * linearToSrgb(c2[1])),
    srgbToLinear(w1 * linearToSrgb(c1[2]) + w2 * linearToSrgb(c2[2])),
  ];
}

function mixOklch(ok, w1, shift) {
  const targetL = shift === "white" ? 1 : 0;
  return [w1 * ok[0] + (1 - w1) * targetL, w1 * ok[1], ok[2]];
}

function luminance(lin) {
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(c1, c2) {
  const l1 = luminance(c1);
  const l2 = luminance(c2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function parseColorValue(raw, mapper = oklchToLinearCss4) {
  const v = raw.trim().toLowerCase();
  if (v === "white") return [1, 1, 1];
  if (v === "black") return [0, 0, 0];
  if (v.startsWith("#")) return hexToLinear(v);
  const ok = v.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (ok) {
    return mapper(Number(ok[1]), Number(ok[2]), Number(ok[3]));
  }
  throw new Error(`Unsupported CSS color value: ${raw}`);
}

function parseOklchTuple(raw) {
  const ok = raw
    .trim()
    .match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  assert.ok(ok, `Expected oklch(...) value, got: ${raw}`);
  return [Number(ok[1]), Number(ok[2]), Number(ok[3])];
}

function parseDecls(blockBody) {
  const decls = {};
  for (const m of blockBody.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    decls[m[1]] = m[2].trim();
  }
  return decls;
}

function parseAccentSections(css) {
  const sharedMatch = css.match(/\[data-accent\]\s*\{([^}]*)\}/);
  assert.ok(sharedMatch, "missing shared [data-accent] block");
  const sharedDecls = parseDecls(sharedMatch[1]);
  const sharedIdx = css.indexOf("[data-accent] {");
  const firstIndividualIdx = css.indexOf('[data-accent="amber"]');
  assert.ok(
    sharedIdx >= 0 && firstIndividualIdx > sharedIdx,
    "shared [data-accent] block must appear BEFORE individual accent rules to avoid source-order trap",
  );

  const [darkPart, afterDark] = css.split("SpotiFLAC light-mode accent values");
  assert.ok(afterDark, "missing light-mode section marker in accents.css");
  const [lightPart, sysPart] = afterDark.split("System mode:");
  assert.ok(sysPart, "missing system-mode section marker in accents.css");

  const readRules = (section, prefixRe) => {
    const out = {};
    for (const m of section.matchAll(prefixRe)) {
      out[m[1]] = parseDecls(m[2]);
    }
    return out;
  };

  const dark = readRules(darkPart, /\[data-accent="([a-z]+)"\]\s*\{([^}]*)\}/g);
  const light = readRules(
    lightPart,
    /\[data-theme="light"\]\[data-accent="([a-z]+)"\]\s*\{([^}]*)\}/g,
  );
  const sysLight = readRules(
    sysPart,
    /\[data-theme="system"\]\[data-accent="([a-z]+)"\]\s*\{([^}]*)\}/g,
  );
  return { sharedDecls, dark, light, sysLight };
}

function parseThemeBlock(css, headerRe) {
  const m = css.match(headerRe);
  assert.ok(m, `missing theme block matching ${headerRe}`);
  return parseDecls(m[1]);
}

test("accents.css shared --accent-shift architecture avoids source-order traps and preserves 18 accents", () => {
  const { sharedDecls, dark, light, sysLight } =
    parseAccentSections(accentsCss);
  assert.equal(sharedDecls["--accent-shift"], "white");
  assert.match(
    sharedDecls["--accent-hover"],
    /color-mix\(in oklch,\s*var\(--accent\) 88%,\s*var\(--accent-shift\)\)/,
  );
  assert.match(
    sharedDecls["--accent-pressed"],
    /color-mix\(in oklch,\s*var\(--accent\) 78%,\s*var\(--accent-shift\)\)/,
  );
  assert.equal(
    sharedDecls["--accent-text"],
    "color-mix(in srgb, var(--accent) 42%, var(--text))",
  );
  assert.equal(
    sharedDecls["--accent-icon"],
    "color-mix(in srgb, var(--accent) 50%, var(--text))",
  );

  // Ensure hover/pressed are defined only once (shared rule).
  assert.equal((accentsCss.match(/--accent-hover:/g) || []).length, 1);
  assert.equal((accentsCss.match(/--accent-pressed:/g) || []).length, 1);
  assert.equal((accentsCss.match(/--accent-text:/g) || []).length, 1);
  assert.equal((accentsCss.match(/--accent-icon:/g) || []).length, 1);

  assert.equal(Object.keys(dark).length, 18);
  assert.equal(Object.keys(light).length, 18);
  assert.equal(Object.keys(sysLight).length, 18);
  assert.deepEqual(light, sysLight);
});

test("all 18 accents meet >=4.5:1 on default, hover, and pressed across all 3 OKLCH gamut methods", () => {
  const { dark, light, sysLight } = parseAccentSections(accentsCss);
  const mappers = [
    ["css4-deltaEOK", oklchToLinearCss4],
    ["pure-chroma", oklchToLinearChromaMap],
    ["naive-clip", oklchToLinearClip],
  ];

  for (const [mode, map] of [
    ["dark/black/system-dark", dark],
    ["light", light],
    ["system-light", sysLight],
  ]) {
    for (const [name, decls] of Object.entries(map)) {
      const ok = parseOklchTuple(decls["--accent"]);
      const onVal = decls["--on-accent"];
      const shift = decls["--accent-shift"];
      assert.ok(onVal === "#000000" || onVal === "#ffffff", `${mode} ${name}`);
      assert.equal(
        shift,
        onVal === "#000000" ? "white" : "black",
        `${mode} ${name} --accent-shift must shift away from --on-accent`,
      );
      const ink = parseColorValue(onVal);
      for (const [mName, mapper] of mappers) {
        const states = [
          ["default", ok],
          ["hover", mixOklch(ok, 0.88, shift)],
          ["pressed", mixOklch(ok, 0.78, shift)],
        ];
        for (const [st, stOk] of states) {
          const ratio = contrastRatio(ink, mapper(...stOk));
          assert.ok(
            ratio >= 4.5,
            `${mode} ${name} ${st} (${mName}) contrast ${ratio.toFixed(2)}:1 < 4.5:1`,
          );
        }
      }
    }
  }
});

test("themes.css fallback tokens meet >=4.5:1 on default/hover/pressed and include --accent-text/--accent-icon", () => {
  const sysDarkStart = themesCss.indexOf("@media (prefers-color-scheme: dark)");
  const sysLightStart = themesCss.indexOf(
    "@media (prefers-color-scheme: light)",
  );
  const darkDecls = parseThemeBlock(
    themesCss,
    /:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/,
  );
  const blackDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="black"\]\s*\{([^}]*)\}/,
  );
  const lightDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="light"\]\s*\{([^}]*)\}/,
  );
  const sysDarkDecls = parseThemeBlock(
    themesCss.slice(sysDarkStart, sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );
  const sysLightDecls = parseThemeBlock(
    themesCss.slice(sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );

  for (const [mode, decls] of [
    ["dark", darkDecls],
    ["black", blackDecls],
    ["light", lightDecls],
    ["system-dark", sysDarkDecls],
    ["system-light", sysLightDecls],
  ]) {
    assert.equal(
      decls["--accent-text"],
      "color-mix(in srgb, var(--accent) 42%, var(--text))",
      `${mode} missing --accent-text`,
    );
    assert.equal(
      decls["--accent-icon"],
      "color-mix(in srgb, var(--accent) 50%, var(--text))",
      `${mode} missing --accent-icon`,
    );
    const ink = parseColorValue(decls["--on-accent"]);
    const ac = parseColorValue(decls["--accent"]);
    const hov = parseColorValue(decls["--accent-hover"]);
    const prs = parseColorValue(decls["--accent-pressed"]);
    for (const [st, bg] of [
      ["default", ac],
      ["hover", hov],
      ["pressed", prs],
    ]) {
      const ratio = contrastRatio(ink, bg);
      assert.ok(
        ratio >= 4.5,
        `${mode} fallback ${st} contrast ${ratio.toFixed(2)}:1 < 4.5:1`,
      );
    }
    const surf = parseColorValue(decls["--surface"]);
    const sHov = parseColorValue(decls["--surface-hover"]);
    const txt = parseColorValue(decls["--text"]);
    const fgText = mixSrgb(ac, 0.42, txt);
    const fgIcon = mixSrgb(ac, 0.5, txt);
    for (const bg of [surf, mixSrgb(ac, 0.15, surf), sHov]) {
      assert.ok(
        contrastRatio(fgText, bg) >= 4.5,
        `${mode} fallback --accent-text < 4.5:1`,
      );
      assert.ok(
        contrastRatio(fgIcon, bg) >= 3.0,
        `${mode} fallback --accent-icon < 3.0:1`,
      );
    }
  }
});

test("--accent-text (>=4.5:1) and --accent-icon (>=3.0:1) pass across all 18 accents and 15 theme+base surfaces", () => {
  const { dark, light } = parseAccentSections(accentsCss);
  const baseFamilies = {
    stone: [56.043, 0.007],
    zinc: [285.885, 0.009],
    mauve: [322.12, 0.02],
    olive: [107.4, 0.016],
    mist: [223.9, 0.012],
    taupe: [43.1, 0.013],
  };

  const darkDecls = parseThemeBlock(
    themesCss,
    /:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/,
  );
  const blackDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="black"\]\s*\{([^}]*)\}/,
  );
  const lightDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="light"\]\s*\{([^}]*)\}/,
  );

  const surfaces = [
    [
      "dark-neutral",
      darkDecls["--surface"],
      darkDecls["--surface-hover"],
      darkDecls["--text"],
      dark,
    ],
    [
      "black-neutral",
      blackDecls["--surface"],
      blackDecls["--surface-hover"],
      blackDecls["--text"],
      dark,
    ],
    [
      "light-neutral",
      lightDecls["--surface"],
      lightDecls["--surface-hover"],
      lightDecls["--text"],
      light,
    ],
  ];

  for (const [name, [h, c]] of Object.entries(baseFamilies)) {
    surfaces.push([
      `dark-${name}`,
      `oklch(0.255 ${c} ${h})`,
      `oklch(0.32 ${c} ${h})`,
      `oklch(0.985 0.002 ${h})`,
      dark,
    ]);
    const bm = themesCss.match(
      new RegExp(
        `\\[data-theme="black"\\]\\[data-base-color="${name}"\\]\\s*\\{([^}]*)\\}`,
      ),
    );
    assert.ok(bm, `missing black-${name} base block`);
    const bd = parseDecls(bm[1]);
    surfaces.push([
      `black-${name}`,
      bd["--surface"],
      bd["--surface-hover"],
      bd["--text"],
      dark,
    ]);
  }

  for (const [sName, surfRaw, hovRaw, txtRaw, accentMap] of surfaces) {
    const surf = parseColorValue(surfRaw);
    const sHov = parseColorValue(hovRaw);
    const txt = parseColorValue(txtRaw);
    for (const [aName, decls] of Object.entries(accentMap)) {
      const ac = parseColorValue(decls["--accent"]);
      const fgText = mixSrgb(ac, 0.42, txt);
      const fgIcon = mixSrgb(ac, 0.5, txt);
      const bgs = [
        ["surface", surf],
        ["15%-tint", mixSrgb(ac, 0.15, surf)],
        ["16%-tint", mixSrgb(ac, 0.16, surf)],
        ["hover", sHov],
      ];
      for (const [bLabel, bg] of bgs) {
        const crText = contrastRatio(fgText, bg);
        const crIcon = contrastRatio(fgIcon, bg);
        assert.ok(
          crText >= 4.5,
          `${sName}/${aName}/${bLabel} --accent-text ${crText.toFixed(2)}:1 < 4.5:1`,
        );
        assert.ok(
          crIcon >= 3.0,
          `${sName}/${aName}/${bLabel} --accent-icon ${crIcon.toFixed(2)}:1 < 3.0:1`,
        );
      }
    }
  }
});

test("PR A source contracts: LibraryHeader, migrated accent text/icon sites, and untouched Fix A rules", () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
  const libHeader = read("../components/LibraryHeader.tsx");
  assert.equal(
    (libHeader.match(/text-\[var\(--surface\)\]!/g) || []).length,
    0,
  );
  assert.equal(
    (libHeader.match(/text-\[var\(--on-accent\)\]!/g) || []).length,
    2,
  );
  assert.equal(
    (libHeader.match(/hover:bg-\[var\(--accent-hover\)\]!/g) || []).length,
    2,
  );
  assert.equal(
    (libHeader.match(/active:bg-\[var\(--accent-pressed\)\]!/g) || []).length,
    2,
  );
  assert.ok(!libHeader.includes("color-mix(in_srgb,var(--accent)_88%,white)"));

  assert.match(
    read("../components/AppTitlebar.tsx"),
    /text-\[var\(--accent-text\)\]!/,
  );
  assert.match(
    read("../components/SidebarActions.tsx"),
    /\? "text-\[var\(--accent-text\)\]!"/,
  );
  assert.match(
    read("../components/SourceStatusTab.tsx"),
    /const ACCENT = "text-\[var\(--accent-text\)\]!";/,
  );
  assert.match(
    read("../components/settings/AboutSettingsTab.tsx"),
    /\? "text-\[var\(--accent-text\)\]"/,
  );
  assert.match(
    read("../components/settings/ProviderSettingsTab.tsx"),
    /\? "text-\[var\(--accent-text\)\]"/,
  );
  assert.match(
    read("../components/settings/NamingSettingsTab.tsx"),
    /text-\[var\(--accent-text\)\]!/,
  );
  assert.match(
    read("../components/settings/NamingSettingsTab.tsx"),
    /hover:text-\[var\(--accent-text\)\]!/,
  );
  assert.match(
    read("../components/SidebarNamingControls.tsx"),
    /hover:text-\[var\(--accent-text\)\]!/,
  );
  assert.match(
    read("../styles/polished-select.css"),
    /color:\s*var\(--accent-icon\)\s*!important;/,
  );

  const sdCss = read("../components/show-details/showDetails.css");
  assert.match(
    sdCss,
    /\.rensaku-sd \.sd-link-btn\s*\{[^}]*color:\s*var\(--accent-text\);/,
  );
  assert.match(
    sdCss,
    /\.rensaku-sd \.sd-tab:focus-visible\s*\{[^}]*--sd-focus-ring:\s*color-mix\(in srgb,\s*var\(--accent\) 50%,\s*var\(--text\)\);/,
  );
  assert.match(
    sdCss,
    /\.rensaku-sd \.sd-logo-btn\s*\{[^}]*background:\s*transparent\s*!important;/,
  );

  for (const rel of [
    "../components/show-details/ShowDetailsHeader.tsx",
    "../components/show-details/ShowDetailsOverviewTab.tsx",
    "../components/show-details/ShowDetailsRelatedTab.tsx",
    "../components/show-details/ShowDetailsEpisodesTab.tsx",
    "../components/LibraryOrganizationPlanDialog.tsx",
    "../components/SelectedMetadataPreview.tsx",
  ]) {
    assert.ok(
      !read(rel).includes("color-mix(in_srgb,var(--accent)_78%,var(--text))"),
      `${rel} still contains insufficient 78% accent text mix`,
    );
  }
});

test("themes.css semantic status tokens (--success, --warning, --danger, --move) meet >=4.5:1 across all 15 theme+base surfaces", () => {
  const sysDarkStart = themesCss.indexOf("@media (prefers-color-scheme: dark)");
  const sysLightStart = themesCss.indexOf(
    "@media (prefers-color-scheme: light)",
  );
  const darkDecls = parseThemeBlock(
    themesCss,
    /:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/,
  );
  const blackDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="black"\]\s*\{([^}]*)\}/,
  );
  const lightDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="light"\]\s*\{([^}]*)\}/,
  );
  const sysDarkDecls = parseThemeBlock(
    themesCss.slice(sysDarkStart, sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );
  const sysLightDecls = parseThemeBlock(
    themesCss.slice(sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );

  const semanticKeys = ["--success", "--warning", "--danger", "--move"];
  for (const key of semanticKeys) {
    assert.ok(darkDecls[key], `dark missing ${key}`);
    assert.equal(
      blackDecls[key],
      darkDecls[key],
      `black ${key} != dark ${key}`,
    );
    assert.equal(
      sysDarkDecls[key],
      darkDecls[key],
      `system-dark ${key} != dark ${key}`,
    );
    assert.ok(lightDecls[key], `light missing ${key}`);
    assert.equal(
      sysLightDecls[key],
      lightDecls[key],
      `system-light ${key} != light ${key}`,
    );
  }

  const baseFamilies = {
    stone: [56.043, 0.007],
    zinc: [285.885, 0.009],
    mauve: [322.12, 0.02],
    olive: [107.4, 0.016],
    mist: [223.9, 0.012],
    taupe: [43.1, 0.013],
  };

  const surfaces = [
    [
      "dark-neutral",
      darkDecls["--panel"],
      darkDecls["--surface"],
      darkDecls["--surface-hover"],
      darkDecls,
    ],
    [
      "black-neutral",
      blackDecls["--panel"],
      blackDecls["--surface"],
      blackDecls["--surface-hover"],
      blackDecls,
    ],
    [
      "light-neutral",
      lightDecls["--panel"],
      lightDecls["--surface"],
      lightDecls["--surface-hover"],
      lightDecls,
    ],
  ];

  for (const [name, [h, c]] of Object.entries(baseFamilies)) {
    surfaces.push([
      `dark-${name}`,
      `oklch(0.205 ${c} ${h})`,
      `oklch(0.255 ${c} ${h})`,
      `oklch(0.32 ${c} ${h})`,
      darkDecls,
    ]);
    const bm = themesCss.match(
      new RegExp(
        `\\[data-theme="black"\\]\\[data-base-color="${name}"\\]\\s*\\{([^}]*)\\}`,
      ),
    );
    assert.ok(bm, `missing black-${name} base block`);
    const bd = parseDecls(bm[1]);
    surfaces.push([
      `black-${name}`,
      bd["--panel"],
      bd["--surface"],
      bd["--surface-hover"],
      blackDecls,
    ]);
  }

  for (const [sName, panelRaw, surfRaw, hovRaw, decls] of surfaces) {
    const panel = parseColorValue(panelRaw);
    const surf = parseColorValue(surfRaw);
    const hov = parseColorValue(hovRaw);
    for (const key of semanticKeys) {
      const fg = parseColorValue(decls[key]);
      const checks = [
        ["panel", panel],
        ["surface", surf],
        ["14%-tint", mixSrgb(fg, 0.14, surf)],
        ["15%-tint", mixSrgb(fg, 0.15, surf)],
        ["hover", hov],
      ];
      for (const [bLabel, bg] of checks) {
        const ratio = contrastRatio(fg, bg);
        assert.ok(
          ratio >= 4.5,
          `${sName}/${key}/${bLabel} contrast ${ratio.toFixed(2)}:1 < 4.5:1`,
        );
      }
    }
  }
});

test("PR B source contracts: hardcoded status colors removed, dark-only surfaces themed, and PR #69 contracts preserved", () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
  const banned = [
    "#21ce9f",
    "#e8b449",
    "#d39a43",
    "#c58a32",
    "#ff7772",
    "#df5757",
    "#f59e0b",
    "#9b7de3",
    "text-red-400",
    "text-amber-400",
  ];
  const migrated = [
    "../components/AppFooter.tsx",
    "../components/SidebarActions.tsx",
    "../components/SourceStatusTab.tsx",
    "../components/ProviderDetailsDialog.tsx",
    "../components/ProviderInfoPopover.tsx",
    "../components/ProviderErrorDialog.tsx",
    "../components/SeasonOverrideDetailsDialog.tsx",
    "../components/settings/ProviderSettingsTab.tsx",
    "../components/FilenameTableRow.tsx",
    "../components/LibraryScanSummary.tsx",
    "../components/RenameConfirmDialog.tsx",
    "../components/LibraryOrganizationPlanDialog.tsx",
    "../components/ShowDetailsDialog.tsx",
    "../components/show-details/ShowDetailsOverviewTab.tsx",
    "../components/show-details/ShowDetailsEpisodesTab.tsx",
    "../components/show-details/ShowDetailsPeopleTabs.tsx",
  ];

  for (const rel of migrated) {
    const src = read(rel);
    for (const token of banned) {
      assert.ok(
        !src.toLowerCase().includes(token),
        `${rel} still contains hardcoded semantic status token ${token}`,
      );
    }
  }

  const providerDetails = read("../components/ProviderDetailsDialog.tsx");
  assert.ok(!providerDetails.includes("border-white/10"));
  assert.ok(!providerDetails.includes("bg-black/20"));
  assert.ok(!providerDetails.includes("bg-black/10"));

  const providerError = read("../components/ProviderErrorDialog.tsx");
  assert.ok(!providerError.includes("bg-black/20"));
  assert.ok(!providerError.includes("border-red-500/20"));
  assert.ok(!providerError.includes("bg-red-500/12"));

  const seasonOverride = read("../components/SeasonOverrideDetailsDialog.tsx");
  assert.ok(!seasonOverride.includes("bg-amber-500/12"));
});

test("toggle switch thumb (--switch-thumb-on) meets >=3.0:1 across all 18 accents, themes, fallbacks, and unchecked surfaces", () => {
  const { sharedDecls, dark, light, sysLight } =
    parseAccentSections(accentsCss);
  assert.equal(sharedDecls["--switch-thumb-on"], "var(--on-accent)");
  // 1 shared + 3 Option 2 + 7 tinted dark (:is) rules + 1 Light + 1 System-Light = 13
  assert.equal((accentsCss.match(/--switch-thumb-on:/g) || []).length, 13);
  assert.equal(Object.keys(dark).length, 18);
  assert.equal(Object.keys(light).length, 18);
  assert.equal(Object.keys(sysLight).length, 18);

  const [darkPart, afterDark] = accentsCss.split(
    "SpotiFLAC light-mode accent values",
  );
  assert.ok(afterDark);
  const [lightPart, sysPart] = afterDark.split("System mode:");
  assert.ok(sysPart);

  const sharedIdx = darkPart.indexOf("[data-accent] {");
  const firstAccentIdx = darkPart.indexOf('[data-accent="amber"]');
  assert.ok(sharedIdx >= 0 && firstAccentIdx > sharedIdx);
  assert.equal((darkPart.match(/--switch-thumb-on:/g) || []).length, 11);

  const darkYellowIdx = darkPart.indexOf('[data-accent="yellow"]');
  assert.ok(darkYellowIdx >= 0);

  const darkWhiteMatch = darkPart.match(
    /\[data-accent\]:is\(([\s\S]*?)\)\s*\{([^}]*)\}/,
  );
  assert.ok(darkWhiteMatch, "missing Option 2 Dark white-thumb :is(...) rule");
  assert.ok(darkWhiteMatch.index > darkYellowIdx);
  const darkWhiteAccents = [
    ...darkWhiteMatch[1].matchAll(/\[data-accent="([a-z]+)"\]/g),
  ]
    .map((m) => m[1])
    .sort();
  const expectedDarkWhite = [
    "blue",
    "fuchsia",
    "green",
    "indigo",
    "pink",
    "purple",
    "red",
    "rose",
    "violet",
  ];
  assert.deepEqual(darkWhiteAccents, expectedDarkWhite);
  assert.equal(parseDecls(darkWhiteMatch[2])["--switch-thumb-on"], "#ffffff");

  const darkLimeMatch = darkPart.match(
    /\[data-accent\]:is\(\s*\[data-accent="lime"\]\s*\)\s*\{([^}]*)\}/,
  );
  assert.ok(darkLimeMatch, "missing Option 2 Dark lime-thumb :is(...) rule");
  assert.ok(darkLimeMatch.index > darkYellowIdx);
  assert.equal(
    parseDecls(darkLimeMatch[1])["--switch-thumb-on"],
    "oklch(0.405 0.101 131.063)",
  );

  const yellowThumbMatch = darkPart.match(
    /\[data-accent\]:is\(\s*\[data-accent="yellow"\]\s*\)\s*\{([^}]*)\}/,
  );
  assert.ok(
    yellowThumbMatch,
    "missing Option 2 warm yellow-thumb :is(...) rule",
  );
  assert.ok(yellowThumbMatch.index > darkYellowIdx);
  assert.equal(
    parseDecls(yellowThumbMatch[1])["--switch-thumb-on"],
    "oklch(0.421 0.095 57.708)",
  );

  const expectedDarkTinted = {
    amber: "oklch(0.4 0.1 55)",
    cyan: "oklch(0.35 0.08 220)",
    emerald: "oklch(0.35 0.08 162)",
    lime: "oklch(0.405 0.101 131.063)",
    neutral: "oklch(0.36 0 0)",
    orange: "oklch(0.37 0.11 38)",
    sky: "oklch(0.34 0.09 240)",
    teal: "oklch(0.35 0.07 185)",
    yellow: "oklch(0.421 0.095 57.708)",
  };
  const tintedMatches = {};
  for (const [accent, expectedVal] of Object.entries(expectedDarkTinted)) {
    const m = darkPart.match(
      new RegExp(
        `\\[data-accent\\]:is\\(\\s*\\[data-accent="${accent}"\\]\\s*\\)\\s*\\{([^}]*)\\}`,
      ),
    );
    assert.ok(m, `missing Option 2 tinted :is(...) rule for ${accent}`);
    assert.ok(
      m.index > darkYellowIdx,
      `${accent} rule must follow dark yellow`,
    );
    assert.equal(parseDecls(m[1])["--switch-thumb-on"], expectedVal);
    tintedMatches[accent] = expectedVal;
  }

  // Confirm existing Light & System-Light PR #71 rules stay intact (specificity 0,3,0)
  const lightThumbMatch = lightPart.match(
    /\[data-theme="light"\]\[data-accent\]:not\(\s*\[data-accent=""\]\s*\):not\(\s*\[data-accent="yellow"\]\s*\)\s*\{([^}]*)\}/,
  );
  assert.ok(
    lightThumbMatch,
    'missing Light --switch-thumb-on rule with :not([data-accent=""]):not([data-accent="yellow"])',
  );
  assert.equal(parseDecls(lightThumbMatch[1])["--switch-thumb-on"], "#ffffff");
  assert.ok(
    lightThumbMatch.index >
      lightPart.indexOf('[data-theme="light"][data-accent="yellow"]'),
    "Light thumb rule must follow [data-accent] and light yellow override",
  );

  const mediaStart = sysPart.indexOf("@media (prefers-color-scheme: light)");
  assert.ok(
    mediaStart >= 0,
    "missing System prefers-color-scheme: light media block",
  );
  const sysThumbMatch = sysPart.match(
    /\[data-theme="system"\]\[data-accent\]:not\(\s*\[data-accent=""\]\s*\):not\(\s*\[data-accent="yellow"\]\s*\)\s*\{([^}]*)\}/,
  );
  assert.ok(
    sysThumbMatch,
    'missing System-Light --switch-thumb-on rule with :not([data-accent=""]):not([data-accent="yellow"])',
  );
  assert.equal(parseDecls(sysThumbMatch[1])["--switch-thumb-on"], "#ffffff");
  assert.ok(
    sysThumbMatch.index > mediaStart &&
      sysThumbMatch.index >
        sysPart.indexOf('[data-theme="system"][data-accent="yellow"]') &&
      sysThumbMatch.index < sysPart.lastIndexOf("}"),
    "System-Light thumb rule must sit inside @media (prefers-color-scheme: light) after system yellow",
  );

  // Confirm button --on-accent polarity remains completely unchanged on all 18 accents
  assert.equal(dark.blue["--on-accent"], "#ffffff");
  for (const [name, decls] of Object.entries(dark)) {
    assert.equal(
      decls["--on-accent"],
      name === "blue" ? "#ffffff" : "#000000",
      `dark ${name} --on-accent changed unexpectedly`,
    );
  }
  const lightWhiteBtns = new Set([
    "blue",
    "fuchsia",
    "indigo",
    "neutral",
    "pink",
    "purple",
    "red",
    "rose",
    "violet",
  ]);
  for (const [mode, map] of [
    ["light", light],
    ["system-light", sysLight],
  ]) {
    for (const [name, decls] of Object.entries(map)) {
      assert.equal(
        decls["--on-accent"],
        lightWhiteBtns.has(name) ? "#ffffff" : "#000000",
        `${mode} ${name} --on-accent changed unexpectedly`,
      );
    }
  }

  // Simulate CSS cascade specificity resolution for every theme + accent (incl. empty/absent)
  const resolveThumbColor = (theme, accentAttr, accentDecls) => {
    const candidates = [];
    // [data-accent] (0,1,0)
    if (accentAttr !== null) {
      candidates.push([1, 0, sharedDecls["--switch-thumb-on"]]);
    }
    // [data-accent]:is(...) (0,2,0)
    if (expectedDarkWhite.includes(accentAttr)) {
      candidates.push([
        2,
        1,
        parseDecls(darkWhiteMatch[2])["--switch-thumb-on"],
      ]);
    }
    if (accentAttr && Object.hasOwn(tintedMatches, accentAttr)) {
      candidates.push([2, 2, tintedMatches[accentAttr]]);
    }
    // [data-theme="light|system"][data-accent]:not([data-accent=""]):not([data-accent="yellow"]) (0,3,0)
    if (
      theme === "light" &&
      accentAttr !== null &&
      accentAttr !== "" &&
      accentAttr !== "yellow"
    ) {
      candidates.push([
        3,
        4,
        parseDecls(lightThumbMatch[1])["--switch-thumb-on"],
      ]);
    }
    if (
      theme === "system-light" &&
      accentAttr !== null &&
      accentAttr !== "" &&
      accentAttr !== "yellow"
    ) {
      candidates.push([
        3,
        5,
        parseDecls(sysThumbMatch[1])["--switch-thumb-on"],
      ]);
    }
    if (candidates.length === 0) {
      return accentDecls["--on-accent"];
    }
    candidates.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const raw = candidates[candidates.length - 1][2];
    return raw === "var(--on-accent)" ? accentDecls["--on-accent"] : raw;
  };

  const mappers = [
    ["css4-deltaEOK", oklchToLinearCss4],
    ["pure-chroma", oklchToLinearChromaMap],
    ["naive-clip", oklchToLinearClip],
  ];

  // Dark / Pure Black / System-Dark: 9 #ffffff + 9 tinted dark thumbs (no #000000 hole on Pure Black)
  const darkWhiteSet = new Set(expectedDarkWhite);
  const pureBlackBg = [0, 0, 0];
  const darkPanelBg = hexToLinear("#202020");
  for (const theme of ["dark", "black", "system-dark"]) {
    for (const [name, decls] of Object.entries(dark)) {
      const resolved = resolveThumbColor(theme, name, decls);
      const expected = darkWhiteSet.has(name)
        ? "#ffffff"
        : expectedDarkTinted[name];
      assert.ok(expected, `unclassified dark accent ${name}`);
      assert.equal(resolved, expected, `${theme} ${name} resolved=${resolved}`);
      const ok = parseOklchTuple(decls["--accent"]);
      for (const [mName, mapper] of mappers) {
        const ink = parseColorValue(resolved, mapper);
        const ratio = contrastRatio(ink, mapper(...ok));
        assert.ok(
          ratio >= 3.0,
          `${theme} ${name} switch thumb ${resolved} (${mName}) ${ratio.toFixed(2)}:1 < 3.0:1`,
        );
        if (name === "yellow") {
          assert.ok(
            ratio >= 4.52,
            `${theme} yellow switch thumb (${mName}) ${ratio.toFixed(2)}:1 < 4.52:1`,
          );
        }
        if (name === "lime") {
          assert.ok(
            ratio >= 4.44,
            `${theme} lime switch thumb (${mName}) ${ratio.toFixed(2)}:1 < 4.44:1`,
          );
        }
        if (!darkWhiteSet.has(name)) {
          const vsBlack = contrastRatio(ink, pureBlackBg);
          const vsDark = contrastRatio(ink, darkPanelBg);
          assert.ok(
            vsBlack >= 1.75,
            `${theme} ${name} thumb vs Pure Black ${vsBlack.toFixed(2)}:1 < 1.75:1`,
          );
          assert.ok(
            vsDark >= 1.38,
            `${theme} ${name} thumb vs Dark panel ${vsDark.toFixed(2)}:1 < 1.38:1`,
          );
        }
      }
    }
  }

  // Light and System-Light: 17 #ffffff (incl. lime!), yellow oklch(0.421 0.095 57.708)
  for (const [theme, map] of [
    ["light", light],
    ["system-light", sysLight],
  ]) {
    for (const [name, decls] of Object.entries(map)) {
      const resolved = resolveThumbColor(theme, name, decls);
      const expected =
        name === "yellow" ? "oklch(0.421 0.095 57.708)" : "#ffffff";
      assert.equal(resolved, expected, `${theme} ${name} resolved=${resolved}`);
      const ok = parseOklchTuple(decls["--accent"]);
      for (const [mName, mapper] of mappers) {
        const ink = parseColorValue(resolved, mapper);
        const ratio = contrastRatio(ink, mapper(...ok));
        assert.ok(
          ratio >= 3.0,
          `${theme} ${name} switch thumb ${resolved} (${mName}) ${ratio.toFixed(2)}:1 < 3.0:1`,
        );
        if (name === "yellow") {
          assert.ok(
            ratio >= 5.51,
            `${theme} yellow switch thumb (${mName}) ${ratio.toFixed(2)}:1 < 5.51:1`,
          );
        }
      }
    }
  }

  // Absent or empty data-accent fallback resolves to themes.css --on-accent on all 5 theme blocks
  const sysDarkStart = themesCss.indexOf("@media (prefers-color-scheme: dark)");
  const sysLightStart = themesCss.indexOf(
    "@media (prefers-color-scheme: light)",
  );
  const darkDecls = parseThemeBlock(
    themesCss,
    /:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/,
  );
  const blackDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="black"\]\s*\{([^}]*)\}/,
  );
  const lightDecls = parseThemeBlock(
    themesCss,
    /\[data-theme="light"\]\s*\{([^}]*)\}/,
  );
  const sysDarkDecls = parseThemeBlock(
    themesCss.slice(sysDarkStart, sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );
  const sysLightDecls = parseThemeBlock(
    themesCss.slice(sysLightStart),
    /\[data-theme="system"\]\s*\{([^}]*)\}/,
  );

  for (const [mode, decls] of [
    ["dark", darkDecls],
    ["black", blackDecls],
    ["light", lightDecls],
    ["system-dark", sysDarkDecls],
    ["system-light", sysLightDecls],
  ]) {
    for (const attr of [null, ""]) {
      const resolved = resolveThumbColor(mode, attr, decls);
      assert.equal(resolved, decls["--on-accent"], `${mode} attr=${attr}`);
      const ratio = contrastRatio(
        parseColorValue(resolved),
        parseColorValue(decls["--accent"]),
      );
      assert.ok(
        ratio >= 3.0,
        `${mode} fallback (${attr === null ? "absent" : "empty"}) ${ratio.toFixed(2)}:1 < 3.0:1`,
      );
    }
  }

  // Unchecked switch thumb (var(--muted) on var(--surface-2)) across all themes + base colors
  const baseFamilies = {
    stone: [56.043, 0.007],
    zinc: [285.885, 0.009],
    mauve: [322.12, 0.02],
    olive: [107.4, 0.016],
    mist: [223.9, 0.012],
    taupe: [43.1, 0.013],
  };
  const uncheckedSurfaces = [
    ["dark-neutral", darkDecls["--muted"], darkDecls["--surface-2"]],
    ["black-neutral", blackDecls["--muted"], blackDecls["--surface-2"]],
    ["light-neutral", lightDecls["--muted"], lightDecls["--surface-2"]],
    [
      "system-dark-neutral",
      sysDarkDecls["--muted"],
      sysDarkDecls["--surface-2"],
    ],
    [
      "system-light-neutral",
      sysLightDecls["--muted"],
      sysLightDecls["--surface-2"],
    ],
  ];
  for (const [name, [h, c]] of Object.entries(baseFamilies)) {
    uncheckedSurfaces.push([
      `dark-${name}`,
      `oklch(0.71 ${c} ${h})`,
      `oklch(0.285 ${c} ${h})`,
    ]);
    const bm = themesCss.match(
      new RegExp(
        `\\[data-theme="black"\\]\\[data-base-color="${name}"\\]\\s*\\{([^}]*)\\}`,
      ),
    );
    assert.ok(bm, `missing black-${name} base block`);
    const bd = parseDecls(bm[1]);
    assert.ok(bd["--surface-2"], `missing --surface-2 in black-${name}`);
    uncheckedSurfaces.push([`black-${name}`, bd["--muted"], bd["--surface-2"]]);
  }
  for (const [sName, mutedRaw, surf2Raw] of uncheckedSurfaces) {
    assert.ok(mutedRaw && surf2Raw, `missing unchecked tokens for ${sName}`);
    const ratio = contrastRatio(
      parseColorValue(mutedRaw),
      parseColorValue(surf2Raw),
    );
    assert.ok(
      ratio >= 3.0,
      `${sName} unchecked switch thumb (--muted vs --surface-2) ${ratio.toFixed(2)}:1 < 3.0:1`,
    );
  }
});

test("GeneralSettingsTab Switch.Thumb source contracts preserve tracks, dimensions, and --switch-thumb-on", () => {
  const src = readFileSync(
    new URL("../components/settings/GeneralSettingsTab.tsx", import.meta.url),
    "utf8",
  );
  assert.equal((src.match(/<Switch\.Root\b/g) || []).length, 2);
  assert.equal((src.match(/<Switch\.Thumb\b/g) || []).length, 2);
  assert.equal(
    (src.match(/data-\[state=checked\]:bg-\[var\(--on-accent\)\]!/g) || [])
      .length,
    0,
  );
  assert.equal(
    (
      src.match(
        /data-\[state=checked\]:bg-\[var\(--switch-thumb-on,var\(--on-accent\)\)\]!/g,
      ) || []
    ).length,
    2,
  );
  assert.equal((src.match(/bg-\[var\(--surface-2\)\]!/g) || []).length, 2);
  assert.equal((src.match(/border-\[var\(--border\)\]!/g) || []).length, 2);
  assert.equal(
    (src.match(/data-\[state=checked\]:bg-\[var\(--accent\)\]!/g) || []).length,
    2,
  );
  assert.equal(
    (src.match(/data-\[state=checked\]:border-\[var\(--accent\)\]!/g) || [])
      .length,
    2,
  );
  assert.equal(
    (
      src.match(/h-\[22px\]! min-h-\[22px\]! w-\[38px\]! min-w-\[38px\]!/g) ||
      []
    ).length,
    2,
  );
  assert.equal((src.match(/\brensaku-switch(?!-thumb)\b/g) || []).length, 2);
  assert.equal(
    (
      src.match(
        /rensaku-switch-thumb absolute! top-\[1px\]! left-\[1px\]! block! h-\[18px\]! rounded-full! bg-\[var\(--muted\)\]!/g,
      ) || []
    ).length,
    2,
  );
  // Ensure Tailwind !important width/translate utilities cannot block behaviors.css squish motion
  assert.equal((src.match(/\bw-\[18px\]!/g) || []).length, 0);
  assert.equal(
    (src.match(/data-\[state=checked\]:translate-x-4!/g) || []).length,
    0,
  );

  const behaviorsCss = readFileSync(
    new URL("../styles/behaviors.css", import.meta.url),
    "utf8",
  );
  assert.match(behaviorsCss, /\.rensaku-switch-thumb\s*\{[^}]*width:\s*18px;/);
  assert.match(
    behaviorsCss,
    /\.rensaku-switch:active:not\(:disabled\)\s+\.rensaku-switch-thumb\s*\{[^}]*width:\s*24px;/,
  );
  assert.match(
    behaviorsCss,
    /\.rensaku-switch\[data-state="checked"\]\s+\.rensaku-switch-thumb\s*\{[^}]*transform:\s*translateX\(16px\);/,
  );
  assert.match(
    behaviorsCss,
    /\.rensaku-switch\[data-state="checked"\]:active:not\(:disabled\)\s+\.rensaku-switch-thumb\s*\{[^}]*transform:\s*translateX\(10px\);/,
  );
  assert.match(behaviorsCss, /cubic-bezier\(0\.34,\s*1\.38,\s*0\.64,\s*1\)/);
  const reducedMotionMatch = behaviorsCss.match(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*)\}\s*$/,
  );
  assert.ok(
    reducedMotionMatch,
    "missing @media (prefers-reduced-motion: reduce) block in behaviors.css",
  );
  const reducedMotionCss = reducedMotionMatch[1];
  assert.match(
    reducedMotionCss,
    /\.rensaku-switch-thumb\s*\{[^}]*transition:\s*none\s*!important;/,
  );
  // Match :not(:active) specificity ((0,5,0) and (0,6,0)) so reduced-motion beats normal hover stretch
  assert.match(
    reducedMotionCss,
    /\.rensaku-switch:hover:not\(:disabled\):not\(:active\)\s+\.rensaku-switch-thumb\s*,\s*\.rensaku-switch:active:not\(:disabled\)\s+\.rensaku-switch-thumb\s*\{[^}]*width:\s*18px;/,
  );
  assert.match(
    reducedMotionCss,
    /\.rensaku-switch\[data-state="checked"\]:hover:not\(:disabled\):not\(:active\)\s+\.rensaku-switch-thumb\s*,\s*\.rensaku-switch\[data-state="checked"\]:active:not\(:disabled\)\s+\.rensaku-switch-thumb\s*\{[^}]*transform:\s*translateX\(16px\);/,
  );
});

test("Batch 4: non-neutral System-Dark block matches Dark block tokens including disabled and scrollbar vars", () => {
  const parseDecls = (body) =>
    Object.fromEntries(
      body
        .split(";")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
          const idx = entry.indexOf(":");
          return [entry.slice(0, idx).trim(), entry.slice(idx + 1).trim()];
        }),
    );

  const darkMatch = themesCss.match(
    /\[data-base-color\]:not\(\[data-base-color="neutral"\]\)\[data-theme="dark"\]\s*\{([^}]*)\}/,
  );
  const sysDarkMatch = themesCss.match(
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*\[data-base-color\]:not\(\[data-base-color="neutral"\]\)\[data-theme="system"\]\s*\{([^}]*)\}\s*\}/,
  );
  assert.ok(darkMatch, "missing non-neutral dark block in themes.css");
  assert.ok(
    sysDarkMatch,
    "missing non-neutral system-dark block in themes.css",
  );

  const darkDecls = parseDecls(darkMatch[1]);
  const sysDarkDecls = parseDecls(sysDarkMatch[1]);
  assert.deepEqual(sysDarkDecls, darkDecls);
  for (const token of [
    "--disabled-text",
    "--scrollbar",
    "--scrollbar-hover",
    "--disabled-bg",
    "--disabled-border",
  ]) {
    assert.equal(sysDarkDecls[token], darkDecls[token], `mismatch on ${token}`);
  }
});
