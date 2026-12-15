// 只使用点击时页面中的局次和成员快照，冲突后由调用者刷新。
export function changeRoster(api, command, snapshot, userId) {
  const {car,round:roundId,carVersion,myMembership}=snapshot;
  const path="/cars/"+car;
  if(command==="lock" || command==="reopen")
    return api(path+"/recruitment","PUT",{locked:command==="lock",roundId,carVersion});
  const [playerId,membershipId]=command==="leave" ? [userId,myMembership] : command.split(":").slice(1);
  const query=new URLSearchParams({roundId,carVersion,membershipId});
  return api(path+"/members/"+playerId+"?"+query,"DELETE");
}
