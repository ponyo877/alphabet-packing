# Alphabet Packing

Fit A to Z into the smallest square: **<https://alphabet-packing.ponyo877.com>**

[![The letters A to Z packed into a square](docs/record.png)](https://alphabet-packing.ponyo877.com)

A puzzle for people and programs. The letters are the outlines of Roboto Bold. Turn them, move them, and do not let them overlap. The side of the square is your score, down to 0.01 px.

- [Rules](RULES.md), in four lines
- [The page](https://alphabet-packing.ponyo877.com) checks a layout, draws it, lets you move letters by hand, posts it on X and keeps the ranking
- Based on [Hiragana Packing](https://x.com/suzakus/status/2132791911362764945) by @suzakus

## Check it yourself

`check.py` needs Python 3.8 or later and nothing else. It shares no code with the page, works offline, and takes a layout code, a link or a CSV file.

```console
$ git clone https://github.com/ponyo877/alphabet-packing && cd alphabet-packing
$ python3 site/kit/check.py AP1... --png layout.png
VALID
score: 182.86 px  (182.86 x 182.86)
fill : 69.15%
code : AP1...
```

To run the page without a server behind it, use `python3 -m http.server --directory site` and open <http://localhost:8000>. Everything except the ranking works.

## Write a solver

Start from [`shapes.json`](site/kit/shapes.json); [RULES.md](RULES.md#the-letters) describes the format and [`sample.csv`](site/kit/sample.csv) is a valid layout to begin with. `check.py layout.csv` prints the code to paste into the page. A solver may work with ordinary decimals: round to 0.01 at the end, leave gaps of about 0.02 px, and let `check.py` decide.

## Move letters by hand

Drag a letter into its neighbors and let go: it slides out until it just touches them. Scroll on a selected letter to turn it. With the keyboard, the arrow keys push a letter until it touches, and Q and E turn it. Hold them, or the turn buttons, to keep turning slowly. Hold Shift for steps of 0.1.

## API

| | |
| --- | --- |
| `GET /api/layouts/<code>` | Verdict, score and overlaps as JSON |
| `GET /api/layouts/<code>.png` | Picture of the layout |
| `GET /api/ranking` | The ranking (best layout per name), the latest 50 entries, and every layout that set a record |
| `POST /api/entries` | Enter the ranking with `{"code": "AP1...", "name": "...", "post": "https://x.com/..."}`. `post` is optional |
| `GET /<code>` | The page with that layout. Shared links show its picture |

## Develop

The page is plain HTML and JavaScript in `site/`. The API is a Cloudflare Worker in `worker/`, which keeps the ranking in a Durable Object. Both run on [`cf`](https://developers.cloudflare.com/cf/), the Cloudflare CLI. Node.js 22.18 or later.

```
npm install
npm run dev       # the page and the API on http://localhost:8787
npm test          # needs python3; also compares the page with check.py
npm run deploy
```

To run your own copy online, remove the `domains` line from `cloudflare.config.ts` and sign in with `npx cf auth login` before you deploy.

To remove an entry, open the `Ranking` object named `main` in Data Studio on the Cloudflare dashboard and run `DELETE FROM entries WHERE name = '...'`.

`site/kit/generate_shapes.py` rebuilds the outlines from the pinned font, and `tools/build_text.py` builds the characters on the picture cards.

## License

The code is under the [MIT License](LICENSE). The outlines of the letters and the font file come from Roboto, under the [SIL Open Font License 1.1](site/fonts/OFL.txt).
