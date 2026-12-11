# Notes

## What it does
`node order.js /frames` prints the PNG names, one per line, in my best guess at the original order.

1. Each PNG is decoded with `pngjs` in worker threads and box-averaged to a 32x32 RGB feature (alpha
   ignored; gray, palette, 16-bit and RGBA are converted; tiny images use centre sampling for empty
   boxes). Workers store results by frame index, and a failed worker falls back to single-threaded decoding.
2. Distance between two frames is the mean absolute difference of their features.
3. Up to 6000 frames: build the full distance matrix, build a path with greedy edge matching, then improve
   it with open-path 2-opt (20 s budget).
4. Above 6000 frames the matrix is too big, so a seeded 24-dimensional projection shortlists 20 neighbours
   per frame, exact distances are computed only for those pairs, leftover fragments are joined using
   6x6 RGB endpoint distances, and candidate-restricted 2-opt and Or-opt improve the path (20 s budget).
5. Stdout is only filenames. Unreadable files are logged to stderr and printed last. If the solver throws,
   the error goes to stderr, the sorted names are printed and the exit code is 0. Timings and peak memory
   go to stderr.

## How I tested
I don't have your videos, so I made shuffled sets from real clips with ffmpeg and scored them with my own
tools in `tools/` (adjacent-pair accuracy, directed accuracy, Kendall tau). Clips are 320 px wide at 12 or
24 fps unless noted. They come from only a few source videos (the three "action" sets are one video, and
the three "cuts" sets are one video), so treat the numbers as rough.

| clip | frames | adjacent acc. | directed acc. (as output / reversed) | Kendall tau (as output) |
|---|---|---|---|---|
| static | 93 | 1.00 | 1.00 / 0.00 | 1.00 |
| action | 72 | 1.00 | 0.00 / 1.00 | -1.00 |
| action_hd (854 px wide) | 72 | 1.00 | 1.00 / 0.00 | 1.00 |
| cartoon (1 hard cut) | 84 | 0.99 | 0.00 / 0.99 | -0.95 |
| fade | 240 | 0.98 | 0.02 / 0.97 | -0.28 |
| cuts (3 hard cuts) | 240 | 0.95 | 0.32 / 0.64 | -0.41 |
| cuts_long (5 hard cuts) | 1440 | 0.98 | 0.24 / 0.74 | 0.09 |

I also stress-tested: 0, 1, 2 and 4 frames (including duplicates), mixed-case extensions and a stray `.txt`,
gray / palette / 16-bit / RGBA / 16x16 / 5x5 PNGs (all scored the same as the cartoon clip), 480 frames at
1920x1080, and 8160 synthetic 320x180 frames. Output was identical across repeated runs.

## Where it still goes wrong
- **Direction is not recovered.** A path and its reverse have the same cost, and the solver does not infer
  which way time runs, so the output is sometimes reversed. Directed accuracy shows this: 0 to 1 depending on
  the clip.
- **Hard cuts.** Inside a scene the order is almost perfect (adjacent accuracy 0.95 to 0.98), but the
  scenes are joined in the wrong order and orientation. In my clips the true boundaries had distances of
  about 64.6 to 91.2, and the solver's boundary joins were about 35.8 to 73.9, so the cheaper joins can favour
  the wrong arrangement.
- **Fast motion** inside a scene sometimes breaks into scrambled pieces (my `cuts` clip, frames 69 to 156).
- **Fades to or from black** make the start and end of a clip look alike. That is my explanation for the
  `fade` clip, and I only observed it on that one clip.
- **Decoding is the slow part.** The 480-frame 1920x1080 set took 28.2 s in total locally with 8 workers
  (27 s of that is decoding). In Docker it took 29 s from a native volume and 50 s with `--cpus 2`. With a
  Windows bind mount and the earlier version it took 172 s, and I think Docker Desktop's file sharing caused
  that but I did not isolate it. A long 1080p video on a small machine could take minutes.
- **Sparse mode** (above 6000 frames) is checked only for speed and memory (8160 synthetic frames:
  about 24 s, 719 MB), not for accuracy on real video.

## What I tried that did not help
- **Other features and distances.** On `cuts`, grayscale 64x64, Sobel gradients, brightness-normalised and
  a mix changed the result by one or two correct links out of 239, and the changes were larger on some
  other clips. L2 distance lost links on most clips (it gained one on `fade` and one on `cartoon`). The
  `mix` mode made the distance step about 2.4x slower on `cuts_long` (19 s vs 8 s). I kept RGB with mean
  absolute difference.
- **A stronger optimiser.** On all seven clips my path was at or below the cost of the true order under my
  distance, so on these clips minimising this distance does not guarantee recovering the true order. This does
  not show that the optimiser is optimal.
- **Hard-cut detection.** Rank the path edges by length and look at the longest 5%. A rank qualifies if its
  edge is at least 8x the median and at least 2x the next edge, and the qualifying rank with the largest
  ratio decides how many edges are cuts. Detected segments had purity 1.0 against reference segments found
  by the same rule on the true order. That measures agreement with the rule, not an independent check of
  scene boundaries. The detection is only logged to stderr and does not affect the output.
- **Arrow-of-time cues** on 9 sets. A brightness trend gave 6 forward / 6 backward votes. The skewness of
  frame-to-frame changes in sharpness (mean absolute Laplacian of luma) gave 3 forward / 5 backward, with the
  rest no vote. Ordering scenes by cheapest joins had a Kendall tau below the random mean on all three
  tested clips, and correct orientation counts were slightly above random on two clips and below on one.

## What I would do next
- Orient the path from motion cues (gravity, things entering a scene) and test that on many more clips.
- Order scenes with something better than pixel distance across a cut.
- Use a faster native PNG decoder if time limits are tight.

## Using AI
I planned the approach with an AI chat assistant and wrote most of the code with Codex from specific
prompts. I wrote the test sets, scorer, diagnosis and stress tools to check the code instead of trusting it,
and had Codex fact-check these notes against the source. Several of my own guesses were wrong in testing,
for example the two direction cues and the first cut-detection threshold.