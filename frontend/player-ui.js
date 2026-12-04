const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
const nav = (path, label, css = "") => `<a href="#${path}" class="btn ${css}">${label}</a>`;
const action = (name, label, css = "") => `<button type="button" data-action="${name}" class="${css}">${label}</button>`;
const copyGameIdButton = id => /^[^#\s]+#[0-9]+$/.test(id || "") ?
  `<button type="button" class="quiet copy-game-id" data-action="copy-game-id" data-game-id="${escape(id)}" aria-label="复制战网 ID ${escape(id)}"><span class="copy-id-icon" aria-hidden="true"></span><span>复制 ID</span></button>` : "";
const badge = (text, css = "") => `<span class="tag ${css}">${escape(text)}</span>`;
const pageHead = (title, text = "", controls = "") =>
  `<div class="page-head"><div><h1>${escape(title)}</h1>${text?`<p>${escape(text)}</p>`:""}</div>${controls?`<div class="actions">${controls}</div>`:""}</div>`;
const scoreProgress = (label, registered, total, accessibleLabel = label) =>
  `<div class="score-progress"><div class="car-capacity"><span>${escape(label)}</span><strong>${registered} / ${total}</strong></div><progress class="tavern-progress" value="${registered}" max="${total}" aria-label="${escape(accessibleLabel)}"></progress></div>`;

export { escape, nav, action, copyGameIdButton, badge, pageHead, scoreProgress };
