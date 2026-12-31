const notice = {
  "intro": "请在报名之前阅读以下须知，确认能按赛程参赛后再报名。",
  "sections": [
    {"title": "正式报名与候补", "paragraphs": ["提交后请核对「已报名」或「候补中」。定时赛截止时未满员，主办方可延长报名或确认按每桌 8 人分组。确认缩桌时按报名顺序保留席位，自由组队按满队顺序保留完整战队，其余选手转为候补。","正式报名截止后至开赛前仍可报名替补。请留意赛事页和群内通知，确认补位后再入桌。"]},
    {"title": "赛程与分桌", "paragraphs": ["报名截止时间、开赛时间和赛制以赛事详情页为准。分桌公布后，请查看自己的轮次和桌号，提前上线联系同桌。对局局数、积分、晋级人数及同分判定按本场赛制执行。"]},
    {"title": "弃权与比赛纪律", "paragraphs": [
      "<strong>如临时无法参赛，请尽早在赛事页提交弃权，或联系主办方。已分桌后需要换人，由主办方安排补位，请勿私下换人。</strong>",
      "<strong>任一轮比赛进行期间，严禁无故中途退赛。</strong> 如遇断线、身体不适或其他突发情况，请尽快联系本桌队长或主办方说明。<strong>经主办方核实为无故中途退赛的，将封禁其平台账号，并移出赛事群聊。</strong>"
    ]},
    {"title": "成绩登记与确认", "paragraphs": ["每局结束后，请在赛事页登记实际名次。选手可填写自己的名次，本桌队长可协助本桌选手填写、更正或取消名次。全桌名次填齐后，由队长或赛事管理人员确认。如有争议，请在确认前提出。"]},
    {"title": "奖金与奖品", "paragraphs": ["如赛事设有奖金或奖品，以赛事页公示的奖励方案为准。主办方按公示方案线下发放，平台登记奖励分配和发放状态。"]}
  ]
};

export function confirmEventRegistration(reserve=false) {
  const dialog = document.createElement("dialog");
  const focused = document.activeElement;
  dialog.className = "event-registration-notice";
  dialog.setAttribute("aria-labelledby", "event-registration-notice-title");
  dialog.innerHTML = `
    <h2 id="event-registration-notice-title" tabindex="-1">${reserve?"替补报名须知":"报名须知"}</h2>
    <div class="event-registration-notice-body" tabindex="0" role="region" aria-label="报名须知正文">
      <p>${reserve?"正式报名已截止。本次仅加入候补名单，有空位时按顺序补位，确认入座后再参赛。":notice.intro}</p>
      <ol>${notice.sections.map(section => `
        <li><h3>${section.title}</h3>${section.paragraphs.map(paragraph => `<p>${paragraph}</p>`).join("")}</li>
      `).join("")}</ol>
    </div>
    <form method="dialog" class="event-registration-notice-actions">
      <button type="submit" value="cancel">取消</button>
      <button type="submit" value="agree" class="primary">${reserve?"同意并报名替补":"同意并报名"}</button>
    </form>`;
  document.body.append(dialog);
  return new Promise((resolve, reject) => {
    dialog.addEventListener("close", () => {
      const agreed = dialog.returnValue === "agree";
      dialog.remove();
      if (focused?.isConnected) focused.focus({preventScroll:true});
      resolve(agreed);
    }, {once:true});
    try {
      dialog.showModal();
      dialog.querySelector("h2").focus({preventScroll:true});
    } catch (error) {
      dialog.remove();
      reject(error);
    }
  });
}
