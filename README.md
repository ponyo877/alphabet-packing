# Alphabet Packing

Fit A to Z into the smallest square.

![The letters A to Z packed into a square](docs/record.png)

A puzzle for people and programs. The letters are Roboto Bold at 64 px. Turn them by whole degrees, move them by whole pixels, and do not let them overlap. The side of the square is your score.

- [Rules](RULES.md), in four lines
- The page checks a layout, draws it, lets you move letters by hand, posts it on X and keeps the ranking
- Based on [Hiragana Packing](https://x.com/suzakus/status/2132791911362764945) by @suzakus

## Check it yourself

`check.py` needs Python 3.8 or later and nothing else. It shares no code with the page, works offline, and takes a layout code, a link or a CSV file.

```console
$ git clone https://github.com/ponyo877/alphabet-packing && cd alphabet-packing
$ python3 site/kit/check.py AP1... --png layout.png
VALID
score: 180 px  (180 x 180)
fill : 71.56%
code : AP1...
```

To run the page without a server behind it, use `python3 -m http.server --directory site` and open <http://localhost:8000>. Everything except the ranking works.

## Write a solver

Start from [`masks_v1.json.gz`](site/kit/masks_v1.json.gz); [RULES.md](RULES.md#the-letters) describes the format and [`sample.csv`](site/kit/sample.csv) is a valid layout to begin with. `check.py layout.csv` prints the code to paste into the page.

## API

| | |
| --- | --- |
| `GET /api/layouts/<code>` | Verdict, score and overlaps as JSON |
| `GET /api/layouts/<code>.png` | Picture of the layout |
| `GET /api/ranking` | The ranking (best layout per name) and every layout that set a record |
| `POST /api/entries` | Enter the ranking with `{"code": "AP1...", "name": "...", "post": "https://x.com/..."}`. `post` is optional |
| `GET /<code>` | The page with that layout. Shared links show its picture |

## Develop

The page is plain HTML and JavaScript in `site/`. The API is a Cloudflare Worker in `worker/` with a D1 database.

```
npm install
npm run dev       # the page, the API and a local database on http://localhost:8787
npm test          # needs python3; also compares the page with check.py
npm run deploy    # creates the database on the first run
```

To remove an entry: `npx wrangler d1 execute DB --remote --command "DELETE FROM entries WHERE name = '...'"`

`site/kit/generate_masks.py` rebuilds the letter shapes from the pinned font, and `tools/build_worker_data.py` packs them for the Worker. Roboto is licensed under the SIL Open Font License 1.1.
