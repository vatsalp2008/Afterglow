# Doodle model report

Afterglow guesses what you drew in the air: "Looks like a house?" This report covers the model behind those guesses, how it was trained, and how well it does, both on Google's Quick, Draw! drawings and on doodles drawn in the air with Afterglow. The design decisions are in [ADR 0015](../docs/adr/0015-doodle-model.md).

## Summary

- **The model:** a small CNN with 190,000 parameters, recognizing 40 classes. It's 219 KB as int8 ONNX, and it runs in the browser in about 0.04 ms per drawing on the CPU.
- **On Quick, Draw!:** 94.6% top-1 and 98.7% top-3, over 80,000 held-out drawings.
- **On air-drawn doodles:** 94.4% top-1 (34 of 36) and 100% top-3. That's from one person, drawing 12 of the classes three times each.
- **Augmentation pays off where it was meant to.** It costs about 1 point on Quick, Draw!. On air drawings it holds up and the plain model doesn't:
  - **In the studio:** the augmented model would show the right guess for 34 of the 36 air doodles and never a wrong one. The plain model would show 30 right and 2 wrong.
  - **Confidence:** the augmented model's confidence in the right answer is as high on air drawings as on Quick, Draw!. The plain model's drops.
- **The augmented model ships.** The evidence is consistent with that choice but small (Limitations).

## Data

- **Source:** [Quick, Draw!](https://github.com/googlecreativelab/quickdraw-dataset)'s simplified drawings: strokes made with a mouse or a finger, in under 20 seconds.
- **Classes:** 40 that are distinct from each other and can be drawn in the air in a few strokes, from apple to umbrella (`src/afterglow_ml/classes.py`). Circle, square, triangle, and line are left out, because shape snapping handles them.
- **Per class:** the first 20,000 drawings that Quick, Draw!'s own model recognized.
- **Splits:** each class is shuffled with a fixed seed and split 80/10/10. That's 640,000 drawings for training, 80,000 for validation, and 80,000 for testing.
- **Images:** strokes become 28x28 images the same way in Python and in the browser. Both sides are tested against the same parity cases (`fixtures/doodle-raster-parity.json`), so the model sees the same pixels in training and in the studio.

## Model and training

- **Architecture:** three 3x3 convolution blocks (32, 64, and 96 channels, each with batch norm, ReLU, and 2x2 max pooling), then a 128-unit dense layer with dropout 0.3, and the 40 outputs.
- **Training:** AdamW with a one-cycle schedule (peak learning rate 0.003, weight decay 0.0001), label smoothing 0.05, 12 epochs of batches of 512, and seed 7. It runs on the Apple GPU (MPS) of an M3 Pro.
- **Two models,** the same except for augmentation:

| Model     | Augmentation | Best validation top-1 | Training time |
| --------- | ------------ | --------------------- | ------------- |
| Augmented | yes          | 94.6%                 | 7.5 min       |
| Plain     | no           | 95.5%                 | 6.2 min       |

The augmentation stands in for how air drawing differs from Quick, Draw!. It runs on the GPU, per batch:

- **An affine warp:** rotation within ±12°, scale 0.85–1.15, slight stretch and shear, and shifts of up to 2 pixels.
- **A smooth wobble** of up to about a pixel: random offsets on a 4x4 grid, upsampled to the image. It's like a hand wavering in the air.
- **Line weight:** lines are made thicker for 25% of images and softer for 20%.

## Export

- **ONNX:** both models are exported to ONNX and checked against PyTorch, agreeing to within 2e-5 in the logits.
- **Quantization:** both are then quantized statically to int8 (QDQ format, weights per channel), calibrated on validation images.
- **Quantization costs nothing:**

| Model     | float32 top-1 | int8 top-1 | float32 size | int8 size |
| --------- | ------------- | ---------- | ------------ | --------- |
| Augmented | 94.54%        | 94.55%     | 784 KB       | 219 KB    |
| Plain     | 95.70%        | 95.69%     | 784 KB       | 219 KB    |

The int8 models are the ones evaluated below, and the ones the browser runs.

## Results on Quick, Draw!

80,000 held-out test drawings, 2,000 per class:

| Model     | Top-1 | Top-3 | Guess shown and right | Guess shown and wrong |
| --------- | ----- | ----- | --------------------- | --------------------- |
| Augmented | 94.6% | 98.7% | 90.8%                 | 2.2%                  |
| Plain     | 95.7% | 99.0% | 92.2%                 | 1.8%                  |

"Shown" is what the studio does: it shows a guess only when the model gives it a probability of at least 0.55, and stays quiet otherwise.

**Weakest classes** (augmented): bird 84%, moon 85%, banana 88%, spider 90%, light bulb 91%.

**The most common mistakes** follow the shapes:

| Drawn      | Guessed  | Augmented | Plain |
| ---------- | -------- | --------- | ----- |
| banana     | moon     | 9.6%      | 6.9%  |
| moon       | banana   | 5.7%      | 5.7%  |
| spider     | sun      | 6.1%      | 3.5%  |
| sun        | spider   | 3.2%      | 3.3%  |
| moon       | pizza    | 3.2%      | 2.5%  |
| light bulb | mushroom | 3.1%      | 2.0%  |

- **Banana and moon** are both crescents.
- **Spider and sun** are both a round middle with lines coming out of it.
- **A pizza slice** is a wedge with a curved side.

The full confusion matrices are in [`report/confusion-augmented.svg`](report/confusion-augmented.svg) and [`report/confusion-plain.svg`](report/confusion-plain.svg).

## Domain shift: doodles drawn in the air

**What changes in the air.** Afterglow's strokes come from a hand tracker, not a mouse:

- lines wobble;
- corners come out rounded;
- strokes break or join in different places.

The question is how much accuracy this costs, and whether augmentation helps.

**The doodles.** One person (`p1`) recorded them in the studio with `?record=doodles`. That's 12 of the 40 classes, three times each, 12 seconds per doodle, in as many strokes as they liked: cat, house, sun, fish, tree, flower, smiley face, moon, star, apple, cloud, and umbrella. They're in `fixtures/doodles`. They're rasterized exactly as the studio does it, and scored with the same int8 models.

**The comparison** puts the air-drawn doodles next to the Quick, Draw! test drawings of the same 12 classes (24,000 drawings):

| Model     | Drawings                      | Top-1          | Top-3  | Guess shown and right | Guess shown and wrong | Mean probability of the true class |
| --------- | ----------------------------- | -------------- | ------ | --------------------- | --------------------- | ---------------------------------- |
| Augmented | Quick, Draw!, same 12 classes | 94.6%          | 98.7%  | 90.6%                 | 2.2%                  | 0.874                              |
| Augmented | **Air-drawn (36)**            | **94.4%** (34) | 100%   | **94.4%** (34)        | **0%** (0)            | **0.883**                          |
| Plain     | Quick, Draw!, same 12 classes | 95.5%          | 99.0%  | 91.8%                 | 1.9%                  | 0.881                              |
| Plain     | **Air-drawn (36)**            | **94.4%** (34) | 100%   | **83.3%** (30)        | **5.6%** (2)          | **0.833**                          |

**Reading the results:**

- **Top-1 doesn't separate the models.** Both get 34 of 36, and they make the same two mistakes: a moon guessed as a banana, and a tree guessed as a cloud. Both are among the confusions above.
- **Confidence does.**
  - **The augmented model** is as sure of itself on air drawings as on Quick, Draw! (0.883 against 0.874). Its two mistakes come with low confidence, so the studio wouldn't show them.
  - **The plain model** is less sure on air drawings (0.833 against 0.881). It would stay quiet on four doodles it got right, and show its two mistakes.
- **That is the effect augmentation was meant to have.** Air drawing makes the plain model unsure; the augmented model was trained on wobbly, warped drawings, and isn't thrown by them.

## Speed

- **The model:** about 0.04 ms per drawing on the CPU, with onnxruntime in Python on an M3 Pro. That's the median over 500 single-drawing runs.
- **In the browser:** the stats panel (H) shows the time for the last guess, rasterizing included.
- **The first guess** also downloads onnxruntime-web's WebAssembly runtime, which is 3.7 MB compressed. The browser caches it after that.

## Limitations

- **One person, 36 doodles.** A 34-of-36 score has a 95% confidence interval of about 82% to 98% (Wilson). The difference between the models is in the direction augmentation predicts, but it rests on a handful of doodles. More people drawing would firm it up: each records with `?record=doodles` under their own anonymous id.
- **12 of the 40 classes were drawn in the air.** The other 28 are only measured on Quick, Draw!.
- **Quick, Draw! drawings were picked by Google's own model.** Only drawings it recognized were downloaded, so the test split is easier than the full dataset.
- **The person who drew the air doodles also built the system,** and knew which subjects the model handles. Other people may draw in ways it hasn't seen.

## Reproduce

From `ml/`:

```sh
uv sync
uv run afterglow-ml download
uv run afterglow-ml build
uv run afterglow-ml train
uv run afterglow-ml train --name plain --no-augment
uv run afterglow-ml export --ship
uv run afterglow-ml export --name plain
uv run afterglow-ml evaluate
```

- `evaluate` writes every number in this report to [`report/results.json`](report/results.json), along with the confusion matrices.
- **Hardware:** training ran on an Apple M3 Pro. Results on other hardware differ slightly, because training on the GPU isn't bit-for-bit deterministic.
