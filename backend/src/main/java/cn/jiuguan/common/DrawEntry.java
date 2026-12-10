package cn.jiuguan.common;

/** 参加抽签的一名选手。teamId 为空表示个人赛或还没加入战队。 */
public record DrawEntry(long registration, String gameId, Long teamId) {
    public DrawEntry(long registration, String gameId) {
        this(registration, gameId, null);
    }
}
