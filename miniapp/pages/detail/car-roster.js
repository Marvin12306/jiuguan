module.exports={
  leaveMembership(member, snapshot=this.data) {
    const query="?membershipId="+member.membershipId+"&roundId="+snapshot.round.id+"&carVersion="+snapshot.carVersion;
    return this.mutate(this.path+"/members/"+member.id+query,"DELETE");
  },
  async removeMember(event) {
    if(this.data.busy) return;
    const id=String(event.currentTarget.dataset.id);
    const member=this.data.members.find(item=>String(item.id)===id&&item.removable);
    if(!member) return;
    const snapshot={round:this.data.round,carVersion:this.data.carVersion};
    const approved=await this.confirmRosterAction({title:"移出成员",content:"将 "+member.displayName+" 移出？如果剩余成员都未加入其他招募车队，本车队将重新招募。"});
    if(approved) {
      await this.leaveMembership(member,snapshot);
      if(!this.data.error && !this.data.members.some(item=>String(item.id)===id))
        wx.showToast({title:"已移出车队"});
    }
  },
};
