// Offline browser regression for the actual achievement page, with local API fixtures.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs");

async function check(page) {
  const errors=[],writes=[];
  const player={displayName:"本地测试玩家#12345",id:"1"};
  const center={
    presentation:{visible:true,primaryVisible:true,background:"auto"},
    primary:"wins",hidden:[],activeSeason:"S1",goldenDriver:true,belowMao:true,sponsorPlace:1,
    streaks:{wins:{current:2,best:3,unlockedAt:3,nextGoal:5},eighths:{current:0,best:0,unlockedAt:0,nextGoal:2}},
    history:[{name:"内测赛季",wins:2,eighths:3}]
  };
  const hall={
    enabled:true,season:"2",seasons:[{id:"2",name:"S1",active:true},{id:"1",name:"内测赛季",active:false}],
    goals:{throne:[1,5,10]},tiers:{kingSlayer:1,throne:2,topFour:1,runnerUp:1},
    progress:{rankMask:37,takeovers:1,bestDefenses:5,comebacks:0,topFour:2,bestTopFour:5,seconds:0,bestSeconds:2},
    wear:{main:"throne",extras:["runnerUp"],season:"2",hideCrown:true},mine:true,
    reign:{holder:"匿名王者",defenses:2,since:"01-02 12:30",expires:"01-03 12:30"}
  };
  let fail=false;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url()), key=url.pathname.slice(7);
    if(!url.pathname.startsWith("/api/v1/")) {
      const file=path.basename(url.pathname)||"index.html";
      const local=path.resolve(__dirname,"../../",file==="style.css"?"prototype":"frontend",file);
      return fs.existsSync(local)?route.fulfill({path:local}):route.fulfill({status:404});
    }
    if(req.method()==="PUT") {
      const form=req.postDataJSON();
      writes.push(form);
      if(fail) return route.fulfill({status:409,json:{message:"赛季已变更"}});
      if(key==="/me/crown/display") hall.wear=form;
      else if(key==="/me/achievements/presentation") Object.assign(center.presentation,form);
      else {
        center.primary=form.primary;
        center.hidden=form.hidden;
        if(form.replaceCrownSeason===hall.season) hall.wear.main=null;
      }
      return route.fulfill({status:204});
    }
    const main=hall.wear.main;
    const medals=Object.fromEntries([main,...hall.wear.extras].filter(Boolean).map(k=>[k,hall.tiers[k]]));
    const season=url.searchParams.get("season")||"2";
    const second=url.searchParams.get("page")==="2";
    const json={
      "/me":player,"/me/web-reminders":{unread:0,items:[]},"/me/achievements":center,
      "/me/crown":{...hall,season,inactivityHours:season==="2"?24:168,badge:{main,medals},more:!second,
        changes:[{stamp:"01-02 12:30",name:second?"上一位王者":"匿名王者",kind:"CLAIM"}]}
    }[key];
    return route.fulfill({json:json||{}});
  });
  await page.addInitScript(()=>localStorage.setItem("jiuguan.session","local-test"));
  await page.goto("http://localhost/#me/achievements");
  const tab=group=>page.locator("[data-ach-tab="+group+"]");
  const throne=page.locator(".crown-entry[data-order=throne]");
  const state=page.locator("[data-achievement-state]");
  const ready=()=>page.locator(".achievement-center:not([aria-busy])").waitFor();
  const resize=async width=>{
    await page.setViewportSize({width,height:850});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  };
  await ready();
  const rule=page.locator(".crown-hall details:not([data-crown-history]) p");
  assert.match(await rule.textContent(),/连续 24 小时/);
  assert.match(await state.textContent(),/已佩戴 不败王座/);
  assert.equal(await page.locator('[data-streak=wins] .streak-goal').textContent(),"距 5 连还差 3 局");
  assert.equal(await page.locator('[data-streak=wins] .streak-meter span').evaluate(el=>el.style.width),"40%");
  assert.match(await throne.innerText(),/本次 2\/10，差 8 次/);
  assert.equal(await throne.locator(".crown-track span").allTextContents().then(a=>a.join(",")),"1 次,5 次,10 次");
  for(const width of [1280,768,390,320]) {
    await resize(width);
    for(const group of ["crown","streaks","extras"]) {
      await tab(group).click();
      assert.equal(await page.locator("[data-ach-panel]:visible").count(),1);
      assert(await page.locator("[data-ach-panel="+group+"]").isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),group+" overflow "+width);
      assert.deepEqual(await page.locator(".wear-preview .worn-badge").evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height)),[28,28,28]);
      assert(!await page.locator(".appearance-fields").isVisible());
      if(group==="extras") {
        const driver=page.locator("[data-award=goldenDriver]");
        assert.match(await driver.innerText(),/本赛季发车次数最多.*并列第一/);
        const guide=page.locator(".sponsor-guide");
        if(!await guide.locator("ol").isVisible()) await guide.locator("summary").click();
        assert.equal(await guide.locator("li[aria-current]").getAttribute("data-prize"),"dragon");
        assert.deepEqual(await guide.locator("strong").allTextContents(),["烛龙巡夜","灵狐邀月","锦鲤送灯"]);
        const saved=writes.length;
        for(const art of ["fox","koi","dragon"]) {
          await guide.locator('li[data-prize="'+art+'"] label').click();
          assert.equal(await guide.locator(".lantern-panel:visible").getAttribute("data-prize"),art);
          assert.equal(await page.locator(".wear-preview .name-sponsor .tavern-treasure").getAttribute("data-art"),"dragon");
        }
        assert.equal(writes.length,saved);
        const treasures=page.locator(".achievement-display-panel .tavern-treasure");
        assert.deepEqual(await treasures.evaluateAll(nodes=>Promise.all(nodes.map(async e=>{
          const img=new Image();
          img.src=getComputedStyle(e).backgroundImage.split('"')[1];
          await img.decode();
          return [e.dataset.art,img.naturalWidth,img.naturalHeight];
        }))),["driver","dragon","dragon","fox","koi"].map(id=>[id,384,384]));
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if(process.env.JG_PREVIEW_DIR) await page.locator(".achievement-display-panel").screenshot({
          path:path.join(process.env.JG_PREVIEW_DIR,"treasures"+width+".png"),animations:"disabled"});
        await guide.locator("summary").click();
      }
      if(group==="crown") {
        assert(await page.locator(".crown-track:not(.ranks) .collected").count()>0);
        assert.equal(await page.locator(".crown-unlocks .lit").count(),4);
        const crownCard=await page.locator(".crown-throne").boundingBox();
        assert(crownCard.y+crownCard.height<730,"crown preview below the fold at "+width);
        assert(await page.locator(".crown-tools").evaluate(tools=>{
          const label=tools.querySelector("label").getBoundingClientRect(),rule=tools.querySelector("summary").getBoundingClientRect();
          return rule.right<=label.left || rule.bottom<=label.top;
        }),"crown controls overlap at "+width);
      }
      if(process.env.JG_PREVIEW_DIR) {
        await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,group+width+".jpg"),quality:92});
        if(group==="crown" && width===1280) {
          await page.locator(".crown-grid:not(.secondary)").screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"cards.png")});
          await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
        }
      }
    }
  }
  await tab("crown").click();
  const pref=key=>page.locator("[data-pref="+key+"]");
  const preview=page.locator(".wear-preview");
  const scene=preview.locator(".achievement-scene");
  assert.equal(await scene.getAttribute("data-order"),"throne");
  const wornBackground=await preview.evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
  assert.match(wornBackground,/throne-atlas\.jpg/);
  assert.match(wornBackground,/throne-2\.svg/);
  assert.doesNotMatch(wornBackground,/throne-3|runnerUp/);
  assert.equal(await page.locator('.crown-entry[data-order="secret"] .order-showcase').count(),0);
  assert.equal(await page.locator('[data-order="allRanks"].order-showcase').getAttribute("data-level"),"0");
  const disclosure=page.locator(".appearance-options > summary");
  await disclosure.focus();
  await page.keyboard.press("Enter");
  assert(await pref("background").isVisible());
  for(const width of [1280,390,320]) {
    await resize(width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.JG_PREVIEW_DIR) await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"settingsOpen"+width+".jpg"),quality:90});
  }
  await pref("background").selectOption("sponsor");
  await ready();
  assert.deepEqual(writes.at(-1),{background:"sponsor"});
  assert.equal(await scene.getAttribute("data-order"),"sponsor");
  assert.match(await preview.evaluate(el=>getComputedStyle(el,"::before").backgroundImage),/tavern-lantern-row-1/);
  assert.equal(await preview.locator(".worn-badge").count(),3);
  await pref("background").selectOption("goldenDriver");
  await ready();
  assert.deepEqual(writes.at(-1),{background:"goldenDriver"});
  assert.match(await scene.getAttribute("class"),/driver/);
  assert.match(await page.locator("[data-scene-caption]").textContent(),/日常 · 黄金车夫.*赛事 · 不败王座/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await page.locator("[data-scene-caption] span").count(),2);
  if(process.env.JG_PREVIEW_DIR) await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"settings320.jpg"),quality:90});
  const mode=key=>page.locator('[data-wear-mode="'+key+'"]');
  const beforeSample=writes.length;
  await mode("event").click();
  assert.equal(await mode("event").getAttribute("aria-pressed"),"true");
  assert.equal(await scene.getAttribute("data-order"),"throne");
  assert.equal(await preview.locator(".worn-badge.driver").count(),0);
  assert.equal(await preview.locator(".name-sponsor").count(),1);
  await resize(390);
  if(process.env.JG_PREVIEW_DIR) {
    await page.locator("#notice").evaluate(node=>node.hidden=true);
    await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"event390.jpg"),quality:92,animations:"disabled"});
  }
  await mode("daily").click();
  assert.equal(await preview.locator(".worn-badge.driver").count(),1);
  assert.match(await scene.getAttribute("class"),/driver/);
  await mode("event").click();
  await disclosure.click();
  await preview.locator(".worn-badge.driver").waitFor();
  await disclosure.click();
  assert.equal(await mode("daily").getAttribute("aria-pressed"),"true");
  assert.equal(writes.length,beforeSample);
  await resize(320);
  await pref("background").selectOption("none");
  await ready();
  assert.equal(await scene.count(),0);
  assert.equal(await preview.locator(".crown-medal").count(),2);
  await pref("primaryVisible").click();
  await ready();
  assert.equal(await preview.locator(".crown-medal").count(),1);
  assert.equal(await preview.locator(".wins").count(),0);
  await pref("visible").click();
  await ready();
  assert.equal(await preview.locator("[data-wear]").innerHTML(),"");
  assert(!await mode("event").isVisible());
  assert.equal(await preview.locator("[data-wear-ornaments]").innerHTML(),"");
  assert(await pref("visible").isVisible());
  assert(await pref("visible").evaluate(input=>document.activeElement===input));
  await tab("extras").click();
  assert(await page.locator('[data-award=goldenDriver] .when-private').isVisible());
  assert(!await page.locator('[data-award=goldenDriver] .when-public').isVisible());
  assert.equal(await page.locator("[data-primary-option=wins] input").getAttribute("aria-label"),"选择连冠");
  await page.reload();
  await ready();
  assert(!await pref("visible").isVisible());
  await disclosure.click();
  assert.equal(await pref("visible").isChecked(),false);
  assert.equal(await pref("background").inputValue(),"none");
  await pref("visible").click();
  await ready();
  assert.equal(await preview.locator(".crown-medal").count(),1);
  fail=true;
  await pref("primaryVisible").click();
  await ready();
  assert.equal(await pref("primaryVisible").isChecked(),false);
  fail=false;
  await pref("primaryVisible").click();
  await ready();
  await pref("background").selectOption("auto");
  await ready();
  await disclosure.click();
  await tab("crown").click();
  const beforeGallery=writes.length;
  const gallery=page.locator("dialog[data-order]");
  const backdrop=()=>gallery.locator(".order-landscape").evaluate(el=>getComputedStyle(el).backgroundImage);
  for(const key of ["throne","kingSlayer","comeback","topFour","runnerUp","king","allRanks"]) {
    await page.locator('.order-showcase[data-order="'+key+'"]').click();
    const single=["king","allRanks"].includes(key);
    const triptych=["comeback","kingSlayer","throne","runnerUp","topFour"].includes(key);
    assert.equal(await gallery.locator("[data-preview]").count(),single?0:3);
    const names=new Set();
    for(const level of single?[3]:[1,2,3]) {
      if(!single) await gallery.locator('[data-preview="'+level+'"]').click();
      const bg=await backdrop();
      if(triptych) {
        assert(bg.includes("tavern-realm-"+key+"-atlas.jpg"));
        assert.deepEqual(bg.match(/(?:comeback|kingSlayer|throne|runnerUp|topFour)-\d\.svg/g),[key+"-"+level+".svg"]);
        const portrait=gallery.locator(".order-portrait");
        assert.equal(await portrait.evaluate(el=>getComputedStyle(el,"::after").animationName),"beaconRay");
        assert.equal(await portrait.locator("img.order-mark").evaluate(el=>el.decode().then(()=>el.naturalWidth)),384);
        if(key==="comeback") {
          assert.equal(await gallery.locator(".realm-caption").innerText(),["烬中火羽","赤凤掠水","浴火重生"][level-1]);
          assert.equal(await gallery.locator("strong").textContent(),[1,5,10][level-1]+" 次 · 未解锁");
        }
        const sheen=await portrait.locator(".order-enamel").evaluate(el=>{
          const style=getComputedStyle(el,"::after");
          return [style.maskImage,style.animationName];
        });
        assert(sheen[0].includes("crown-"+key+"-"+level+".png"));
        assert.equal(sheen[1],key==="kingSlayer"?"relicBlade":"relicBloom");
        if(key==="topFour") {
          assert.equal(await gallery.locator(".realm-caption").innerText(),["萤光初绽","碧潭灵鹿","万木鹿冠"][level-1]);
          assert.equal(await gallery.locator("strong").textContent(),[5,10,20][level-1]+" 局 · "+(level===1?"已解锁":"未解锁"));
        }
        if(key==="runnerUp") {
          assert.equal(await gallery.locator(".realm-caption").innerText(),["月下启航","双帆竞渡","星鲸逐光"][level-1]);
          assert.equal(await gallery.locator("strong").textContent(),[2,3,5][level-1]+" 局 · "+(level===1?"已解锁":"未解锁"));
        }
        if(key==="kingSlayer") {
          assert.equal(await gallery.locator(".realm-caption").innerText(),["寒锋出鞘","一剑碎冕","日蚀加冕"][level-1]);
          assert.equal(await gallery.locator("strong").textContent(),[1,5,15][level-1]+" 次 · "+(level===1?"已解锁":"未解锁"));
        }
        const offset=await gallery.locator(".order-landscape").evaluate(el=>getComputedStyle(el).backgroundPositionY.split(", ").at(-1));
        assert.equal(offset,["0.66%","49.74%","99.15%"][level-1]);
        if(process.env.JG_PREVIEW_DIR) await gallery.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,key+level+".png")});
      } else {
        assert(bg.includes("tavern-realm-"+key+".jpg"));
        assert.equal(bg.includes(key+"-2.svg"),!single&&level>=2);
        assert.equal(bg.includes(key+"-3.svg"),level===3);
        assert(bg.includes("crown-drift-"));
      }
      const icon=triptych?"/crown-"+key+"-"+level+".png":"/tavern-order-"+key+"-"+(single?1:level)+".svg";
      assert.equal(await gallery.locator(".order-portrait .order-mark").getAttribute("src"),icon);
      names.add(await gallery.locator(".realm-caption").innerText());
      assert(await gallery.evaluate(el=>el.clientWidth>=el.scrollWidth));
      if(key==="throne") {
        assert.equal(await gallery.locator("strong").textContent(),[0,1,5,10][level]+" 次 · "+(level<3?"已解锁":"未解锁"));
        assert.equal(await gallery.locator(".realm-caption").innerText(),["月下孤城","紫晶壁垒","永恒王座"][level-1]);
      }
    }
    assert.equal(names.size,single?1:3);
    if(triptych) {
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.doesNotMatch(await backdrop(),/crown-drift/);
      assert.doesNotMatch(await backdrop(),/-\d\.svg/);
      assert.match(await backdrop(),/radial-gradient/);
      assert.equal(await gallery.locator(".order-enamel").evaluate(el=>getComputedStyle(el,"::after").animationName),"none");
      const still=await gallery.locator(".order-stage").screenshot();
      await page.waitForTimeout(300);
      assert(still.equals(await gallery.locator(".order-stage").screenshot()),"reduced motion must be still");
      await page.emulateMedia({reducedMotion:"no-preference"});
    }
    await page.keyboard.press("Escape");
  }
  assert.equal(writes.length,beforeGallery);
  await page.locator("[data-crown-history] summary").click();
  for(const n of [2,1]) {
    await page.locator('[data-crown-page="'+n+'"]').click();
    await ready();
    assert(await page.locator("[data-crown-history][open] p").isVisible());
  }
  await page.locator("[data-crown-season]").selectOption("1");
  await ready();
  assert.equal(await page.locator("[data-crown]").count(),0);
  assert.match(await rule.textContent(),/连续 168 小时/);
  assert.equal(await throne.locator(".order-progress small").last().innerText(),"");
  await page.locator("[data-crown-season]").selectOption("2");
  await ready();
  await tab("extras").click();
  await disclosure.click();
  await mode("event").click();
  const driverSwitch=page.locator('[data-award="goldenDriver"] .achievement-switch-track');
  await driverSwitch.click();
  await ready();
  assert(!await mode("daily").isVisible());
  await driverSwitch.click();
  await ready();
  assert.equal(await mode("daily").getAttribute("aria-pressed"),"true");
  await disclosure.click();
  await page.locator('[data-award="sponsor"] .achievement-switch-track').click();
  await ready();
  assert.deepEqual(writes.at(-1),{primary:"wins",hidden:["sponsor"]});
  assert.match(await state.textContent(),/不败王座/);
  assert.equal(await page.locator(".wear-identity .name-sponsor").count(),0);
  assert.equal(await page.locator(".wear-identity .below-mao-feather").count(),1);
  await tab("streaks").click();
  const wins=page.locator("[data-primary-option=wins]");
  if(process.env.JG_PREVIEW_DIR) await page.locator("#notice").evaluate(node=>node.hidden=true);
  const beforePreview=writes.length;
  for(const [width,key,level,label] of [[320,"wins",3,"3连冠"],[390,"eighths",5,"5连八"],[768,"wins",5,"5连冠"],[1280,"eighths",2,"2连八"]]) {
    await resize(width);
    const opener=page.locator(`[data-streak="${key}"] [data-streak-view][data-level="${level}"]`);
    await opener.click();
    const dialog=page.locator(".streak-dialog");
    assert(await dialog.isVisible());
    assert.equal(await dialog.locator("h2").innerText(),label);
    assert.equal(await dialog.locator(".achievement-head").getAttribute("data-level"),String(level));
    assert.match(await dialog.locator("p").innerText(),key==="wins"&&level<=3?/已解锁/:/未解锁/);
    assert(await dialog.evaluate(box=>box.scrollWidth<=box.clientWidth));
    if(process.env.JG_PREVIEW_DIR) await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"preview"+width+".jpg"),quality:92});
    const target=dialog.locator('.order-levels button[data-level="2"]');
    await target.click();
    assert.equal(await target.getAttribute("aria-pressed"),"true");
    assert.equal(await dialog.locator(".achievement-head").getAttribute("data-level"),"2");
    await page.keyboard.press("Escape");
    assert(await opener.evaluate(el=>el===document.activeElement));
    assert.equal(writes.length,beforePreview);
    assert.equal(await state.textContent(),"已佩戴 不败王座");
  }
  await resize(390);
  fail=true;
  await wins.click();
  await ready();
  assert.equal(await page.locator("[data-achievement-primary]:checked").count(),0);
  assert.match(await state.textContent(),/不败王座/);
  fail=false;
  await wins.click();
  await ready();
  assert.deepEqual(writes.at(-1),{primary:"wins",hidden:["sponsor"],replaceCrownSeason:"2"});
  assert.equal(await tab("streaks").getAttribute("aria-pressed"),"true");
  assert.equal(await state.textContent(),"已佩戴 连冠");
  assert.equal(await wins.locator("input").getAttribute("aria-label"),"佩戴连冠");
  assert(await wins.locator("input").evaluate(el=>el===document.activeElement));
  if(process.env.JG_PREVIEW_DIR) {
    await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
    await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"selected390.jpg"),quality:92});
  }
  assert.equal(await page.locator(".wear-preview .crown-medal").count(),1);
  await page.locator("[data-primary-option=eighths]").click();
  await ready();
  assert.equal(await state.textContent(),"已预选 连八");
  assert.match(await page.locator("[data-primary-option=eighths] .streak-action").innerText(),/已\s*预选/);
  await tab("crown").click();
  await page.locator("[data-crown=throne]").click();
  await ready();
  assert.equal(await state.textContent(),"已佩戴 不败王座");
  assert.equal(hall.wear.hideCrown,true);
  assert.equal(await page.locator("[data-crown=throne]").textContent(),"切回连八");
  assert.deepEqual(hall.wear.extras,["runnerUp"]);
  await page.evaluate(async()=>{
    document.getElementById("notice").hidden=true;
    const {achievementTags,nameOrnaments}=await import("/achievements.js");
    const {renderRankPicker}=await import("/rank-picker.js");
    const panel=document.createElement("section");
    panel.className="panel event-report";
    panel.innerHTML='<div class="event-report-body"><div class="score-entries"></div></div>';
    document.querySelector("main").prepend(panel);
    const row=document.createElement("div");
    row.className="score-entry";
    row.id="badge-example";
    const badges={wins:3,goldenDriver:true,background:"runnerUp",
      crown:{king:true,medals:{runnerUp:2,rollerCoaster:1,allRanks:1}}};
    row.innerHTML='<div class="event-seat-name"><strong>本地测试玩家#12345</strong><span class="seat-roles"><span class="tag seat-marker seat-captain">队长</span>'+achievementTags(badges)+'</span></div>'+renderRankPicker({key:"test",group:"test",displayName:"选手",occupied:[]});
    panel.querySelector(".score-entries").append(row);
    const list=document.createElement("section");
    list.className="panel event-draws";
    list.id="badge-heights";
    const king={king:true,medals:{runnerUp:2,allRanks:1,rollerCoaster:1}};
    const players=[{wins:5,goldenDriver:true},{eighths:3,crown:king},
      {crown:{main:"throne",medals:{throne:3,allRanks:1}}},
      {crown:{main:"kingSlayer",medals:{kingSlayer:1,runnerUp:2}}},
      {crown:{main:"comeback",medals:{comeback:2,rollerCoaster:1}}},
      {crown:{main:"topFour",medals:{topFour:1}},goldenDriver:true},
      {crown:king,background:"none"}];
    const chips=players.map(p=>achievementTags(p));
    list.innerHTML='<section class="event-draw-table"><ol>'+chips.map((tags,i)=>
      '<li class="event-draw-seat"><span>'+(i+1)+'</span><div class="event-draw-player"><strong>试戴玩家'+(i+1)+'#2026</strong><div class="event-draw-status">'+tags+'</div></div></li>'
    ).join("")+'</ol></section><ol>'+chips.map((tags,i)=>
      '<li class="event-result-row"><span class="event-result-place">'+(i+1)+'</span><div class="event-result-identity"><div class="event-result-name"><strong>试戴玩家'+(i+1)+'#2026</strong></div><div class="event-result-tags">'+tags+'</div></div><strong>15 分</strong></li>'
    ).join("")+'</ol>';
    const spirits=document.createElement("section");
    spirits.className="event-draw-table";
    spirits.id="sponsor-rows";
    spirits.innerHTML='<ol>'+[1,2,3].map(place=>{
      const badges={sponsorPlace:place};
      return '<li class="event-draw-seat"><span>'+place+'</span><div class="event-draw-player"><strong>旅行者#2026'+nameOrnaments(badges)+'</strong>'+achievementTags(badges)+'</div></li>';
    }).join("")+'</ol>';
    list.append(spirits);
    panel.after(list);
  });
  for(const place of [1,2,3]) {
    const strip=page.locator("#sponsor-rows li").nth(place-1);
    assert.equal(await strip.locator(".name-sponsor").count(),1);
    assert.equal(await strip.locator(".worn-badge").count(),0);
    const bg=await strip.evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
    assert(bg.includes("tavern-lantern-row-"+place+".jpg"));
  }
  const row=page.locator("#badge-example");
  assert.equal(await row.locator(".achievement-badge,.crown-medal").count(),2);
  assert.equal(await row.locator(".achievement-scene").getAttribute("data-order"),"runnerUp");
  const runnerScene=await row.evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
  assert.match(runnerScene,/runnerUp-atlas\.jpg/);
  assert.match(runnerScene,/runnerUp-2\.svg/);
  assert.equal(await row.locator("[data-more-awards]").innerText(),"+4");
  for(const [key,tier] of [["kingSlayer",1],["comeback",2],["throne",3],["topFour",1]]) {
    const seat=page.locator('#badge-heights .event-draw-seat:has([data-realm][data-order="'+key+'"])');
    const bg=await seat.evaluate(el=>getComputedStyle(el,"::before").backgroundImage);
    assert(bg.includes(key+"-atlas.jpg"));
    assert.deepEqual(bg.match(/(?:comeback|kingSlayer|throne|runnerUp|topFour)-\d\.svg/g),[key+"-"+tier+".svg"]);
  }
  for(const width of [320,390,768]) {
    await page.setViewportSize({width,height:850});
    await page.evaluate(()=>window.scrollTo(0,0));
    await row.scrollIntoViewIfNeeded();
    assert(await row.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"score row overflow");
    const badges=await row.locator(".worn-badge").evaluateAll(nodes=>nodes.map(el=>{
      const rect=el.getBoundingClientRect();
      return [rect.height,Math.round(rect.top)];
    }));
    assert.deepEqual(badges.map(b=>b[0]),[28,28,28]);
    assert.equal(new Set(badges.map(b=>b[1])).size,1,"badges should align at "+width);
    const measurements=await page.locator("#badge-heights .worn-badge").evaluateAll(nodes=>nodes.map(node=>{
      const box=node.getBoundingClientRect(), strip=node.parentElement.getBoundingClientRect();
      const icon=node.querySelector(".order-mark,.achievement-emblem,.tavern-treasure")?.getBoundingClientRect();
      return box.height===28 && box.top>=strip.top-0.5 && box.bottom<=strip.bottom+0.5 &&
        (!icon || (icon.height===22 && Math.abs(icon.top-box.top-3)<0.6));
    }));
    assert(measurements.length>=28 && measurements.every(Boolean),"badge dimensions or clipping");
    if(process.env.JG_PREVIEW_DIR) await page.locator("#sponsor-rows").screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"patrons"+width+".png")});
    if(process.env.JG_PREVIEW_DIR) await page.locator("#badge-heights .event-draw-table").first().screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"badges"+width+".png")});
    if(process.env.JG_PREVIEW_DIR) await row.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"row"+width+".png")});
  }
  await page.setViewportSize({width:390,height:850});
  await row.locator("[data-more-awards]").click();
  assert.equal(await page.locator(".badge-list-dialog li").count(),6);
  assert.equal(await page.locator(".badge-list-dialog .worn-badge").count(),6);
  assert.match(await page.locator(".badge-list-dialog li:has(small)").innerText(),/万年老二/);
  if(process.env.JG_PREVIEW_DIR) await page.screenshot({path:path.join(process.env.JG_PREVIEW_DIR,"dialog.png")});
  await page.keyboard.press("Escape");
  assert(!(await page.locator(".badge-list-dialog").isVisible()));
  hall.enabled=false;
  await page.reload();
  await ready();
  assert.equal(await tab("crown").count(),0);
  assert(await wins.isVisible());
  assert.deepEqual(errors,[]);
  console.log("PASS: achievement categories, responsive layout, tier previews, history and display changes");
}

(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(4000);
    await check(page);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
