const covers = {
  cars: "/assets/share-car.jpg",
  events: "/assets/share-event.jpg"
};

function shareLobby(kind) {
  const tab = kind==="events" ? "events" : "cars";
  return {
    title: tab==="events" ? "酒馆赛事｜想吃鸡？先报个名" : "酒馆组队｜别光刷新酒馆，来上车",
    path: "/pages/home/index?tab="+tab,
    imageUrl: covers[tab]
  };
}

function shareDetail(kind, record, canInvite) {
  const isEvent = kind==="events";
  const remaining = Math.max(0,record.capacity-(isEvent?record.confirmed:record.memberCount));
  let line = isEvent ? "赛况都在这儿" : "来看看这车打得怎样";
  if (canInvite) {
    line = isEvent
      ? (remaining ? `还剩 ${remaining} 席，想吃鸡先报名` : "正席坐满了，候补席还有戏")
      : (remaining ? `差 ${remaining} 人，鲍勃在擦桌子` : "车满员了，鲍勃已经开席");
  }
  const title = Array.from(record.title);
  const name = title.length>22 ? title.slice(0,21).join("")+"…" : title.join("");
  return {
    title: name+"｜"+line,
    path: `/pages/detail/index?type=${kind}&id=${record.id}`,
    imageUrl: covers[kind]
  };
}

module.exports = {shareLobby, shareDetail};
