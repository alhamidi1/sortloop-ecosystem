"""SortLoop Ecosystem v2.0 — PyTorch MPS Training, Evaluation, Charts & ONNX Export.

Trains and evaluates 3 models on deduplicated TrashNet (seed=42, 70/15/15 split):
  1. Baseline Custom CNN (4-block Conv+BN+ReLU+MaxPool from scratch)
  2. MobileNetV3-Small (frozen ImageNet backbone + linear head)
  3. MobileNetV3-Large (fine-tuned with augmentation, cosine annealing, label smoothing)

Outputs:
  - ml/results/splits.json
  - ml/results/model_comparison.json
  - ml/results/onnx_parity.json
  - ml/figures/{dataset_distribution,training_curves,model_comparison_bar,confusion_matrix_best,roc_curves}.png
  - ml/export/sortloop.onnx (single self-contained ONNX opset 17 file)
  - ml/export/model_config.json
  - ml/export/samples/{cardboard,glass,metal,paper,plastic,trash}.jpg + index.json
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import shutil
import time
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import onnx
import onnxruntime as ort
import seaborn as sns
import torch
from PIL import Image
from sklearn.metrics import (
    accuracy_score,
    auc,
    classification_report,
    confusion_matrix,
    precision_recall_fscore_support,
    roc_curve,
)
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import label_binarize
from torch import nn
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

SEED = 42
IMAGE_SIZE = 224
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]
CLASSES = ["cardboard", "glass", "metal", "paper", "plastic", "trash"]

ML_DIR = Path(__file__).resolve().parent
DATA_DIR = ML_DIR / "data" / "dataset-resized"
RESULTS_DIR = ML_DIR / "results"
FIGURES_DIR = ML_DIR / "figures"
EXPORT_DIR = ML_DIR / "export"
WEIGHTS_DIR = ML_DIR / "weights"

for d in (RESULTS_DIR, FIGURES_DIR, EXPORT_DIR, EXPORT_DIR / "samples", WEIGHTS_DIR):
    d.mkdir(parents=True, exist_ok=True)


def set_seed(seed: int = SEED) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.backends.mps.is_available():
        torch.mps.manual_seed(seed)


class ImagePathDataset(Dataset):
    """Dataset loading RGB images from disk with deterministic or augmented transforms."""

    def __init__(self, paths: list[Path], labels: list[int], transform: transforms.Compose):
        self.paths = paths
        self.labels = labels
        self.transform = transform

    def __len__(self) -> int:
        return len(self.paths)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, int]:
        with Image.open(self.paths[idx]) as img:
            rgb = img.convert("RGB")
            return self.transform(rgb), self.labels[idx]


class BaselineCustomCNN(nn.Module):
    """4-block Conv+BN+ReLU+MaxPool baseline CNN trained from scratch."""

    def __init__(self, num_classes: int = 6):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(3, 32, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(32, 64, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(64, 128, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            nn.Conv2d(128, 256, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
        )
        self.pool = nn.AdaptiveAvgPool2d(1)
        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.30),
            nn.Linear(256, 128),
            nn.ReLU(inplace=True),
            nn.Dropout(0.20),
            nn.Linear(128, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = self.features(x)
        x = self.pool(x)
        return self.classifier(x)


def deduplicate_and_split() -> tuple[list[Path], list[int], dict[str, np.ndarray], dict[str, Any]]:
    """Perform exact SHA-256 deduplication and stratified 70/15/15 split."""
    if not DATA_DIR.exists():
        raise FileNotFoundError(f"TrashNet directory not found: {DATA_DIR}")

    seen_hashes: dict[str, str] = {}
    duplicates: list[dict[str, str]] = []
    files: list[Path] = []
    labels: list[int] = []
    raw_counts = {c: 0 for c in CLASSES}
    unique_counts = {c: 0 for c in CLASSES}

    for cls_idx, cls_name in enumerate(CLASSES):
        cls_dir = DATA_DIR / cls_name
        for p in sorted(cls_dir.glob("*.jpg")):
            raw_counts[cls_name] += 1
            digest = hashlib.sha256(p.read_bytes()).hexdigest()
            rel = str(p.relative_to(DATA_DIR))
            if digest in seen_hashes:
                duplicates.append({"duplicate": rel, "original": seen_hashes[digest], "sha256": digest})
                continue
            seen_hashes[digest] = rel
            files.append(p)
            labels.append(cls_idx)
            unique_counts[cls_name] += 1

    idx = np.arange(len(files))
    labels_arr = np.array(labels)
    train_idx, temp_idx = train_test_split(
        idx, test_size=0.30, stratify=labels_arr, random_state=SEED
    )
    val_idx, test_idx = train_test_split(
        temp_idx, test_size=0.50, stratify=labels_arr[temp_idx], random_state=SEED
    )

    def count_by_class(indices: np.ndarray) -> dict[str, int]:
        counts = np.bincount(labels_arr[indices], minlength=len(CLASSES))
        return {CLASSES[i]: int(counts[i]) for i in range(len(CLASSES))}

    split_meta = {
        "seed": SEED,
        "raw_total": int(sum(raw_counts.values())),
        "duplicates_removed": len(duplicates),
        "unique_total": len(files),
        "raw_per_class": raw_counts,
        "unique_per_class": unique_counts,
        "split_counts": {
            "train": int(len(train_idx)),
            "val": int(len(val_idx)),
            "test": int(len(test_idx)),
        },
        "split_per_class": {
            "train": count_by_class(train_idx),
            "val": count_by_class(val_idx),
            "test": count_by_class(test_idx),
        },
        "duplicates": duplicates,
        "splits": {
            "train": [str(files[i].relative_to(DATA_DIR)) for i in train_idx],
            "val": [str(files[i].relative_to(DATA_DIR)) for i in val_idx],
            "test": [str(files[i].relative_to(DATA_DIR)) for i in test_idx],
        },
    }
    (RESULTS_DIR / "splits.json").write_text(json.dumps(split_meta, indent=2) + "\n")
    splits = {"train": train_idx, "val": val_idx, "test": test_idx}
    return files, labels, splits, split_meta


@torch.inference_mode()
def evaluate_model(
    model: nn.Module,
    loader: DataLoader,
    device: torch.device,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return (y_true, y_pred, y_prob) on the given DataLoader."""
    model.eval()
    ys: list[np.ndarray] = []
    probs: list[np.ndarray] = []
    for xb, yb in loader:
        xb = xb.to(device)
        logits = model(xb)
        p = torch.softmax(logits, dim=1).cpu().numpy()
        probs.append(p)
        ys.append(yb.numpy())
    y_true = np.concatenate(ys)
    y_prob = np.concatenate(probs)
    y_pred = y_prob.argmax(axis=1)
    return y_true, y_pred, y_prob


def benchmark_latency(model: nn.Module, device: torch.device, runs: int = 50) -> dict[str, float]:
    """Measure single-image inference latency (ms) on MPS and CPU."""
    dummy = torch.randn(1, 3, IMAGE_SIZE, IMAGE_SIZE)
    results: dict[str, float] = {}

    for dev_name, dev in [("mps", device), ("cpu", torch.device("cpu"))]:
        m = model.to(dev).eval()
        x = dummy.to(dev)
        with torch.inference_mode():
            for _ in range(10):
                _ = m(x)
            if dev.type == "mps":
                torch.mps.synchronize()
            times_ms: list[float] = []
            for _ in range(runs):
                t0 = time.perf_counter()
                _ = m(x)
                if dev.type == "mps":
                    torch.mps.synchronize()
                times_ms.append((time.perf_counter() - t0) * 1000.0)
        arr = np.array(times_ms)
        results[f"{dev_name}_mean_ms"] = round(float(arr.mean()), 3)
        results[f"{dev_name}_p50_ms"] = round(float(np.percentile(arr, 50)), 3)
        results[f"{dev_name}_p95_ms"] = round(float(np.percentile(arr, 95)), 3)

    model.to(device)
    return results


def compute_metrics_bundle(
    model_id: str,
    display_name: str,
    architecture_summary: str,
    model: nn.Module,
    ckpt_path: Path,
    test_loader: DataLoader,
    device: torch.device,
    history: list[dict[str, Any]],
    best_epoch: int,
    best_val_acc: float,
    train_seconds: float,
) -> dict[str, Any]:
    """Evaluate on test split and assemble full metrics dict."""
    y_true, y_pred, y_prob = evaluate_model(model, test_loader, device)
    test_acc = float(accuracy_score(y_true, y_pred))
    report = classification_report(y_true, y_pred, target_names=CLASSES, output_dict=True, zero_division=0)
    cm = confusion_matrix(y_true, y_pred)

    y_bin = label_binarize(y_true, classes=list(range(len(CLASSES))))
    roc_data: dict[str, Any] = {}
    aucs: list[float] = []
    for i, cls in enumerate(CLASSES):
        fpr, tpr, _ = roc_curve(y_bin[:, i], y_prob[:, i])
        cls_auc = float(auc(fpr, tpr))
        aucs.append(cls_auc)
        # Keep up to 60 points per curve for crisp plotting & compact JSON
        step = max(1, len(fpr) // 60)
        fpr_s = fpr[::step].tolist()
        tpr_s = tpr[::step].tolist()
        if fpr_s[-1] != 1.0:
            fpr_s.append(1.0)
            tpr_s.append(1.0)
        roc_data[cls] = {
            "fpr": [round(float(v), 5) for v in fpr_s],
            "tpr": [round(float(v), 5) for v in tpr_s],
            "auc": round(cls_auc, 5),
        }

    macro_p, macro_r, macro_f1, _ = precision_recall_fscore_support(
        y_true, y_pred, average="macro", zero_division=0
    )
    _, _, weighted_f1, _ = precision_recall_fscore_support(
        y_true, y_pred, average="weighted", zero_division=0
    )

    per_class = {}
    for cls in CLASSES:
        per_class[cls] = {
            "precision": round(float(report[cls]["precision"]), 4),
            "recall": round(float(report[cls]["recall"]), 4),
            "f1": round(float(report[cls]["f1-score"]), 4),
            "support": int(report[cls]["support"]),
            "roc_auc": round(roc_data[cls]["auc"], 4),
        }

    total_params = sum(p.numel() for p in model.parameters())
    trainable_params = sum(p.numel() for p in model.parameters() if p.requires_grad)
    size_mb = round(ckpt_path.stat().st_size / (1024 * 1024), 3)
    latency = benchmark_latency(model, device)

    return {
        "model_id": model_id,
        "display_name": display_name,
        "architecture_summary": architecture_summary,
        "epochs_trained": len(history),
        "best_epoch": best_epoch,
        "training_seconds": round(train_seconds, 2),
        "total_params": int(total_params),
        "trainable_params": int(trainable_params),
        "weights_size_mb": size_mb,
        "best_val_accuracy": round(float(best_val_acc), 4),
        "test_accuracy": round(test_acc, 4),
        "macro_precision": round(float(macro_p), 4),
        "macro_recall": round(float(macro_r), 4),
        "macro_f1": round(float(macro_f1), 4),
        "weighted_f1": round(float(weighted_f1), 4),
        "macro_roc_auc": round(float(np.mean(aucs)), 4),
        "per_class": per_class,
        "confusion_matrix": cm.tolist(),
        "roc_curves": roc_data,
        "inference_latency_ms": latency,
        "history": history,
    }


def train_torch_model(
    model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    device: torch.device,
    optimizer: torch.optim.Optimizer,
    scheduler: torch.optim.lr_scheduler.LRScheduler | None,
    criterion: nn.Module,
    epochs: int,
    ckpt_path: Path,
    tag: str,
) -> tuple[list[dict[str, Any]], int, float, float]:
    """Generic MPS training loop saving best validation checkpoint."""
    model.to(device)
    history: list[dict[str, Any]] = []
    best_val_acc = -1.0
    best_val_loss = 1e9
    best_epoch = 1
    t0 = time.perf_counter()

    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        correct = 0
        total = 0
        for xb, yb in train_loader:
            xb, yb = xb.to(device), yb.to(device)
            optimizer.zero_grad()
            logits = model(xb)
            loss = criterion(logits, yb)
            loss.backward()
            optimizer.step()
            running_loss += float(loss.item()) * yb.size(0)
            correct += int((logits.argmax(dim=1) == yb).sum().item())
            total += int(yb.size(0))

        if scheduler is not None:
            scheduler.step()

        train_loss = running_loss / max(1, total)
        train_acc = correct / max(1, total)

        model.eval()
        val_loss_sum = 0.0
        val_correct = 0
        val_total = 0
        with torch.inference_mode():
            for xb, yb in val_loader:
                xb, yb = xb.to(device), yb.to(device)
                logits = model(xb)
                vloss = nn.functional.cross_entropy(logits, yb)
                val_loss_sum += float(vloss.item()) * yb.size(0)
                val_correct += int((logits.argmax(dim=1) == yb).sum().item())
                val_total += int(yb.size(0))

        val_loss = val_loss_sum / max(1, val_total)
        val_acc = val_correct / max(1, val_total)
        lr_now = float(optimizer.param_groups[-1]["lr"])

        history.append(
            {
                "epoch": epoch,
                "train_loss": round(train_loss, 5),
                "train_acc": round(train_acc, 4),
                "val_loss": round(val_loss, 5),
                "val_acc": round(val_acc, 4),
                "lr": round(lr_now, 7),
            }
        )

        # Save best checkpoint prioritizing val_acc, breaking ties by lower val_loss
        if val_acc > best_val_acc or (abs(val_acc - best_val_acc) < 1e-6 and val_loss < best_val_loss):
            best_val_acc = val_acc
            best_val_loss = val_loss
            best_epoch = epoch
            torch.save(model.state_dict(), ckpt_path)

        if epoch == 1 or epoch % 5 == 0 or epoch == epochs:
            print(
                f"[{tag}] Epoch {epoch:02d}/{epochs} | "
                f"train_loss={train_loss:.4f} train_acc={train_acc:.4f} | "
                f"val_loss={val_loss:.4f} val_acc={val_acc:.4f}",
                flush=True,
            )

    elapsed = time.perf_counter() - t0
    model.load_state_dict(torch.load(ckpt_path, map_location=device, weights_only=True))
    return history, best_epoch, best_val_acc, elapsed


def generate_figures(all_results: dict[str, Any], split_meta: dict[str, Any]) -> None:
    """Generate 5 crisp 300 DPI publication charts under ml/figures/."""
    sns.set_theme(style="whitegrid", context="paper", font_scale=1.15)
    models_list = all_results["models"]
    palette = ["#475569", "#0284c7", "#059669"]

    # 1. Dataset Distribution
    fig, ax = plt.subplots(figsize=(9.5, 5.2), dpi=300)
    x = np.arange(len(CLASSES))
    w = 0.25
    tr = [split_meta["split_per_class"]["train"][c] for c in CLASSES]
    va = [split_meta["split_per_class"]["val"][c] for c in CLASSES]
    te = [split_meta["split_per_class"]["test"][c] for c in CLASSES]
    b1 = ax.bar(x - w, tr, width=w, label=f"Train (70%, n={split_meta['split_counts']['train']})", color="#0f766e")
    b2 = ax.bar(x, va, width=w, label=f"Validation (15%, n={split_meta['split_counts']['val']})", color="#0284c7")
    b3 = ax.bar(x + w, te, width=w, label=f"Test (15%, n={split_meta['split_counts']['test']})", color="#f59e0b")
    for bars in (b1, b2, b3):
        for bar in bars:
            h = bar.get_height()
            ax.text(bar.get_x() + bar.get_width() / 2, h + 4, f"{int(h)}", ha="center", va="bottom", fontsize=8)
    ax.set_xticks(x)
    ax.set_xticklabels([c.capitalize() for c in CLASSES], fontweight="bold")
    ax.set_ylabel("Image Count (Unique Samples)")
    ax.set_title(
        f"TrashNet Stratified Split After SHA-256 Deduplication\n"
        f"(Raw: {split_meta['raw_total']} → Removed {split_meta['duplicates_removed']} Exact Duplicates → Unique: {split_meta['unique_total']}, Seed={SEED})",
        fontweight="bold",
        pad=12,
    )
    ax.legend(frameon=True, loc="upper right")
    ax.set_ylim(0, max(tr) * 1.18)
    plt.tight_layout()
    fig.savefig(FIGURES_DIR / "dataset_distribution.png", dpi=300)
    plt.close(fig)

    # 2. Training Curves (2 panels: Val Loss & Val Accuracy)
    fig, axes = plt.subplots(1, 2, figsize=(12, 4.8), dpi=300)
    for idx_m, m in enumerate(models_list):
        epochs = [h["epoch"] for h in m["history"]]
        axes[0].plot(epochs, [h["val_loss"] for h in m["history"]], label=m["display_name"], color=palette[idx_m], linewidth=2.2)
        axes[1].plot(epochs, [h["val_acc"] * 100 for h in m["history"]], label=m["display_name"], color=palette[idx_m], linewidth=2.2)
    axes[0].set_title("Validation Cross-Entropy Loss", fontweight="bold")
    axes[0].set_xlabel("Epoch")
    axes[0].set_ylabel("Loss")
    axes[0].legend(frameon=True)
    axes[1].set_title("Validation Accuracy (%)", fontweight="bold")
    axes[1].set_xlabel("Epoch")
    axes[1].set_ylabel("Accuracy (%)")
    axes[1].set_ylim(25, 100)
    axes[1].legend(frameon=True, loc="lower right")
    fig.suptitle("SortLoop v2.0 — Apple Silicon MPS Training Dynamics", fontweight="bold", y=1.02)
    plt.tight_layout()
    fig.savefig(FIGURES_DIR / "training_curves.png", dpi=300, bbox_inches="tight")
    plt.close(fig)

    # 3. Model Comparison Bar Chart
    fig, ax = plt.subplots(figsize=(10, 5.4), dpi=300)
    names = [m["display_name"] for m in models_list]
    metrics_keys = [
        ("test_accuracy", "Test Accuracy", "#0f766e"),
        ("macro_f1", "Macro F1-Score", "#0284c7"),
        ("macro_roc_auc", "Macro ROC-AUC", "#7c3aed"),
    ]
    x = np.arange(len(names))
    w = 0.24
    for j, (key, label, col) in enumerate(metrics_keys):
        vals = [m[key] * 100 for m in models_list]
        bars = ax.bar(x + (j - 1) * w, vals, width=w, label=label, color=col)
        for bar, v in zip(bars, vals):
            ax.text(bar.get_x() + bar.get_width() / 2, v + 0.9, f"{v:.1f}%", ha="center", va="bottom", fontsize=8.5, fontweight="bold")
    ax.set_xticks(x)
    ax.set_xticklabels(names, fontweight="bold")
    ax.set_ylabel("Score (%)")
    ax.set_ylim(0, 112)
    ax.set_title(
        f"3-Model Benchmark on Identical Stratified TrashNet Test Set (n={all_results['dataset']['split_counts']['test']})",
        fontweight="bold",
        pad=12,
    )
    ax.legend(frameon=True, loc="upper left", ncol=3)
    plt.tight_layout()
    fig.savefig(FIGURES_DIR / "model_comparison_bar.png", dpi=300)
    plt.close(fig)

    # 4. Confusion Matrix of Best Model
    best_model = max(models_list, key=lambda m: m["test_accuracy"])
    cm = np.array(best_model["confusion_matrix"])
    cm_norm = cm.astype(float) / np.maximum(cm.sum(axis=1, keepdims=True), 1)
    annot = np.empty_like(cm, dtype=object)
    for r in range(cm.shape[0]):
        for c in range(cm.shape[1]):
            annot[r, c] = f"{cm[r, c]}\n({cm_norm[r, c]*100:.1f}%)"

    fig, ax = plt.subplots(figsize=(8.2, 6.8), dpi=300)
    sns.heatmap(
        cm_norm * 100,
        annot=annot,
        fmt="",
        cmap="YlGnBu",
        xticklabels=[c.capitalize() for c in CLASSES],
        yticklabels=[c.capitalize() for c in CLASSES],
        cbar_kws={"label": "Row Recall (%)"},
        ax=ax,
        linewidths=0.5,
        linecolor="#e2e8f0",
    )
    ax.set_xlabel("Predicted Class", fontweight="bold")
    ax.set_ylabel("True Class", fontweight="bold")
    ax.set_title(
        f"Confusion Matrix — {best_model['display_name']}\n"
        f"(Test Accuracy: {best_model['test_accuracy']*100:.2f}%, Macro-F1: {best_model['macro_f1']*100:.2f}%)",
        fontweight="bold",
        pad=12,
    )
    plt.tight_layout()
    fig.savefig(FIGURES_DIR / "confusion_matrix_best.png", dpi=300)
    plt.close(fig)

    # 5. Multi-Class ROC Curves for Best Model
    fig, ax = plt.subplots(figsize=(8.2, 6.5), dpi=300)
    roc_colors = ["#d97706", "#0284c7", "#475569", "#16a34a", "#dc2626", "#7c3aed"]
    for i, cls in enumerate(CLASSES):
        curve = best_model["roc_curves"][cls]
        ax.plot(
            curve["fpr"],
            curve["tpr"],
            color=roc_colors[i],
            linewidth=2.0,
            label=f"{cls.capitalize()} (AUC = {curve['auc']:.4f})",
        )
    ax.plot([0, 1], [0, 1], "k--", linewidth=1.2, alpha=0.6, label="Random Chance (AUC = 0.5000)")
    ax.set_xlabel("False Positive Rate (1 - Specificity)", fontweight="bold")
    ax.set_ylabel("True Positive Rate (Sensitivity)", fontweight="bold")
    ax.set_title(
        f"One-vs-Rest Multi-Class ROC Curves — {best_model['display_name']}\n"
        f"(Macro-Average AUC = {best_model['macro_roc_auc']:.4f})",
        fontweight="bold",
        pad=12,
    )
    ax.legend(loc="lower right", frameon=True)
    ax.set_xlim(-0.01, 1.01)
    ax.set_ylim(-0.01, 1.02)
    plt.tight_layout()
    fig.savefig(FIGURES_DIR / "roc_curves.png", dpi=300)
    plt.close(fig)


def export_onnx_and_verify(
    best_torch_model: nn.Module,
    best_model_meta: dict[str, Any],
    files: list[Path],
    labels: list[int],
    test_idx: np.ndarray,
    eval_tf: transforms.Compose,
) -> None:
    """Export best model to single-file ONNX and verify PyTorch vs ONNX Runtime parity."""
    best_cpu = best_torch_model.to("cpu").eval()
    onnx_path = EXPORT_DIR / "sortloop.onnx"
    dummy = torch.zeros(1, 3, IMAGE_SIZE, IMAGE_SIZE, dtype=torch.float32)

    torch.onnx.export(
        best_cpu,
        dummy,
        str(onnx_path),
        export_params=True,
        opset_version=17,
        do_constant_folding=True,
        input_names=["image"],
        output_names=["logits"],
        dynamic_axes={"image": {0: "batch_size"}, "logits": {0: "batch_size"}},
        dynamo=False,
    )
    # Ensure fully self-contained single-file ONNX (no .data sidecar)
    loaded = onnx.load(str(onnx_path))
    onnx.checker.check_model(loaded)
    onnx.save_model(loaded, str(onnx_path), save_as_external_data=False)
    onnx_size_mb = round(onnx_path.stat().st_size / (1024 * 1024), 3)

    # Export 6 real test-set sample images (1 per class)
    samples_index = []
    sample_indices: list[int] = []
    for c_idx, cls_name in enumerate(CLASSES):
        i = next(idx_val for idx_val in test_idx if labels[idx_val] == c_idx)
        sample_indices.append(int(i))
        dest = EXPORT_DIR / "samples" / f"{cls_name}.jpg"
        shutil.copy2(files[i], dest)
        samples_index.append(
            {
                "class": cls_name,
                "class_index": c_idx,
                "file": f"samples/{cls_name}.jpg",
                "source_dataset_path": str(files[i].relative_to(DATA_DIR)),
            }
        )
    (EXPORT_DIR / "samples" / "index.json").write_text(json.dumps(samples_index, indent=2) + "\n")

    # Save model_config.json for Web & Mobile clients
    model_config = {
        "model_id": best_model_meta["model_id"],
        "display_name": best_model_meta["display_name"],
        "onnx_file": "sortloop.onnx",
        "onnx_size_mb": onnx_size_mb,
        "opset_version": 17,
        "input_name": "image",
        "output_name": "logits",
        "input_shape": [1, 3, IMAGE_SIZE, IMAGE_SIZE],
        "image_size": IMAGE_SIZE,
        "color_space": "RGB",
        "channel_order": "NCHW",
        "mean": IMAGENET_MEAN,
        "std": IMAGENET_STD,
        "classes": CLASSES,
    }
    (EXPORT_DIR / "model_config.json").write_text(json.dumps(model_config, indent=2) + "\n")

    # Verify numerical parity on 24 test-set images (including the 6 class samples)
    check_indices = sample_indices + [int(i) for i in test_idx[:18] if int(i) not in sample_indices]
    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])

    max_abs_diff = 0.0
    mean_abs_diffs: list[float] = []
    top1_matches = 0
    per_sample_checks = []

    for idx_val in check_indices:
        with Image.open(files[idx_val]) as img:
            tensor = eval_tf(img.convert("RGB")).unsqueeze(0)
        with torch.inference_mode():
            pt_logits = best_cpu(tensor).numpy()
        ort_logits = session.run(["logits"], {"image": tensor.numpy()})[0]
        diff = float(np.max(np.abs(pt_logits - ort_logits)))
        mean_diff = float(np.mean(np.abs(pt_logits - ort_logits)))
        pt_top = int(np.argmax(pt_logits, axis=1)[0])
        ort_top = int(np.argmax(ort_logits, axis=1)[0])
        max_abs_diff = max(max_abs_diff, diff)
        mean_abs_diffs.append(mean_diff)
        if pt_top == ort_top:
            top1_matches += 1
        if len(per_sample_checks) < 6:
            per_sample_checks.append(
                {
                    "sample": str(files[idx_val].relative_to(DATA_DIR)),
                    "true_class": CLASSES[labels[idx_val]],
                    "pytorch_pred": CLASSES[pt_top],
                    "onnx_pred": CLASSES[ort_top],
                    "max_abs_diff": diff,
                }
            )

    passed = max_abs_diff < 1e-4 and top1_matches == len(check_indices)
    parity = {
        "onnx_path": "ml/export/sortloop.onnx",
        "onnx_size_mb": onnx_size_mb,
        "opset_version": 17,
        "samples_checked": len(check_indices),
        "max_abs_diff": max_abs_diff,
        "mean_abs_diff": float(np.mean(mean_abs_diffs)),
        "top1_agreement_count": top1_matches,
        "top1_agreement_pct": round((top1_matches / len(check_indices)) * 100.0, 2),
        "threshold": 1e-4,
        "passed": passed,
        "sample_checks": per_sample_checks,
    }
    (RESULTS_DIR / "onnx_parity.json").write_text(json.dumps(parity, indent=2) + "\n")
    best_model_meta["onnx_size_mb"] = onnx_size_mb
    print(f"[ONNX] Exported {onnx_path} ({onnx_size_mb} MB) | max_abs_diff={max_abs_diff:.3e} | passed={passed}", flush=True)
    assert passed, f"ONNX parity check failed: max_abs_diff={max_abs_diff}"


def main() -> None:
    set_seed(SEED)
    assert torch.backends.mps.is_available(), "Apple Silicon MPS is required but unavailable!"
    device = torch.device("mps")
    print(f"Using Apple Silicon device: {device} | torch={torch.__version__}", flush=True)

    files, labels, splits, split_meta = deduplicate_and_split()
    print(
        f"Dataset deduplicated: raw={split_meta['raw_total']}, removed={split_meta['duplicates_removed']}, "
        f"unique={split_meta['unique_total']} -> train={len(splits['train'])}, val={len(splits['val'])}, test={len(splits['test'])}",
        flush=True,
    )

    norm = transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD)
    eval_tf = transforms.Compose([transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)), transforms.ToTensor(), norm])
    aug_tf = transforms.Compose(
        [
            transforms.RandomResizedCrop(IMAGE_SIZE, scale=(0.72, 1.0), ratio=(0.85, 1.15)),
            transforms.RandomHorizontalFlip(p=0.5),
            transforms.RandomVerticalFlip(p=0.15),
            transforms.RandomRotation(15),
            transforms.ColorJitter(brightness=0.20, contrast=0.20, saturation=0.15, hue=0.03),
            transforms.ToTensor(),
            norm,
        ]
    )

    train_paths = [files[i] for i in splits["train"]]
    train_labels = [labels[i] for i in splits["train"]]
    val_paths = [files[i] for i in splits["val"]]
    val_labels = [labels[i] for i in splits["val"]]
    test_paths = [files[i] for i in splits["test"]]
    test_labels = [labels[i] for i in splits["test"]]

    train_loader_aug = DataLoader(ImagePathDataset(train_paths, train_labels, aug_tf), batch_size=32, shuffle=True, num_workers=0)
    train_loader_plain = DataLoader(ImagePathDataset(train_paths, train_labels, eval_tf), batch_size=32, shuffle=True, num_workers=0)
    val_loader = DataLoader(ImagePathDataset(val_paths, val_labels, eval_tf), batch_size=32, shuffle=False, num_workers=0)
    test_loader = DataLoader(ImagePathDataset(test_paths, test_labels, eval_tf), batch_size=32, shuffle=False, num_workers=0)

    class_counts = np.bincount(np.array(train_labels), minlength=len(CLASSES))
    class_weights = torch.tensor(len(train_labels) / (len(CLASSES) * class_counts), dtype=torch.float32, device=device)

    models_results: list[dict[str, Any]] = []

    # 1. Baseline Custom CNN (4-block Conv+BN+ReLU+MaxPool from scratch)
    set_seed(SEED)
    cnn = BaselineCustomCNN(num_classes=len(CLASSES))
    cnn_ckpt = WEIGHTS_DIR / "baseline_custom_cnn.pt"
    cnn_opt = torch.optim.AdamW(cnn.parameters(), lr=1e-3, weight_decay=1e-4)
    cnn_sched = torch.optim.lr_scheduler.CosineAnnealingLR(cnn_opt, T_max=20)
    cnn_crit = nn.CrossEntropyLoss(weight=class_weights)
    hist1, be1, bva1, sec1 = train_torch_model(
        cnn, train_loader_plain, val_loader, device, cnn_opt, cnn_sched, cnn_crit, epochs=20, ckpt_path=cnn_ckpt, tag="Baseline-CNN"
    )
    m1 = compute_metrics_bundle(
        "baseline_custom_cnn",
        "Baseline Custom CNN",
        "4-block Conv2d+BatchNorm+ReLU+MaxPool (32-64-128-256) trained from scratch",
        cnn,
        cnn_ckpt,
        test_loader,
        device,
        hist1,
        be1,
        bva1,
        sec1,
    )
    models_results.append(m1)

    # 2. MobileNetV3-Small (frozen ImageNet backbone + linear head)
    set_seed(SEED)
    mnv3_small = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.IMAGENET1K_V1)
    for p in mnv3_small.features.parameters():
        p.requires_grad = False
    # Replace classifier with single linear layer matching frozen feature extraction
    mnv3_small.classifier = nn.Linear(576, len(CLASSES))
    small_ckpt = WEIGHTS_DIR / "mobilenet_v3_small_frozen.pt"
    small_opt = torch.optim.AdamW(mnv3_small.classifier.parameters(), lr=3e-3, weight_decay=2e-2)
    small_sched = torch.optim.lr_scheduler.CosineAnnealingLR(small_opt, T_max=20)
    small_crit = nn.CrossEntropyLoss(weight=class_weights)
    hist2, be2, bva2, sec2 = train_torch_model(
        mnv3_small, train_loader_aug, val_loader, device, small_opt, small_sched, small_crit, epochs=20, ckpt_path=small_ckpt, tag="MobileNetV3-Small"
    )
    m2 = compute_metrics_bundle(
        "mobilenet_v3_small_frozen",
        "MobileNetV3-Small (Frozen)",
        "Frozen ImageNet MobileNetV3-Small backbone + trained Linear(576, 6) classification head",
        mnv3_small,
        small_ckpt,
        test_loader,
        device,
        hist2,
        be2,
        bva2,
        sec2,
    )
    models_results.append(m2)

    # 3. MobileNetV3-Large (fine-tuned with augmentation, cosine annealing LR, label smoothing)
    set_seed(SEED)
    mnv3_large = models.mobilenet_v3_large(weights=models.MobileNet_V3_Large_Weights.IMAGENET1K_V2)
    in_feats = mnv3_large.classifier[3].in_features
    mnv3_large.classifier[3] = nn.Linear(in_feats, len(CLASSES))
    large_ckpt = WEIGHTS_DIR / "mobilenet_v3_large_finetuned.pt"
    large_opt = torch.optim.AdamW(
        [
            {"params": mnv3_large.features.parameters(), "lr": 1.5e-4, "weight_decay": 1e-4},
            {"params": mnv3_large.classifier.parameters(), "lr": 8e-4, "weight_decay": 1e-3},
        ]
    )
    large_sched = torch.optim.lr_scheduler.CosineAnnealingLR(large_opt, T_max=20, eta_min=1e-6)
    large_crit = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=0.05)
    hist3, be3, bva3, sec3 = train_torch_model(
        mnv3_large, train_loader_aug, val_loader, device, large_opt, large_sched, large_crit, epochs=20, ckpt_path=large_ckpt, tag="MobileNetV3-Large"
    )
    m3 = compute_metrics_bundle(
        "mobilenet_v3_large_finetuned",
        "MobileNetV3-Large (Fine-Tuned)",
        "End-to-end fine-tuned MobileNetV3-Large (IMAGENET1K_V2) with augmentation, CosineAnnealingLR & label smoothing=0.05",
        mnv3_large,
        large_ckpt,
        test_loader,
        device,
        hist3,
        be3,
        bva3,
        sec3,
    )
    models_results.append(m3)

    # Identify best model and export ONNX
    torch_models = {
        "baseline_custom_cnn": cnn,
        "mobilenet_v3_small_frozen": mnv3_small,
        "mobilenet_v3_large_finetuned": mnv3_large,
    }
    best_meta = max(models_results, key=lambda m: m["test_accuracy"])
    export_onnx_and_verify(
        torch_models[best_meta["model_id"]],
        best_meta,
        files,
        labels,
        splits["test"],
        eval_tf,
    )

    comparison = {
        "project": "SortLoop Ecosystem v2.0",
        "dataset": {
            "name": "TrashNet (dataset-resized)",
            "classes": CLASSES,
            "raw_total": split_meta["raw_total"],
            "duplicates_removed": split_meta["duplicates_removed"],
            "unique_total": split_meta["unique_total"],
            "split_seed": SEED,
            "split_counts": split_meta["split_counts"],
            "split_per_class": split_meta["split_per_class"],
        },
        "preprocessing": {
            "input_shape": [1, 3, IMAGE_SIZE, IMAGE_SIZE],
            "image_size": IMAGE_SIZE,
            "color_space": "RGB",
            "channel_order": "NCHW",
            "mean": IMAGENET_MEAN,
            "std": IMAGENET_STD,
        },
        "environment": {
            "device": "mps",
            "torch_version": torch.__version__,
            "onnx_version": onnx.__version__,
            "onnxruntime_version": ort.__version__,
        },
        "best_model_id": best_meta["model_id"],
        "models": models_results,
    }
    (RESULTS_DIR / "model_comparison.json").write_text(json.dumps(comparison, indent=2) + "\n")
    generate_figures(comparison, split_meta)

    print("\n=== SUMMARY ===")
    for m in models_results:
        print(
            f"{m['display_name']}: test_acc={m['test_accuracy']*100:.2f}%, "
            f"macro_f1={m['macro_f1']*100:.2f}%, macro_auc={m['macro_roc_auc']:.4f}, "
            f"params={m['total_params']:,}, mps_ms={m['inference_latency_ms']['mps_mean_ms']}"
        )


if __name__ == "__main__":
    main()
