# 0015: A small doodle model, trained on Quick, Draw! and run on device

- Status: accepted
- Date: 2026-10-01
- Revised: 2026-12-03, with the air-drawn results (Evidence)

## Context

The brief's Phase 5 asks for:

- a doodle classifier trained on Google's Quick, Draw! dataset, with a pipeline in `ml/` (data prep, training, evaluation, and a quantized ONNX export);
- `ml/REPORT.md`, including results on domain shift;
- onnxruntime-web in the studio, loaded lazily.

The domain shift matters because the two kinds of drawing differ. Quick, Draw! was drawn with a mouse or a finger on a screen, in under 20 seconds. Afterglow's strokes are drawn in the air through a hand tracker, so they wobble, their corners come out rounded, and strokes break or join in other places.

## Decision

1. **Forty classes** (`ml/src/afterglow_ml/classes.py`).
   - They're things that are distinct from each other and can be drawn in the air in a few strokes: apple, house, cat, sun, umbrella, and so on.
   - Circle, square, triangle, and line are left out, because shape snapping ([ADR 0014](0014-shape-snapping.md)) handles them.

2. **Data.**
   - **Download:** for each class, the first 20,000 drawings that Quick, Draw!'s own model recognized, streamed from Google's public bucket. The download stops early instead of fetching whole files, which run to hundreds of MB.
   - **Split:** each class is shuffled with a fixed seed and split 80/10/10, giving 640,000 training, 80,000 validation, and 80,000 test images.

3. **One rasterizer, written twice.**
   - Strokes become a 28x28 image the same way in Python (`raster.py`) and in the browser (`packages/core/src/doodle/raster.ts`):
     - first Quick, Draw!'s simplified form: aligned to the top left, the longer side scaled to 0–255, and Douglas–Peucker simplification at 2 units;
     - then fitted into the image with a 2-pixel margin, with lines about 2 pixels wide and a soft 1-pixel edge.
   - **Parity cases:** `fixtures/doodle-raster-parity.json` holds seven cases written by the Python side, including Quick, Draw!-style integer strokes and Afterglow-style dense float strokes. The TypeScript side must match every pixel to within 1e-4. If the two drift apart, a test fails instead of accuracy quietly dropping.

4. **A small CNN** (`model.py`).
   - Three 3x3 convolution blocks with 32, 64, and 96 channels, each with batch norm and ReLU, and each halving the image.
   - Then a 128-unit dense layer, with dropout 0.3, and the 40 outputs.
   - About 190,000 parameters in all.

5. **Training** (`train.py`).
   - AdamW with a one-cycle schedule, label smoothing 0.05, 12 epochs, batches of 512, and a fixed seed. It runs on the Apple GPU (MPS) and takes 6 to 8 minutes on the M3 Pro.
   - The epoch with the best validation accuracy is kept.

6. **Augmentation stands in for air drawing.** It runs on the GPU, per batch:
   - an affine warp: ±12° rotation, 0.85–1.15 scale, slight stretch and shear, and shifts of up to 2 pixels;
   - a smooth wobble, from random offsets on a 4x4 grid upsampled to the image (up to about a pixel), like a hand wavering;
   - lines made thicker or softer for 45% of the images.

   The same model is also trained without augmentation (`--no-augment`). The two are compared on air-drawn doodles, which measures the domain shift and whether augmentation helps.

7. **Export** (`export.py`).
   - The model is exported to ONNX and checked against PyTorch.
   - It's then quantized statically to int8 (QDQ format, weights per channel), calibrated on validation images.
   - The int8 model ships if it loses at most 1 point of top-1 accuracy on the test split; otherwise the float32 one does.
   - `afterglow-ml export --ship` copies the model and its class list into `apps/web/public/models`.

8. **The augmented model ships,** although it's 1.1 points behind the plain one on the test split. The test split is Quick, Draw!, which is the domain augmentation gives up accuracy on; the bet is that it holds up better on air drawing. The air-drawn doodles bear this out (Evidence).

9. **In the studio** (`apps/web/src/studio/doodleModel.ts`).
   - **Runtime:** onnxruntime-web's WebAssembly runtime, single-threaded so the page needs no cross-origin isolation.
   - **Loading:** it's imported and the model fetched the first time a guess is needed, so the studio never loads it up front.
   - **What gets guessed** (`packages/core/src/doodle/group.ts`): the latest group of strokes, where each stroke began within 2 s of the previous one ending. A group is guessed once, 1.5 s after its last stroke ended. A group made only of snapped shapes isn't a doodle.
   - **Showing a guess:** "Looks like a house?" appears above the strokes when the model gives its top class a probability of at least 0.55.
   - **Accepting a guess:** a pinch on the guess, a click, or Y. Accepting names the drawing, and the files it saves are named after it. The pinch that accepts draws nothing.
   - **Failures:** if the model fails to load or run, guessing stops for the session and the error goes to the console. Painting carries on.

10. **Measuring the domain shift.**
    - **Recording:** `?record=doodles` asks for 12 of the 40 classes, three times each (12 s each), so 36 doodles per person. The classes are cat, house, sun, fish, tree, flower, smiley face, moon, star, apple, cloud, and umbrella. Sets are saved raw, under anonymous ids, in `fixtures/doodles`.
    - **Scoring:** `afterglow-ml evaluate` rasterizes them exactly as the studio does, and scores both models. It reports air-drawn accuracy next to test-split accuracy on the same 12 classes, plus every mistake.

## Evidence

On the held-out Quick, Draw! test split, 80,000 drawings, with the int8 models as shipped:

| Model     | Top-1 | Top-3 | Weakest classes                | Most common mistake          |
| --------- | ----- | ----- | ------------------------------ | ---------------------------- |
| Augmented | 94.6% | 98.7% | bird 84%, moon 85%, banana 88% | banana guessed as moon, 9.6% |
| Plain     | 95.7% | 99.0% | moon 86%, bird 89%, banana 91% | banana guessed as moon, 6.9% |

- **Quantization costs nothing:** int8 scores 94.55% against float32's 94.54% for the augmented model, and 95.69% against 95.70% for the plain one.
- **It shrinks the model** from 784 KB to 219 KB.
- **ONNX matches PyTorch** to within 2e-5 in the logits.
- **Inference is cheap:** about 0.04 ms per drawing on the CPU (onnxruntime in Python, M3 Pro).
- **End to end:** a house drawn with the mouse is guessed as a house, and accepting the guess names the saved file `afterglow-house-….json`. That test runs against the production build, so it loads the real model.
- **Unit tests** cover grouping (the 2 s join, the 1.5 s settle, and skipping snapped shapes), the label format, and the rasterizer parity on both sides.

**On air-drawn doodles:** one person (`p1`) drew 12 of the classes three times each. The full method and results are in [`ml/REPORT.md`](../../ml/REPORT.md). "Shown" is what the studio does: a guess appears only at a probability of 0.55 or more.

| Model     | Air-drawn top-1 | Shown and right | Shown and wrong | Mean probability of the true class: air, against Quick, Draw! |
| --------- | --------------- | --------------- | --------------- | ------------------------------------------------------------- |
| Augmented | 34 of 36        | 34              | 0               | 0.883, against 0.874                                          |
| Plain     | 34 of 36        | 30              | 2               | 0.833, against 0.881                                          |

- **Top-1 ties:** both models make the same two mistakes, a moon guessed as a banana and a tree guessed as a cloud.
- **Confidence doesn't.** The augmented model is as sure of itself on air drawings as on Quick, Draw!, and its mistakes are too unsure to show. The plain model is less sure on air drawings, so it hides four right guesses and shows its two wrong ones.

## Alternatives considered

- **A larger model, or a pretrained one.** 28x28 doodles don't need it, and a model under 250 KB loads in a moment.
- **Rasterizing the browser's strokes differently from training,** for example as drawn on screen. The model would then see different pixels than it was trained on. Simplifying to Quick, Draw!'s form first is part of making them the same.
- **Running the model on the server.** It's small enough to run on device, which keeps drawings on the device and adds no network delay.
- **WebGL or WebGPU execution.** The model is too small to benefit, and the GPU is already busy with rendering and hand tracking.
- **All 345 Quick, Draw! classes.** Many are hard to tell apart even on Quick, Draw!, and more are hard to draw in the air. Forty distinct ones give guesses that are right often enough to show.

## Consequences

- **The case for the augmented model rests on 36 doodles from one person.** A 34-of-36 score has a 95% confidence interval of about 82% to 98%. More people drawing with `?record=doodles` would firm it up. If they show the plain model doing better, it ships instead: run `export --name plain --ship`.
- **The first guess downloads the runtime,** about 3.7 MB of WebAssembly after compression (14 MB uncompressed). The browser caches it after that.
- **Quick, Draw! drawings were chosen by Google's own model.** Only drawings that model recognized are used, so the test split is easier than the full dataset.
- **Mistakes follow the shapes.** Banana and moon are both crescents; spider and sun are both a round middle with lines coming out of it.
