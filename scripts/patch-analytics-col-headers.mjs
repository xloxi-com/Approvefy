import fs from "node:fs";

const file = "app/lib/conversion-analytics-ui-i18n.ts";
let s = fs.readFileSync(file, "utf8");

if (!s.includes('colMetric: "Metric"')) {
  s = s.replace(
    '  colCountry: "Country",\n  allTimeHeading:',
    '  colCountry: "Country",\n  colMetric: "Metric",\n  colValue: "Value",\n  allTimeHeading:',
  );
}

const inserts = {
  fr: { colMetric: "Indicateur", colValue: "Valeur" },
  de: { colMetric: "Kennzahl", colValue: "Wert" },
  es: { colMetric: "Métrica", colValue: "Valor" },
  it: { colMetric: "Metrica", colValue: "Valore" },
  nl: { colMetric: "Statistiek", colValue: "Waarde" },
  pl: { colMetric: "Metryka", colValue: "Wartość" },
  pt: { colMetric: "Métrica", colValue: "Valor" },
};

for (const [lang, vals] of Object.entries(inserts)) {
  const marker = `\n  ${lang}: {`;
  const start = s.indexOf(marker);
  if (start < 0) continue;
  let end = s.length;
  for (const other of Object.keys(inserts)) {
    if (other === lang) continue;
    const i = s.indexOf(`\n  ${other}: {`, start + 1);
    if (i > start && i < end) end = i;
  }
  const close = s.indexOf("\n};", start);
  if (close > start && close < end) end = close;
  let block = s.slice(start, end);
  if (block.includes("colMetric:")) {
    console.log(lang, "has colMetric");
    continue;
  }
  block = block.replace(
    /colCountry:\s*"[^"]*",/,
    `colCountry: ${JSON.stringify(
      block.match(/colCountry:\s*"([^"]*)"/)?.[1] || "Country",
    )},\n    colMetric: "${vals.colMetric}",\n    colValue: "${vals.colValue}",`,
  );
  s = s.slice(0, start) + block + s.slice(end);
  console.log("added", lang);
}

fs.writeFileSync(file, s);
console.log("done");
