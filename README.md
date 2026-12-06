# SortLoop Ecosystem v2.0 — Material Recovery Intelligence & Edge AI

**SortLoop Ecosystem v2.0** is an end-to-end Deep Learning waste classification and Material Recovery Facility (MRF) operations platform built for community waste banks and campus recycling hubs in Yogyakarta, Indonesia.

- **Live Web Console (GitHub Pages):** https://alhamidi1.github.io/sortloop-ecosystem/
- **GitHub Repository:** https://github.com/alhamidi1/sortloop-ecosystem
- **Demo Operator Account:** `reviewer@sortloop.app` / `SortLoop@2026!` (1-click **"Fill Demo Reviewer Account"** button on both Web & Android login screens)

---

## Ecosystem Architecture

```
┌──────────────────────────────┐       ┌──────────────────────────────────┐
│   Flutter Android Collector  │       │   React + Vite + Tailwind Web    │
│  • Camera / Gallery / Samples│       │  • MRF Live Queue & QA Override  │
│  • On-device ONNX Runtime    │       │  • Browser ONNX Runtime Web Lab  │
│  • Google OAuth + Email Auth │       │  • 3-Model Benchmark Analytics   │
└──────────────┬───────────────┘       │  • AI Shift Summary & CSV Export │
               │                       └─────────────────┬────────────────┘
               └───────────────────┬─────────────────────┘
                                   ▼
                ┌─────────────────────────────────────┐
                │     Supabase Cloud (ap-southeast-1) │
                │  • Auth (Google OAuth + Email/Pass) │
                │  • Postgres + RLS + Realtime        │
                │  • Storage Bucket (`waste-images`)  │
                │  • Edge Functions (`ai-advisor`,    │
                │    `shift-summary`)                 │
                └──────────────────┬──────────────────┘
                                   ▼
                ┌─────────────────────────────────────┐
                │  Multi-Provider Cloud AI Gateway    │
                │  Gemini → xKiro → Pollinations AI   │
                │  → Deterministic MRF Fallback       │
                └─────────────────────────────────────┘
```

---

## Deep Learning Training & ONNX Parity Results

All three architectures were trained on **Apple Silicon MPS** (`torch 2.9.1`) using the **TrashNet** dataset (`2,527` raw images → `3` exact SHA-256 duplicates removed → `2,524` unique images), split deterministically with `seed=42` (`1,766` train / `379` val / `379` test) across 6 classes (`cardboard`, `glass`, `metal`, `paper`, `plastic`, `trash`):

| Model Architecture | Params | Weights Size | Test Accuracy | Macro F1 | Macro ROC-AUC | MPS / CPU Latency |
|---|---:|---:|---:|---:|---:|---:|
| **Baseline Custom CNN** (4-block Conv+BN+ReLU+MaxPool) | 422,566 | 1.63 MB | 73.61% | 72.25% | 0.9443 | 2.07 ms / 6.23 ms |
| **MobileNetV3-Small** (Frozen ImageNet backbone + linear head) | 930,470 | 3.68 MB | 79.16% | 77.10% | 0.9654 | 12.54 ms / 109.01 ms |
| **MobileNetV3-Large** (Fine-tuned, cosine LR, label smoothing) | 4,209,718 | 16.26 MB (16.05 MB ONNX) | **95.51%** | **95.24%** | **0.9942** | 17.19 ms / 154.96 ms |

### PyTorch ↔ ONNX Runtime Parity (`ml/results/onnx_parity.json`)
- **Model File:** `ml/export/sortloop.onnx` (Opset 17, single-file export, input `"image"` `[1, 3, 224, 224]` ImageNet RGB NCHW, output `"logits"` `[1, 6]`)
- **Verification:** `19/19` (100%) top-1 agreement, `max_abs_diff = 1.609e-05` (`< 1e-4` threshold), `mean_abs_diff = 2.919e-06`

---

## Repository Layout

- `ml/` — PyTorch MPS training pipeline, SHA-256 deduplication, 3-model comparison metrics (`ml/results/`), 300 DPI charts (`ml/figures/`), and ONNX export (`ml/export/sortloop.onnx`).
- `supabase/` — SQL schema migrations (`stations`, `profiles`, `intake_logs`, `ai_advisories`, RLS policies, `waste-images` bucket) and Deno Edge Functions (`ai-advisor`, `shift-summary`).
- `web/` — React 18 + Vite + TypeScript + Tailwind CSS + ONNX Runtime Web MRF Operations Console (`base: '/sortloop-ecosystem/'`, `HashRouter`, `vercel.json`).
- `mobile/` — Flutter Android Collector App with native `onnxruntime-android:1.20.0` (`MainActivity.kt` MethodChannel), Camera/Gallery/TrashNet sample support, Google OAuth + Email Auth, AI Advisor integration, and Supabase sync.
- `postman/` — `SortLoop_Ecosystem.postman_collection.json` covering Auth, PostgREST, and both Edge Functions.
- `Dockerfile` & `compose.yaml` — Multi-stage production container (`node:22-alpine` → `nginx:1.27-alpine` with `application/wasm` MIME config).
- `.github/workflows/deploy-pages.yml` — Automated CI test, build, and GitHub Pages deployment workflow.

---

## Local Development & Verification

### 1. Web App (`web/`)
```bash
cd web
npm install
npm run copy-ort
npm test        # Vitest unit & integration tests (12 tests)
npm run build   # TypeScript check + Vite production bundle
```

### 2. Mobile Android App (`mobile/`)
```bash
cd mobile
flutter pub get
flutter analyze
flutter test
flutter build apk --release
```
Release APK output is archived at `deliverables/SortLoop-Ecosystem-v2.0-release.apk`.

### 3. Docker Container
```bash
docker compose up --build
# Open http://localhost:8080/sortloop-ecosystem/
```

---

## Google OAuth 3-Step Supabase Dashboard Setup Note

Both the Web App and Flutter Android App implement real Google OAuth (`supabase.auth.signInWithOAuth({ provider: 'google' })` and `app.sortloop.sortloopmobile://login-callback/`). To enable Google Sign-In in production:
1. Create an OAuth 2.0 Web Client ID in **Google Cloud Console** and add `https://karpnwyajjlmkegtotdk.supabase.co/auth/v1/callback` as an Authorized Redirect URI.
2. In **Supabase Dashboard → Authentication → Providers → Google**, paste the Client ID & Client Secret and enable the Google provider.
3. In **Supabase Dashboard → Authentication → URL Configuration**, add `https://alhamidi1.github.io/sortloop-ecosystem/` and `app.sortloop.sortloopmobile://login-callback/` to **Redirect URLs**.
