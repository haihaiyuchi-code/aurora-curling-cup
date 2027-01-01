# Aurora Curling Cup

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/haihaiyuchi-code/aurora-curling-cup/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/haihaiyuchi-code/aurora-curling-cup/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

A complete, original curling game under the northern lights. You are Aurora
Red; the computer is Glacier Blue. Four ends, six stones each per end, the
hammer (last stone) passing to the team that did not score. Draw into the
house, guard your counting stone, sweep it home — or play takeout weight and
blast theirs out. The sheet is seen from above with the house, both teams'
stones, brush trails, and the end, hammer and score always on screen.

## Run it

```sh
node serve.ts   # then open http://localhost:8080
```

Static files only, no network
requests; all art is drawn on canvas and all sound is synthesised with WebAudio.

- **Throw:** drag back from the stone and release (or ←/→ aim, ↑/↓ power, Enter)
- **Curl:** Q left, W straight, E right — the dashed line previews the curl
- **Sweep:** hold SPACE (or the mouse) while your stone slides; sweeping cuts
  friction and leaves a brush trail
- **P** pause, **M** mute, **R** restart; Rookie / Club / Champion AI

## The match

Real curling scoring: only the team with the stone closest to the button
counts, one point per stone closer than the opponent's best. Stones stopping
short of the hog line untouched are removed. The AI draws, guards and plays
takeouts depending on who is counting, with accuracy set by difficulty.
Stone-on-stone collisions, curl that grows as the stone slows, end summaries
and a cup final screen complete the match.

## Layout

- `game/` — the playable game (`index.html`, `src/main.js`, `src/audio.js`)
- `screenshots/` — four real renders of the game; the first is the cover
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` via `vendor/makefun-game.ts`
  (locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`)

MIT licensed; see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
