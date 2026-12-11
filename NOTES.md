# Notes

## What it does
`node order.js /frames` prints the PNG names in my best guess at the original order.

1. Decode each PNG (`pngjs`, in worker threads) and box-average it to a 32x32 RGB feature. Any PNG type
   (gray, palette, 16-bit, RGBA) and any size works. Decoding is parallel but results are stored by
   frame index, so output is deterministic.
2. Distance between two frames is the mean absolute difference of their features.
3. Treat ordering as finding a short open path through all frames: greedy edge matching to build
   it, then 2-opt to improve it.
4. Above 6000 frames the full distance matrix is too big, so a sparse mode uses a seeded random
   projection to find 20 candidate neighbours per frame and only works with those edges.

Nothing but filenames goes to stdout. If a file can't be decoded it is printed last, and if the solver
throws, all names are printed in sorted order (exit code 0).

## How I tested
I don't have your videos, so I built shuffled sets from real clips with ffmpeg (scene cuts, fast motion,
a nearly static shot, a fade, a cartoon, 8 s native-resolution clips) and scored them with my own
tools in `tools/` (adjacent-pair accuracy, directed accuracy, Kendall tau).
Frames are 320 px wide and 12 or 24 fps, except for the native-resolution clips.

| clip | frames | adjacent acc. | directed acc. (as output / reversed) |
|---|---|---|---|
| static | 93 | 1.00 | 1.00 / 0 |
| action | 72 | 1.00 | 0 / 1.00 |
| action (1080p-ish) | 72 | 1.00 | 1.00 / 0 |
| cartoon | 84 | 0.99 | 0 / 0.99 |
| fade | 240 | 0.98 | 0.02 / 0.97 |
| cuts (3 hard cuts) | 240 | 0.95 | 0.32 / 0.64 |
| cuts_long (5 hard cuts) | 1440 | 0.98 | 0.24 / 0.74 |

## Where it still goes wrong
- **Direction is a coin flip.** The path is correct but sometimes comes out reversed, so directed
  accuracy and Kendall tau swing between about +1 and -1 (see the last column). Frame differences
  cannot tell forwards from backwards.
- **Hard cuts.** Inside a scene the order is nearly perfect, but the scenes are joined in the wrong
  order and orientation. Real joins cost 64-91 in my distance, while wrong joins cost 35-68, so
  choosing cheap joins picks the wrong ones.
- **Fast motion** inside a scene sometimes breaks into scrambled pieces (my `cuts` clip, frames 69-156).
- **Fades to or from black** make the start and end of a clip look alike, and the path can
  join them.
- **Decoding is the slow part.** About 0.1 s per 1080p frame per core, so a long 1080p video on a
  small machine could take minutes. 480 1080p frames took 29 s on 8 cores and 50 s on 2.
- My test clips come from a handful of source videos, so these numbers are rough.
- Sparse mode (above 6000 frames) is checked for speed and memory only (8160 frames: 24 s, 719 MB),
  not for accuracy on real video.

## What I tried that did not help
- **Other features and distances:** grayscale 64x64, Sobel gradients, brightness-normalised and a
  mix, and Euclidean distance. Euclidean was clearly worse. The rest moved accuracy by 1-2 links
  out of 240 and one was 2.4x slower, so I kept RGB + mean absolute difference.
- **A stronger optimiser:** I compared total path length of the true order and of mine. On every clip
  mine was as short or shorter, so the search is not the problem, the distance is.
- **Cut detection** (path edges at least 8x the median and a 2x gap) found the scenes correctly on every
  clip. It is only logged to stderr, since I couldn't use it to fix the order.
- **Arrow-of-time cues:** brightness trend (6 forward / 6 backward) and compression-sharpness
  skew (3 forward / 5 backward, rest no signal) were no better than chance. Ordering scenes by
  cheapest joins scored at or below random.

## What I would do next
- Orient the path using motion (gravity, objects entering a scene, fades) and test that on more
  clips.
- Find better scene order and orientation, probably with a model of how scenes follow each other
  rather than raw pixel distance.
- Faster PNG decoding (a native decoder) if time limits are tight.

## Using AI
I wrote most of the code with Codex from specific prompts, then reviewed it. The testing tools,
the stress tests (odd formats, 0-2 frames, 8000 frames, Docker with CPU and memory limits) and the
experiments above are how I checked it rather than trusting it. The Windows bind-mount slowness
I measured (172 s vs 29 s on a native volume) was Docker Desktop, not the code.