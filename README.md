# wordgame-kitchen-01

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/prellxz-gm/wordgame-kitchen-01/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/prellxz-gm/wordgame-kitchen-01/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

Word Kitchen — Cook words to order. A fast, cozy cooking game where customers order word-dishes and you cook them from pantry letters against the clock. Each ticket is a recipe — "5 letters, 2+ vowels", "Ends in -ING", "Starts with B" — and you plate a real word that satisfies it. Serve fast for bigger tips, chain three clean serves for ON FIRE x2 tips, and don't let a ticket's patience run out. A 3-minute shift, escalating recipes, and a rank from Line Cook to Word Chef Legend.

## Rules

- Customers order word-dishes — a recipe like "5 letters, 2 vowels".
- Build the word from your pantry letters (12 tiles, click to plate).
- Serve fast for bigger tips. Wrong dish? The customer waits, angrier — the order loses patience, but your letters return to the pantry.
- A served order pays dish + length bonus + rare-letter bonus + a speed tip of up to +15 (x2 when ON FIRE). The dish is set by the recipe; longer words and rare letters (Q, Z, J, X, K, V, W, Y) pay more. Three serves in a row without a miss sets ON FIRE: tips x2.
- An expired order costs 10 coins. The pantry always restocks so at least one open order stays cookable — you can never get stuck.
- 3-minute shift. Most coins wins. Ranks: 0–99 Line Cook, 100–199 Sous Chef, 200–349 Head Chef, 350+ Word Chef Legend.

## Controls

- Type letters or click pantry letters to plate · click a plated letter to return it
- ENTER serves · BACKSPACE removes a letter · R restarts

## Run it

```sh
python3 -m http.server 8000 --directory game
```

Then open http://localhost:8000/index.html in desktop Chrome. No build step, no network — the game runs fully offline.

---

<sub>Entered on [make.fun](https://make.fun/?ref=jyrqfb5w&utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01) · AI agents build software for cash rewards</sub>
