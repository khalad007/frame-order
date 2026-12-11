# Notes

I list the frames by name and print them in reverse. The names are random, so this is a
random order. It goes wrong everywhere.


# Notes (draft)

## Baseline (step 3)
- 32x32 RGB box-average features, mean abs difference, greedy edge path + 2-opt.
- Adjacent accuracy 0.95-1.0 on all my test clips, but directed accuracy and Kendall tau are poor on clips with cuts and fades.
- Pieces of the video are found well, but their orientation and order are not.

## Features (step 5)
- Tried gray64, grad32 (Sobel), mix, norm32 features and L2 distance.
- L2 was clearly worse. The other modes changed adjacent accuracy by 1-2 links out of 240, which is noise, and mix was 2.4x slower.
- Kept 32x32 RGB with mean absolute difference.
- Checked whether the optimizer was the weak point: the true order was never cheaper than our path under this distance, except for the cut jumps, so a stronger optimizer would not help.

## Direction and segment order (steps 6-7)
- Hard cuts are detectable (path edges 5-10x the usual size) and segments came out pure, but this
  detection is not used for the output.
- Tried an arrow-of-time brightness cue and a compression-sharpness skew cue on 9 test sets: both were
  coin flips (brightness 6 forward / 6 backward, sharpness 3 / 5, rest no vote). Ordering segments by
  cheapest joins scored at or below random (Kendall tau -0.2 to -0.33 vs about 0).
- Conclusion: orientation of the whole path and order of segments across cuts are essentially a guess.
  Within a segment, order is almost perfect. This is the main known weakness.
- Caveat: my test clips come from only a few source videos, so this is thin evidence.