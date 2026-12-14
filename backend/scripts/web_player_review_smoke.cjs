// Local seeded demo: a signed-in participant with an editable seat and one settled car.
// Set JG_DEMO_TOKEN using the local session, and optionally JG_PORT and JG_EVENT.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const origin="http://127.0.0.1:"+(Number(process.env.JG_PORT)||48364);
const event=Number(process.env.JG_EVENT)||2;

async function check(page) {
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.addInitScript(token=>{
    localStorage.setItem("jiuguan.session",token);
    window.WebSocket=class extends WebSocket {
      constructor(...args){ super(...args); window.demoSocket=this; }
    };
  },process.env.JG_DEMO_TOKEN);
  const go=async (route,selector)=>{
    await page.goto(origin+"/#"+route);
    await page.locator(selector).first().waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+" overflow");
  };
  const refresh=async()=>{
    await page.evaluate(()=>{
      const scores=document.querySelector("[data-score-sync]");
      scores.dataset.lastFullRefresh="0";
      window.demoSocket.dispatchEvent(new MessageEvent("message",{data:"scores-changed"}));
    });
    await page.waitForFunction(()=>Number(document.querySelector("[data-score-sync]").dataset.lastFullRefresh)>0);
  };
  await go("me",".profile-history");
  await page.click('.profile-shortcuts a[href="#me/cars"]');
  await page.locator(".my-locked-cars").waitFor();
  await go("me/history/cars",".record-feed article");
  await page.locator("[data-record-score]").first().click();
  await page.locator(".record-feed [role=status]").filter({hasText:"名"}).first().waitFor();
  await go("me/events",".record-feed article");
  await go("events/"+event,".rank-picker");
  await page.waitForFunction(()=>window.demoSocket?.readyState===1);
  for(const width of [988,320,390]) {
    await page.setViewportSize({width,height:720});
    const gaps=await page.locator(".event-report .score-entries:visible").first().evaluate(list=>{
      const box=list.getBoundingClientRect();
      const rows=[...list.children].map(row=>row.getBoundingClientRect());
      return [rows[0].top-box.top,box.bottom-rows.at(-1).bottom,rows[1].top-rows[0].bottom];
    });
    console.log("Score spacing",width,gaps);
    assert(gaps.every(gap=>gap>=9));
  }
  const picker=page.locator(".rank-picker:visible").first();
  const key=await picker.getAttribute("data-rank-key");
  await picker.locator("summary").click();
  const choice=page.locator("dialog:modal .rank-choice:enabled").last();
  await choice.focus();
  await page.evaluate(()=>{window.focusedChoice=document.activeElement;});
  await refresh();
  assert(await page.evaluate(()=>window.focusedChoice===document.activeElement));
  await page.setViewportSize({width:988,height:637});
  await page.locator("dialog:modal").waitFor({state:"detached"});
  await picker.locator(".rank-choices").waitFor();
  await page.setViewportSize({width:375,height:700});
  await page.locator("dialog:modal").waitFor();
  await page.route("**/events/"+event+"/scores",async route=>{
    const response=await route.fetch();
    const board=await response.json();
    const [desk,,id]=key.split(":");
    const seat=board.desks.find(d=>String(d.id)===desk).seats.find(s=>String(s.id)===id);
    seat.version++;
    seat.rank=5;
    await route.fulfill({response,json:board});
  });
  await refresh();
  assert.equal(await page.locator("dialog:modal").count(),0);
  assert.match(await picker.locator("summary").innerText(),/第 5 名/);
  await page.getByText(/名次已更新为第 5 名/).first().waitFor();
  await page.route("**/leaderboards/standings?mode=casual",r=>r.fulfill({
    json:[1,2,3,3,5].map((rank,i)=>({rank,points:20-rank,games:3,name:"甲乙丙丁戊"[i],mine:i===0}))
  }));
  await go("leaderboard",".web-podium");
  assert.equal(await page.locator('.web-podium [data-place="3"] strong').count(),2);
  assert.equal(await page.locator(".ranking-list li:visible").count(),1);
  await page.click("[data-locate-rank]");
  await page.locator("[data-my-rank]").waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS: history, spacing, live focus, rotation, score conflict and ties");
}

(async()=>{
  assert(process.env.JG_DEMO_TOKEN,"Local test session required");
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);
    await check(page);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
