# Picks check: how shown lines actually did (run 2026-12-14)

Rerun any time: `npx tsx scripts/backtest-picks.ts both` (takes seconds).

Each past game day is replayed with only the stats available that morning: the picks page and the
opponent-defense numbers are rebuilt as they would have looked, then every shown line is checked
against what the player did that night. Players who didn't play are skipped (void). The ± margins
treat lines as independent, so they're on the optimistic side (several lines can come from one player).

Data: NBA 32 game days from Nov 10 (33,013 lines shown). NFL 32 game days from Oct 1 (8,501 lines).

## 1. Matchups: a small, real effect, but not worth re-ranking for

| | NBA | NFL |
|---|---|---|
| Matchup helps the bet | 90.0% | 84.1% |
| Neutral | 89.4% | 80.6% |
| Matchup works against it | 87.1% | 80.5% |

- The gap between a helpful and a tough matchup is about **3 points** in both sports.
- Going from "5–10% off average" to "10%+ off average" made no extra difference.
- **Re-ranking by matchup did not improve the top 20 lines per game** (NBA 88.6% → 88.7% with a mild
  weight, worse with stronger weights; NFL the same). The top of the list is mostly 10-of-10 lines,
  where the matchup matters least, and stronger weights push out consistent lines.
- **Decision:** keep matchups as tags and a filter, not in the ranking. They're most useful for
  choosing between two lines with similar records, and on NFL Yes lines (77.7% helps vs 74.1% tough).

## 2. What "8 of 10" really means next game

| Shown last-10 rate | NBA next game | NFL next game |
|---|---|---|
| 8 of 10 | 81.4% | 78.7% |
| 9 of 10 | 88.1% | 87.0% |
| 10 of 10 | 93.7% | 85.3% |

NBA records are well calibrated: a 10-of-10 line hits about 94%, not 100%. NFL 10-of-10 lines are
no better than 9-of-10 ones: fewer games, so a perfect run is easier to get by luck.

## 3. No lines are more reliable than Yes lines

| | NBA | NFL |
|---|---|---|
| Yes | 85.6% | 75.4% |
| No | 90.3% | 85.5% |

## Why a few points per leg matter for long combos

Every leg has to hit, so per-leg rates multiply. 17 legs at 94% each all hit about 35% of the time;
at 90%, 17%; at 87%, 9%.

---

# Update 2026-12-17: lines kept to a Kalshi-style range

Picks now only show lines in the usual range around a player's season average, like Kalshi's
ladders (points within 10, rebounds 3.5 below / 4 above, assists within 4, threes 2.5 below / 3.2
above; NFL: 60 passing yds, 1.6 passing TDs, 3 catches, 35 receiving or rushing yds). E.g. a 22-point
scorer gets 15+ to 30+, not "Yes 10+" or "No 40+". Every leg of the real Dec 6 combo is inside it.

Season replay with the range (34 NBA / 35 NFL game days):

| | NBA | NFL |
|---|---|---|
| Lines shown | 21,831 (was 33,013) | 5,882 (was 8,501) |
| All lines hit | 84.9% (was 89.0%) | 77.3% (was 81.9%) |
| 8 of 10 → next game | 80.1% | 75.3% |
| 9 of 10 → next game | 85.4% | 82.7% |
| 10 of 10 → next game | 89.5% | 79.6% |
| Yes / No | 84.2% / 85.3% | 73.5% / 79.9% |
| Matchup helps / neutral / works against | 86.4% / 85.0% / 82.8% | 79.8% / 76.6% / 75.1% |

The lower averages are the point: the removed lines were near-certain and practically unbettable,
and they inflated the numbers (and most of No's edge over Yes). Matchups now separate a little more
(~3.5 points NBA, ~5 NFL); worth re-testing as a ranking tie-breaker later.

**Same day, widened** (rebounds and assists −4.5/+5, threes −2.5/+3.5) after your examples (No 12+ rebounds for
Mobley and Lendeborg were being cut): NBA 26,829 lines, 86.3% hit; 8/10 → 80.8%, 9/10 → 86.4%, 10/10 → 91.0%.
