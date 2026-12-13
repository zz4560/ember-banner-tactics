# ember-banner-tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/zz4560/ember-banner-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/zz4560/ember-banner-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**Ember Banner Tactics** is an original turn-based tactics game in plain HTML, CSS and
JavaScript — no libraries, no assets, no network requests. Five heroes of the Ember Banner
(Bram the Knight, Lyra the Archer, Selin the Ember Mage, Tova the Gale Rider and Mira the
Cleric) fight the Ashen warband across three hand-made 12×9 grid maps: the Ford of Cinders,
the Ruins of the Bell Tower, and the Warlord's Banner, ending in a boss fight against Varg
the Ashen Warlord.

Each round you move and attack with every hero in any order, then the enemy phase hunts
your weakest heroes, takes good ground and counterattacks. Blue tiles show reachable
moves (terrain costs movement), red tiles show attack range, and a dotted path previews
your route. Forests and forts grant defence, hills extend ranged reach, rivers and walls
block passage, and bridges are chokepoints worth holding. Every hero has a special ability
on a 3-round cooldown — Shield Wall, Piercing Volley, Ember Nova, Gale Charge and Mending
Light. A speed-ordered turn ribbon, unit detail panel, combat forecast and battle log keep
the whole fight readable. Defeat every enemy to clear a map (star-rated victory), lose all
five heroes and the banner falls. Story / Normal / Hard difficulties, optional WebAudio
sound, and full keyboard play are included.

Controls: click a hero, a blue tile to move, a red enemy to attack; arrows/WASD move the
cursor, Enter confirms, Tab cycles heroes, E ends the turn, Esc cancels, H shows help.

## Run it
```sh
python3 -m http.server 8080 --directory game
# then open http://localhost:8080 in a browser
# (or simply open game/index.html — everything works offline)

mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# copies game/ + screenshots/ to out/ and writes out/dossier.json
```
---
<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
