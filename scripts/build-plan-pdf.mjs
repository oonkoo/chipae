// Builds docs/platform-v2/chipae-platform-plan.pdf from the markdown beside it,
// so the PDF can never say something the documents don't.
//
// One-off, not a dependency:
//   npm i --no-save marked mermaid playwright && npx playwright install chromium
//   node scripts/build-plan-pdf.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { marked } = await import(pathToFileURL(require.resolve("marked")).href);
const { chromium } = require("playwright");

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "docs/platform-v2");
const files = [
  "README.md",
  "01-product-and-ux.md",
  "02-system-architecture.md",
  "03-games-and-input.md",
  "04-market-and-business.md",
  "05-roadmap-risks-review.md",
];
const image = (file) =>
  `data:image/${file.endsWith(".png") ? "png" : "jpeg"};base64,${readFileSync(file).toString("base64")}`;
const id = (file) => file.replace(/\.md$/, "").toLowerCase();
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

marked.use({
  renderer: {
    code({ text, lang }) {
      return lang === "mermaid"
        ? `<figure><pre class="mermaid">${escape(text)}</pre></figure>`
        : `<pre><code>${escape(text)}</code></pre>`;
    },
    link({ href, tokens }) {
      const target = files.find((file) => href.startsWith(file));
      return `<a href="${target ? `#${id(target)}` : href}">${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, text }) {
      return `<img alt="${text}" src="${image(path.join(dir, href))}">`;
    },
  },
});

const sections = files.map((file) => {
  const source = readFileSync(path.join(dir, file), "utf8")
    // The PDF needn't link to itself.
    .replace(/^\*\*PDF:\*\*.*\n/m, "");
  return { file, title: source.match(/^# (.+)$/m)[1], html: marked.parse(source) };
});

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Chipae everywhere: the platform plan</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito+Sans:wght@400..800&family=Geist+Mono:wght@400..600&display=block">
<style>
@page { size: A4; margin: 17mm 16mm 18mm }
@page cover { margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #1b1535; font: 400 10.3pt/1.5 "Nunito Sans", system-ui, sans-serif }
.cover { page: cover; height: 297mm; background: #1e1838; color: #f8f3e8; padding: 30mm 22mm; display: flex; flex-direction: column; break-after: page }
.cover img { width: 46mm; margin: 0 0 24mm }
.cover h1 { color: #f0bd3b; font-size: 47pt; line-height: 1.02; margin: 0 0 8mm; break-before: auto }
.cover p { font-size: 15pt; line-height: 1.4; max-width: 145mm; margin: 0 }
.cover nav { margin-top: auto }
.cover nav a { display: block; color: #f8f3e8; font-size: 12.5pt; padding: 2.3mm 0; border-top: .3mm solid #4a3f78 }
h1, h2, h3 { font-family: "Lilita One", system-ui, sans-serif; font-weight: 400; line-height: 1.14; break-after: avoid }
h1 { font-size: 27pt; margin: 0 0 5mm; color: #4a2fa3 }
h2 { font-size: 17pt; margin: 8.5mm 0 2.5mm }
h3 { font-size: 12.8pt; margin: 6mm 0 1.5mm; color: #4a2fa3 }
section + section { break-before: page }
p, ul, ol { margin: 0 0 3mm } li { margin-bottom: 1mm } p, li { orphans: 3; widows: 3 }
p:has(+ table), p:has(+ figure), p:has(+ ol), p:has(+ ul) { break-after: avoid }
a { color: #4a2fa3; text-decoration-color: #b9abe6; text-underline-offset: 1.5px }
table { break-inside: avoid; width: 100%; border-collapse: collapse; margin: 2mm 0 5mm; font-size: 9.1pt; line-height: 1.38 }
th { text-align: left; background: #ece7f8; font-weight: 700 }
th, td { padding: 1.7mm 2.3mm; vertical-align: top; border-bottom: .25mm solid #d9d2ec }
thead { display: table-header-group } tr { break-inside: avoid }
code { font: 500 8.9pt "Geist Mono", monospace; background: #f0ecf9; border-radius: 1mm; padding: .2mm 1mm }
figure { margin: 3mm 0 6mm; text-align: center; break-inside: avoid }
figure svg { max-height: 165mm; height: auto }
img { width: 100%; border-radius: 3mm; break-inside: avoid; margin: 2mm 0 4mm }
pre.mermaid { margin: 0 }
</style></head><body>
<div class="cover"><img alt="Chipae" src="${image(path.join(root, "public/chipae_logo.png"))}" style="border-radius:0">
<h1>Chipae everywhere</h1><p>The plan for one game table across phones, TVs and browsers: what players will feel, how it is built, and how it grows.</p>
<nav>${sections.map(({ file, title }) => `<a href="#${id(file)}" style="text-decoration:none">${file === "README.md" ? "Summary and decisions" : title}</a>`).join("")}
<p style="font-size:10.5pt;margin-top:8mm;color:#c6bde4">Proposed, 1 January 2027</p></nav></div>
${sections.map(({ file, html }) => `<section id="${id(file)}">${html}</section>`).join("")}
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.addScriptTag({ path: require.resolve("mermaid/dist/mermaid.min.js") });
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "base",
      fontFamily: '"Nunito Sans", system-ui, sans-serif',
      themeVariables: {
        fontFamily: '"Nunito Sans", system-ui, sans-serif', fontSize: "15px", primaryColor: "#ece7f8", primaryBorderColor: "#6a55b8", primaryTextColor: "#1b1535",
        lineColor: "#5c5288", clusterBkg: "#faf8ff", clusterBorder: "#cfc5ea", noteBkgColor: "#fff0cf",
        noteBorderColor: "#b07a10", actorBkg: "#e7ecff", actorBorder: "#4257c9", edgeLabelBackground: "#ffffff",
      },
      flowchart: { curve: "basis", nodeSpacing: 34, rankSpacing: 42 },
    });
    await window.mermaid.run({ querySelector: ".mermaid" });
  });
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  if (!fonts.some((family) => family.includes("Lilita"))) console.warn("Web fonts did not load; the PDF uses fallbacks.");
  await page.pdf({
    path: path.join(dir, "chipae-platform-plan.pdf"),
    preferCSSPageSize: true, printBackground: true, outline: true, tagged: true,
    displayHeaderFooter: true, headerTemplate: "<span></span>",
    footerTemplate: `<div style="width:100%;font:8px sans-serif;color:#6b6391;padding:0 16mm;display:flex;justify-content:space-between"><span>Chipae platform plan</span><span class="pageNumber"></span></div>`,
  });
} finally {
  await browser.close();
}
console.log("Wrote docs/platform-v2/chipae-platform-plan.pdf");
