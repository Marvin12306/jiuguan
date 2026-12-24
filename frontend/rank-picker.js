import { escape } from "./player-ui.js";

export function renderRankPicker({key, group, displayName, rank: selectedRank, occupied, players = [], version, open = false}) {
  const available = 8 - new Set(occupied.filter(rank => rank !== selectedRank)).size;
  return `<details class="rank-picker" data-player-name="${escape(displayName)}" data-current-rank="${selectedRank || ""}" data-registered="${Boolean(selectedRank)}" name="${escape(group)}" data-rank-key="${escape(key)}"${version == null?"":` data-score-version="${escape(String(version))}"`}${open?" open":""}>
    <summary aria-label="${escape(displayName)}的名次，${selectedRank?`当前第 ${selectedRank} 名`:"待登记"}">
      <span>${selectedRank?`第 ${selectedRank} 名`:"选名次"}</span><span class="rank-chevron" aria-hidden="true"></span>
    </summary>
    <div class="rank-picker-panel">
    <div class="rank-sheet-head"><strong>${escape(displayName)}</strong><button type="button" class="quiet" data-close-picker>关闭</button></div>
    <div class="rank-picker-caption"><strong>${selectedRank?`当前第 ${selectedRank} 名`:"选择名次"}</strong><small role="status" data-rank-feedback>${selectedRank?(available===1?"已填满，点当前名次取消":"点其他名次更改，点当前名次取消"):`还剩 ${available} 个可选，点击即保存`}</small></div>
    <div class="rank-choices" role="group" aria-label="${escape(displayName)}的可选名次">
      ${Array.from({length:8},(_,index)=>{
        const rank=index+1;
        const taken=occupied.includes(rank)&&selectedRank!==rank;
        const selected=selectedRank===rank;
        const owner=taken && players.find(player=>player.rank===rank);
        const label=escape(owner?.name || owner?.displayName || "已占用");
        return `<button type="button" class="rank-choice" data-pick-rank="${rank}" aria-label="第 ${rank} 名${taken?"，已占用 "+label:selected?"，再次点击取消":""}" aria-pressed="${selected}" ${taken?"disabled":""}>
          <span class="rank-choice-value">${rank}</span><span class="rank-choice-state" aria-hidden="true"${taken?` title="${label}"`:""}>${taken?label:selected?"点此取消":"可选"}</span>
        </button>`;
      }).join("")}
    </div>
    <p class="rank-picker-error" data-rank-error role="alert" hidden></p>
    </div>
  </details>`;
}

export function bindRankPicker(root, { canPick, onPick }) {
  const compact = matchMedia("(max-width: 680px)");
  function present(picker) {
    const sheet=picker.querySelector("dialog.rank-sheet");
    const focused=document.activeElement;
    const keepFocus=focused?.matches(".rank-choice") && picker.contains(focused);
    if (!picker.open || !compact.matches || typeof HTMLDialogElement==="undefined") {
      if (sheet) {
        sheet.close();
        sheet.replaceWith(sheet.firstElementChild);
        if (picker.open) (keepFocus ? focused : picker.querySelector("summary")).focus({preventScroll:true});
      }
      return;
    }
    if (sheet || !picker.isConnected) return;
    const dialog=document.createElement("dialog");
    dialog.className="rank-sheet";
    dialog.setAttribute("aria-label",picker.querySelector("summary").getAttribute("aria-label"));
    dialog.append(picker.querySelector(".rank-picker-panel"));
    picker.append(dialog);
    dialog.addEventListener("cancel",e=>{e.preventDefault();closePicker(picker,true);});
    dialog.showModal();
    if (keepFocus) focused.focus({preventScroll:true});
  }
  compact.addEventListener("change",()=>root.querySelectorAll(".rank-picker[open]").forEach(present));
  root.addEventListener("toggle", event => {
    if (event.target.matches(".rank-picker")) present(event.target);
  },true);
  root.addEventListener("click", event => {
    if (event.target.closest("[data-close-picker]") || event.target.matches("dialog.rank-sheet")) {
      closePicker(event.target.closest(".rank-picker"),true);
      return;
    }
    const trigger = event.target.closest(".rank-picker > summary");
    if (trigger) {
      const picker = trigger.parentElement;
      requestAnimationFrame(() => {
        if (!picker.isConnected || !picker.open || picker.querySelector("dialog")) return;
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
        picker.setAttribute("aria-busy","true");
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
          picker.removeAttribute("aria-busy");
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
  picker.querySelector("dialog")?.close();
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

// Leave the open picker and each of its ancestors connected. Moving a native
// modal even briefly removes it from the top layer and resets keyboard focus.
function patchAroundPicker(current, replacement, picker, next) {
  if (current === picker) {
    for (const choice of picker.querySelectorAll("[data-pick-rank]")) {
      const fresh=next.querySelector(`[data-pick-rank="${choice.dataset.pickRank}"]`);
      if (choice.isEqualNode(fresh)) continue;
      const focused=document.activeElement===choice;
      choice.replaceWith(fresh);
      if (focused) {
        const target=picker.querySelector(".rank-choice:enabled, .rank-choice[aria-pressed=true]") ||
          picker.querySelector("[data-close-picker]") || picker.querySelector("summary");
        target.focus({preventScroll:true});
      }
    }
    picker.querySelector("[data-rank-feedback]").textContent=next.querySelector("[data-rank-feedback]").textContent;
    return;
  }
  const branch=[...current.children].find(child=>child.contains(picker));
  const freshBranch=[...replacement.children].find(child=>child.contains(next));
  if (!branch || !freshBranch) throw new Error("报分区域结构已改变");
  // Only replace changed siblings, keeping the active row in place.
  const left=[], right=[];
  let after=false;
  for (const node of [...replacement.childNodes]) {
    if (node===freshBranch) { after=true; continue; }
    (after?right:left).push(node);
  }
  const children=[...current.childNodes];
  const index=children.indexOf(branch);
  function patchGroup(old, fresh, anchor) {
    old.forEach((node,i)=>{
      if (!fresh[i]) node.remove();
      else if (!node.isEqualNode(fresh[i])) node.replaceWith(fresh[i]);
    });
    for (const extra of fresh.slice(old.length)) current.insertBefore(extra,anchor);
  }
  patchGroup(children.slice(0,index),left,branch);
  patchGroup(children.slice(index+1),right,null);
  for (const name of branch.getAttributeNames()) if (!freshBranch.hasAttribute(name)) branch.removeAttribute(name);
  for (const attr of freshBranch.attributes) if(branch.getAttribute(attr.name)!==attr.value) branch.setAttribute(attr.name,attr.value);
  patchAroundPicker(branch,freshBranch,picker,next);
}

export function updateScoreContent(current,replacement,notify) {
  const picker=current.querySelector(".rank-picker[open]");
  const next=picker && findPicker(replacement,picker.dataset.rankKey);
  if (next && picker.dataset.scoreVersion===next.dataset.scoreVersion &&
      picker.dataset.currentRank===next.dataset.currentRank && picker.dataset.playerName===next.dataset.playerName) {
    next.open=true;
    patchAroundPicker(current,replacement,picker,next);
    return;
  }
  const restore=picker?.contains(document.activeElement);
  picker?.querySelector("dialog")?.close();
  current.replaceChildren(...replacement.childNodes);
  if (!picker) return;
  if (restore) next?.querySelector("summary").focus({preventScroll:true});
  const rank=next?.dataset.currentRank;
  notify(!next ? "当前局次或席位已变化，请核对最新成绩。" :
    `${next.dataset.playerName} 的名次已${rank ? "更新为第 "+rank+" 名" : "取消"}，请核对。`);
}
