import { chooseDateTime } from "./dialog-ui.js";

export function dateTimeField(name, label, hint = "", required = false, value = "") {
  return `<fieldset class="event-time-picker" data-event-time="${name}">
    <legend>${label}</legend>
    <div class="event-time-controls">
      <input type="text" readonly data-pick-event-time name="${name}" value="${value}" placeholder="选择日期与时间" aria-label="${label}" aria-describedby="${name}Message" ${required?"data-required":""}>
      ${required?"":`<button type="button" class="quiet" data-clear-event-time="${name}" aria-label="清除${label}">清除</button>`}
    </div>
    <small id="${name}Message" data-time-message aria-live="polite">${hint}</small>
  </fieldset>`;
}

export function dateTimeValue(fields,name) {
  const value=fields[name];
  if(!value || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:[0-5][05]$/.test(value)) return null;
  const time=new Date(value.replace(" ","T")+":00+08:00");
  return Number.isNaN(time.getTime())?null:time;
}

export function validateDateTimeFields(form, fields, errors, showErrors) {
  let firstInvalid;
  for (const picker of form.querySelectorAll("[data-event-time]")) {
    const name=picker.dataset.eventTime;
    const input=picker.querySelector("input");
    const message=input.value&&!dateTimeValue(fields,name)?"请选择有效的日期和时间，分钟须为 5 的倍数。":
      !input.value&&input.hasAttribute("data-required")&&showErrors?"请选择时间。":errors[name]||"";
    const feedback=picker.querySelector("[data-time-message]");
    feedback.dataset.hint??=feedback.textContent;
    feedback.textContent=message||feedback.dataset.hint;
    picker.toggleAttribute("data-invalid",Boolean(message));
    if(message) {
      input.setAttribute("aria-invalid","true");
      firstInvalid??=input;
    } else input.removeAttribute("aria-invalid");
  }
  if(showErrors&&firstInvalid) firstInvalid.focus();
  return !firstInvalid;
}

export function bindDateTimeFields(root, {onChange,onError}) {
  root.addEventListener("click",event=>{
    const button=event.target.closest("[data-clear-event-time]");
    if(!button) return;
    const input=button.closest("[data-event-time]").querySelector("input");
    input.value="";
    onChange(button.form);
  });

  async function openEventTimePicker(input) {
    if(input.dataset.picking) return;
    input.dataset.picking="true";
    try {
      const picked=await chooseDateTime(input.value);
      if(!picked||!input.isConnected) return;
      if(picked.getMinutes()%5!==0) picked.setMinutes(Math.floor(picked.getMinutes()/5)*5);
      const pad=value=>String(value).padStart(2,"0");
      input.value=`${picked.getFullYear()}-${pad(picked.getMonth()+1)}-${pad(picked.getDate())} ${pad(picked.getHours())}:${pad(picked.getMinutes())}`;
      onChange(input.form);
    } catch(error) {
      if(error!=="cancel"&&error!=="close") onError("时间选择器加载失败，请重试。");
    } finally {
      delete input.dataset.picking;
      if(input.isConnected) input.focus({preventScroll:true});
    }
  }

  root.addEventListener("click",event=>{
    if(event.target.matches("[data-pick-event-time]")) openEventTimePicker(event.target);
  });
  root.addEventListener("keydown",event=>{
    if(!event.target.matches("[data-pick-event-time]")||!["Enter"," "].includes(event.key)) return;
    event.preventDefault();
    openEventTimePicker(event.target);
  });
}
