"""Графіки для README з docs/results/results.json (після node scripts/run-offline.js)."""
import json, os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, Patch

root = os.path.join(os.path.dirname(__file__), "..", "docs", "results")
D = json.load(open(os.path.join(root, "results.json")))
S, M = D["series"], D["meta"]
names = M["stations"]
t = [s["min"] / 60 for s in S]
C = ["#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00"]   # Okabe–Ito
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.alpha": 0.25})

def marks(ax, labels=True):
    for key, txt, col in [("drift", "дрейф інструмента", "#b45309"), ("slow", "Assembly ×2", "#7c3aed"), ("normal", "Assembly норма", "#7c3aed"), ("breakdown", "аварія Machining", "#b91c1c")]:
        x = M["marks"][key] / 60
        ax.axvline(x, color=col, ls="--", lw=1, alpha=0.8)
        if labels:
            ax.text(x + 0.03, ax.get_ylim()[1], txt, rotation=90, va="top", ha="left", fontsize=8, color=col)

# 1. OEE
fig, ax = plt.subplots(figsize=(11, 4.6))
ax.plot(t, [s["A"] * 100 for s in S], color=C[0], lw=1.1, label="Availability")
ax.plot(t, [s["P"] * 100 for s in S], color=C[2], lw=1.1, label="Performance")
ax.plot(t, [s["Q"] * 100 for s in S], color=C[3], lw=1.1, label="Quality (RTY)")
ax.plot(t, [s["oee"] * 100 for s in S], color="black", lw=2.2, label="OEE лінії")
ax.axhline(65, color="red", ls=":", lw=1); ax.text(0.02, 66, "ціль 65 %", color="red", fontsize=8)
ax.set_ylim(30, 105); ax.set_xlabel("година зміни"); ax.set_ylabel("%"); marks(ax)
for a in D["alerts"]:
    if a["type"] == "OEE" and a["severity"] == "WARN": ax.plot(a["min"] / 60, 33, "v", color="red")
ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.17), ncol=4, fontsize=8); ax.set_title("OEE лінії = Availability × Performance × Quality (ковзне вікно 60 хв)")
fig.tight_layout(); fig.savefig(os.path.join(root, "oee_timeline.png"), dpi=110); plt.close(fig)

# 2. Вузьке місце
fig, ax = plt.subplots(3, 1, figsize=(11, 8.2), sharex=True)
for i, nm in enumerate(names):
    ax[0].plot(t, [s["queue"][i] for s in S], color=C[i], lw=1.3, label=nm)
    ax[1].plot(t, [s["util"][i] * 100 for s in S], color=C[i], lw=1.3, label=nm)
ax[0].set_ylabel("черга перед станцією, шт"); ax[0].legend(ncol=5, fontsize=8, loc="lower center", bbox_to_anchor=(0.5, 1.0))
ax[1].set_ylabel("використання потужності, %")
bn = [s["bottleneck"] for s in S]
for k in range(len(t) - 1): ax[2].axvspan(t[k], t[k + 1], color=C[bn[k]], alpha=0.8, lw=0)
ax[2].set_yticks([]); ax[2].set_ylabel("вузьке місце"); ax[2].grid(False)
ax[2].legend(handles=[Patch(color=C[i], label=n) for i, n in enumerate(names)], ncol=5, fontsize=8, loc="upper center", bbox_to_anchor=(0.5, -0.35))
ax[2].set_xlabel("година зміни")
for a in ax[:2]: marks(a, labels=a is ax[0])
ax[0].set_title("Черги, використання потужності і виявлене обмеження", pad=34); fig.tight_layout(); fig.savefig(os.path.join(root, "bottleneck.png"), dpi=110); plt.close(fig)

# 3. SPC
fig, ax = plt.subplots(3, 1, figsize=(11, 8.6), sharex=True, gridspec_kw={"height_ratios": [2.2, 1.4, 1]})
cl, ucl, lcl = S[-1]["cl"], S[-1]["ucl"], S[-1]["lcl"]
sig = (ucl - cl) / 3
ax[0].plot(t, [s["value"] for s in S], ".", ms=3, color="#9aa5b1", label="окремі вимірювання")
ax[0].step(t, [s["xbar"] for s in S], where="post", color=C[0], lw=1.6, label="X̄ підгрупи (n=5)")
for y, ls, lab in [(cl, "-", "CL"), (ucl, "--", "UCL"), (lcl, "--", "LCL"), (cl + 2 * sig, ":", "2σ"), (cl - 2 * sig, ":", "−2σ"), (cl + sig, ":", "1σ"), (cl - sig, ":", "−1σ")]:
    ax[0].axhline(y, color="red" if "CL" in lab and lab != "CL" else "black", ls=ls, lw=0.8, alpha=0.7); ax[0].text(t[-1] + 0.03, y, lab, fontsize=7, va="center")
for a in D["alerts"]:
    if a["type"] == "SPC" and a["severity"] != "INFO": ax[0].axvline(a["min"] / 60, color="red", lw=1.2)
    if a["type"] == "MAINT": ax[0].axvline(a["min"] / 60, color="#16a34a", lw=1.2, ls="-.")
ax[0].set_ylabel("розмір, мм"); ax[0].legend(loc="upper left", fontsize=8)
ax[0].set_title("X̄–R карта Machining: червона лінія — SPC-сигнал, зелена — заміна інструмента")
ax[1].step(t, [s["range"] for s in S], where="post", color=C[2]); ax[1].axhline(S[-1]["rcl"], color="black", lw=0.8)
ax[1].axhline(S[-1]["rucl"], color="red", ls="--", lw=0.8); ax[1].set_ylabel("розмах R, мм")
ax[2].plot(t, [s["cpk"] if (s["cpk"] is not None and s["cpkN"] >= 10) else None for s in S], color=C[1]); ax[2].axhline(1.33, color="green", ls=":", lw=1); ax[2].axhline(1.0, color="red", ls=":", lw=1)
ax[2].set_ylabel("Cpk (≥10 підгруп)"); ax[2].set_xlabel("година зміни"); ax[2].set_ylim(0, 2)
for a in ax: marks(a, labels=False)
fig.tight_layout(); fig.savefig(os.path.join(root, "spc_xbar_r.png"), dpi=110); plt.close(fig)

# 4. Статуси станцій
cols = {"RUN": "#16a34a", "STARVED": "#cbd5e1", "BLOCKED": "#f59e0b", "DOWN": "#dc2626", "MAINT": "#2563eb"}
fig, ax = plt.subplots(figsize=(11, 3.2))
for i, nm in enumerate(names):
    for k in range(len(S) - 1): ax.barh(len(names) - 1 - i, t[k + 1] - t[k], left=t[k], color=cols[S[k]["status"][i]], lw=0, height=0.8)
ax.set_yticks(range(len(names))); ax.set_yticklabels(names[::-1]); ax.grid(False)
ax.legend(handles=[Patch(color=v, label=k) for k, v in cols.items()], ncol=5, fontsize=8, loc="upper center", bbox_to_anchor=(0.5, -0.22))
ax.set_xlabel("година зміни"); ax.set_title("Статус обладнання станцій (RUN / STARVED / BLOCKED / DOWN / MAINT)")
fig.tight_layout(); fig.savefig(os.path.join(root, "equipment_status.png"), dpi=110); plt.close(fig)

# 5. Брак
fig, ax = plt.subplots(figsize=(11, 3.4))
ax.plot(t, [s["defectRate"] * 100 for s in S], color=C[1], label="рівень браку (остання 100)")
ax.plot(t, [s["defectLimit"] * 100 for s in S], color="red", ls="--", label="верхня межа p-карти")
ax.set_ylabel("%"); ax.set_xlabel("година зміни"); ax.legend(fontsize=8); marks(ax, labels=False)
ax.set_title("Рівень браку і p-карта"); fig.tight_layout(); fig.savefig(os.path.join(root, "defect_rate.png"), dpi=110); plt.close(fig)

# 6. Модель лінії
fig, ax = plt.subplots(figsize=(11, 2.9)); ax.set_xlim(0, 11); ax.set_ylim(0, 3); ax.axis("off")
cyc = [1.0, 1.6, 1.3, 1.1, 0.8]; extra = ["брак 0.5 %", "калібр + SPC", "брак 1.5 %", "виявлення 95 %", ""]
for i, nm in enumerate(names):
    x = 0.3 + i * 2.15
    ax.add_patch(FancyBboxPatch((x, 1.0), 1.5, 1.2, boxstyle="round,pad=0.04", fc="#fff7ed" if i == 1 else "#eef6ff", ec="#D55E00" if i == 1 else "#0072B2", lw=2))
    ax.text(x + 0.75, 1.82, nm, ha="center", fontsize=10, weight="bold"); ax.text(x + 0.75, 1.45, f"цикл {cyc[i]} хв", ha="center", fontsize=8.5); ax.text(x + 0.75, 1.15, extra[i], ha="center", fontsize=7.5, color="#555")
    if i < 4:
        ax.annotate("", xy=(x + 2.1, 1.6), xytext=(x + 1.55, 1.6), arrowprops=dict(arrowstyle="->", lw=1.5))
        ax.text(x + 1.83, 1.85, "буфер\n≤10", ha="center", fontsize=7)
ax.text(0.3, 0.45, "Сировина → Cutting → [буфер] → Machining → [буфер] → Assembly → [буфер] → Inspection → [буфер] → Packaging → готова продукція", fontsize=8.5)
ax.text(0.3, 0.1, "Станції: відмови (MTBF/MTTR), втрати швидкості; браковані на Machining (калібр) і Inspection не йдуть далі", fontsize=8, color="#555")
fig.savefig(os.path.join(root, "line_model.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
print("ok")
