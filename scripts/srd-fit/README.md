# SRD fit scripts

These scripts rebuild the numbers behind `src/core/encounters/estimate/tables.ts`. The data source is the System Reference Document 5.2.1, licensed CC-BY-4.0 (attribution in `src/core/encounters/srd.ts`). The PDF is not committed.

```sh
curl -L -o SRD_CC_v5.2.1.pdf https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf
python3 scripts/srd-fit/extract.py SRD_CC_v5.2.1.pdf <scratch>      # needs pdftotext (poppler)
python3 scripts/srd-fit/structure.py <scratch>                      # writes <scratch>/structured.json, 330 stat blocks
npx esbuild scripts/srd-fit/fit.ts --bundle --platform=node --format=esm --outfile=<scratch>/fit.mjs
node <scratch>/fit.mjs <scratch>/structured.json                    # rewrites tables.ts and docs/research/data/srd-5.2.1-numbers.json
```

The SRD has no monster creation table. It gives only Experience Points by CR and Proficiency Bonus by CR. So the tables are fitted from the stat blocks themselves. See `docs/superpowers/specs/2026-12-31-homebrew-cr-design.md`.
