# ML plan

> **Status (people-photo version):** this folder is a uv workspace (`pyproject.toml`, `uv.lock`, Python 3.12). `uv run sh-filter <folder>` marks which images contain a person, using the same rule as the app's person gate. The sections below were written for the earlier sunset/landscape version; the current ML plan is [PRODUCT_PLAN.md section 9](../../Documentation/PRODUCT_PLAN.md) and [ML_SETUP_UV.md](../../Documentation/ML_SETUP_UV.md). Run commands are in [RUNNING.md](../../Documentation/RUNNING.md).

The app currently runs on rules. The Afifi archives were audited by `sh-exposure-audit`: they contain paired image correction references and expert test ratings, not scalar EV labels. A local five-epoch prototype has been trained against the paired references and evaluated on the validation split. It lowered average pixel MAE from 0.1587 to 0.1295, but worsened the neutral exposure variant and did not close the visible gap to expert references. Its auxiliary EV head uses controlled rendering offsets, not expert portrait-preference labels, and is not ready to guide users. The prototype is research-only, stays out of the app, and has not passed held-out expert-rating or real-phone portrait evaluation. See the [exposure research plan](../../Documentation/plans/2026-11-29-exposure-training-plan.md) and full local report under `runs/exposure_research/20261129T185537Z/`.

The older aesthetic scorer proposal below is still a proposal; AVA has not been downloaded or licensed for this app. Any model intended for the browser must be tested on real phones before use.

## 1. Aesthetic scorer (first model)

- **Goal:** predict how good a frame looks, 1–10, so auto-capture fires on genuinely good photos rather than rule-perfect ones.
- **Approach:** NIMA. Backbone predicts a distribution over 10 score buckets; train with earth mover's distance loss; the score is the mean of the distribution.
- **Data:** AVA (check its terms before shipping anything trained on it). Filter to landscape/sunset-like images by tag or by a quick pretrained classifier. For fine-tuning on your own genre, collect permissively licensed photos (Unsplash, Wikimedia Commons) and rate a few hundred yourself.
- **Train:** PyTorch in Colab, pretrained ImageNet weights, freeze the backbone for the first epochs.
- **Export:** PyTorch → ONNX → `onnxruntime-web`, or Keras → `tensorflowjs_converter` for TF.js. Quantise to int8/float16 and measure on a real phone.

## 2. Plugging it in

1. Put the exported model in `public/models/aesthetic/`.
2. Load it once in `App.jsx`; run it on the same downscaled canvas, at a lower rate than the rule loop (about 2–3 per second is enough).
3. Blend in `evaluate()`: `score = 0.5 * ruleScore + 0.5 * mlScore`, and feed the blended score to `useAutoCapture`.

## 3. Later models

- Horizon/sun detection: a tiny segmentation head (sky vs ground) to replace the brightness heuristics.
- Direction hints learned from data: take well-rated photos, crop or shift them randomly, and train a model to predict the shift that restores the original. This gives learned "move left / tilt up" without hand-written rules, but needs a lot of rated photos per genre.

## Evaluation

Hold out a set of photos you personally rate. Track correlation between predicted and human score, and test the app outdoors at golden hour on the target phone before trusting any number.
