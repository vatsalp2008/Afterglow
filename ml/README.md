# afterglow-ml

The doodle model's training pipeline (Phase 5, [ADR 0015](../docs/adr/0015-doodle-model.md)):

1. Download a subset of Google's Quick, Draw! dataset.
2. Rasterize the strokes to 28x28, with the same logic as the browser.
3. Train a small CNN in PyTorch.
4. Export it to ONNX, quantized to int8.
5. Report its accuracy, including on doodles drawn in the air with Afterglow.

## Run the pipeline

Each step is one command. Steps that are already done are skipped or overwritten, so you can rerun the pipeline from any step.

```sh
uv sync
uv run afterglow-ml download                         # 20,000 drawings per class into data/raw (about 330 MB)
uv run afterglow-ml build                            # rasterized train/val/test splits in data/cache (about 190 MB)
uv run afterglow-ml train                            # the augmented model, into runs/augmented
uv run afterglow-ml train --name plain --no-augment  # the same model without augmentation, for comparison
uv run afterglow-ml export --ship                    # ONNX + int8, and copies the model to apps/web/public/models
uv run afterglow-ml export --name plain              # ONNX + int8 for the comparison model, not shipped
uv run afterglow-ml evaluate                         # scores both models into report/
```

`data/` and `runs/` are git-ignored.

## What it writes

- **`report/results.json`**, for each model:
  - top-1 and top-3 accuracy on the test split, overall and for each class;
  - the most-confused pairs;
  - CPU latency;
  - the training history;
  - accuracy on the air-drawn doodles in `fixtures/doodles`, when there are any.
- **`report/confusion-<model>.svg`:** the confusion matrix on the test split, as a heat map.

## Record air-drawn doodles

Open the studio with `?record=doodles`. It asks for 36 doodles, 12 subjects three times each. The set downloads as a JSON file: put it in `fixtures/doodles/`, then run `uv run afterglow-ml evaluate`.

## Rasterizer parity

Python and TypeScript each rasterize doodles their own way, and must agree to the pixel. `uv run afterglow-ml parity` rewrites `fixtures/doodle-raster-parity.json`, and both test suites check against it.

## Checks

```sh
uv run ruff check . && uv run ruff format --check .
uv run mypy
uv run pytest
```
