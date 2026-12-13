import { escape } from "./player-ui.js";

export function renderRankPicker({key, group, displayName, rank: selectedRank, occupied, version, open = false}) {
  const available = 8 - new Set(occupied.filter(rank => rank !== selectedRank)).size;
  return `<details class="rank-picker" data-registered="${Boolean(selectedRank)}" name="${escape(group)}" data-rank-key="${escape(key)}"${version == null?"":` data-score-version="${escape(String(version))}"`}${open?" open":""}>
    <summary aria-label="${escape(displayName)}的名次，${selectedRank?`当前第 ${selectedRank} 名`:"待登记"}">
      <span>${selectedRank?`第 ${selectedRank} 名`:"选名次"}</span><span class="rank-chevron" aria-hidden="true"></span>
    </summary>
    <div class="rank-picker-panel">
    <div class="rank-picker-caption"><strong>选择名次</strong><small role="status" data-rank-feedback>${selectedRank?"再次点击已选名次可取消":`剩余 ${available} 个名次 · 点击即保存`}</small></div>
    <div class="rank-choices" role="group" aria-label="${escape(displayName)}的可选名次">
      ${Array.from({length:8},(_,index)=>{
        const rank=index+1;
        const taken=occupied.includes(rank)&&selectedRank!==rank;
        const selected=selectedRank===rank;
        return `<button type="button" class="rank-choice" data-pick-rank="${rank}" aria-label="第 ${rank} 名${taken?"，已占用":selected?"，再次点击取消":""}" aria-pressed="${selected}" ${taken?"disabled":""}>
          <span class="rank-choice-value">${rank}</span><span class="rank-choice-state" aria-hidden="true">${taken?"已占用":selected?"已选":""}</span>
        </button>`;
      }).join("")}
    </div>
    <p class="rank-picker-error" data-rank-error role="alert" hidden></p>
    </div>
  </details>`;
}

export function bindRankPicker(root, { canPick, onPick }) {
  root.addEventListener("click", event => {
    const trigger = event.target.closest(".rank-picker > summary");
    if (trigger) {
      const picker = trigger.parentElement;
      requestAnimationFrame(() => {
        if (!picker.isConnected || !picker.open) return;
        const nav = document.querySelector(".mobile-nav")?.getBoundingClientRect();
        const boundary = nav?.height ? nav.top : window.innerHeight;
        const box = picker.getBoundingClientRect();
        if (box.bottom > boundary - 10 || box.top < 0) picker.scrollIntoView({block:"nearest"});
      });
      return;
    }
    const choice = event.target.closest(".rank-choice");
    const picker = choice?.closest(".rank-picker");
    if (!picker || choice.disabled || picker.dataset.saving || !canPick()) return;
    const rank = Number(choice.dataset.pickRank);
    const clear = choice.getAttribute("aria-pressed") === "true";
    onPick({
      picker, rank, clear,
      async save(write) {
        const feedback = picker.querySelector("[data-rank-feedback]");
        const idleFeedback = feedback.textContent;
        const errorMessage = picker.querySelector("[data-rank-error]");
        errorMessage.hidden = true;
        errorMessage.textContent = "";
        picker.dataset.saving = "true";
        feedback.textContent = clear ? "正在取消名次…" : `正在保存第 ${rank} 名…`;
        try {
          await write();
          closePicker(picker, picker.contains(document.activeElement));
        } catch (error) {
          errorMessage.hidden = false;
          errorMessage.textContent = error.message;
          throw error;
        } finally {
          delete picker.dataset.saving;
          feedback.textContent = idleFeedback;
        }
      }
    });
  });

  root.addEventListener("keydown", event => {
    const picker = event.target.closest(".rank-picker[open]");
    if (event.key !== "Escape" || !picker) return;
    event.preventDefault();
    closePicker(picker, true);
  });
}

function closePicker(picker, focus) {
  picker.open = false;
  if (focus) picker.querySelector("summary").focus({preventScroll:true});
}

function findPicker(container, key) {
  return container.querySelector(`.rank-picker[data-rank-key="${CSS.escape(key)}"]`);
}

export function focusRankPicker(container, key, rank) {
  const picker = findPicker(container, key);
  const choice = rank && picker?.open && picker.querySelector(`[data-pick-rank="${rank}"]:enabled`);
  (choice || picker?.querySelector("summary"))?.focus({preventScroll:true});
}

export function preserveRankPickerState(current, replacement) {
  for (const picker of current.querySelectorAll(".rank-picker[open]")) {
    const next = findPicker(replacement, picker.dataset.rankKey);
    if (!next) continue;
    next.open = true;
    const error = picker.querySelector("[data-rank-error]");
    if (!error.hidden) {
      const nextError = next.querySelector("[data-rank-error]");
      nextError.hidden = false;
      nextError.textContent = error.textContent;
    }
  }
  const focused = document.activeElement;
  const picker = focused?.closest(".rank-picker");
  if (!picker || !current.contains(picker)) return;
  return () => focusRankPicker(current, picker.dataset.rankKey, focused.dataset.pickRank);
}
