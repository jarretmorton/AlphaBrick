# Catch test: results (J10h)

Run once on 2026-12-24 at the pinned checker, 4e00fb7: **10 of 13 breaks
caught (77%)**. Two of the three misses were expected; break 4 was not.

- `breaks.yaml`: the 13 edits and the expected results, committed before the
  run (eae915c) and not changed since.
- `results.json`: every blocking issue and new warning the checker gave.
- `scripts/catch-test.ts` makes the broken copies again and judges them. A
  break is caught only if a blocking issue names the broken part.

| # | Set | Break | Expected | Result |
|---|---|---|---|---|
| 1 | 889-1 | 3021 plate sunk 4 LDU | collision | caught, as expected (floating too) |
| 2 | 889-1 | 3956 bracket shifted 1 LDU | floating | caught, as expected; the 6 parts it carries float too |
| 3 | 889-1 | 3022 plate duplicated | duplicate | caught, as expected (collision too) |
| 4 | 889-1 | minifig lifted 24 LDU | one floating group, the whole minifig | **missed**: no blocking issue at all |
| 5 | 1621-1 | 3022 plate stretched 5% | invalid rotation | caught, as expected |
| 6a | 1621-1 | 3749 pin deleted | missed | missed, as expected |
| 6b | 8256-1 | 3749 pin deleted | floating rim and tyre | caught, as expected |
| 7 | 1621-1 | colour 9999 | colour | caught, as expected |
| 8 | 8256-1 | 3705 axle moved 2 LDU | collision, and floating axle, bush, rim and tyre | caught; all four float, but as two groups (the bush on its own) where `breaks.yaml` asks for one |
| 9 | 8256-1 | 4019 gear turned 11.25° | missed | missed, as expected |
| 10 | 8256-1 | 44294 axle mirrored | mirrored | caught, as expected |
| 11 | 8260-1 | 32524 beam moved 30 LDU | collision, nothing floating | caught, as expected |
| 12 | 8260-1 | subModel-3 lifted 8 LDU | its 7 parts floating | caught by 6 collisions; its parts are not reported floating, and 3 others are (32523, 2780, 32523 at `:36`-`:38`) |

Three results differ from what was expected: 4, 8 and 12.

**Traced afterwards: 4 and 12 share one cause.** A loose sub-model counted as
resting, and so as a separate model, when it touched any part from any side. The
minifig's legs pass 0.3 LDU from the steering stand (3829c01); subModel-3 collides
with its neighbours. Since J20 it must stay put under gravity, and both copies are
reported as expected (11 and 7 parts floating). This does not change the result
above, which measured the checker before that fix.

**A scoring mistake, corrected without a second run.** The script first printed
3 of 13. It compared file names exactly, while the checker reports them in
lower case, so no part in a file with a capital letter in its name could match.
The comparison was fixed and the recorded output scored again (`--rescore`);
the checker was not run again, and no recorded issue or expectation changed.
The first scoring is in the commit before this one.

The run had no Rebrickable data, so L4 was skipped. L4 gives warnings only, so
it could not have changed a catch.
