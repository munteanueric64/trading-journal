# Samples

Example import files used by the tests. **All files here are synthetic**: account ids,
order ids, prices and times are invented. They reproduce only the *format* of real exports
and the edge cases seen in them. Never put real exports here.

| File | Format | Edge cases covered |
|---|---|---|
| `motivewave/Executions_sample.csv` | MotiveWave executions export | scale in/out, reversal, identical timestamps, interleaved symbols, UTC offset change (+0300 → +0200), average price not on tick, order ids out of time order, empty Commission / Fill Id |

Expected results for each sample are asserted in the importer tests next to the parser.
