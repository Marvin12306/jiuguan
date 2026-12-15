package cn.jiuguan.mapper;

import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.*;

public interface CommunityPrizePoolMapper {
    @Select("SELECT id FROM community_pool_guard WHERE id=1 FOR UPDATE")
    int lockPool();

    record Donation(String id, String name, long amountFen, boolean anonymous, String note, boolean confirmed,
                    long availableFen) {}
    record Allocation(long eventId, long amountFen) {}
    record Entry(String kind, String reference, String name, long amountFen, String eventId, String eventTitle,
                 LocalDateTime occurredAt, String operator, String note, String registrationStatus, Long originalFen) {}
    record Summary(long confirmedFen, long confirmedCount, long allocatedFen, long supportedEvents,
                   long returnedFen, long pendingFen, long pendingCount) {}
    record SponsorRank(long place, String name, long amountFen, long donationCount) {}
    record EventChoice(String id, String title) {}
    record Sources(long initialFen, long additionalFen, long communityFen, String initialSponsor, long pendingFen) {}
    /** 主办方创建赛事时申请从公共池划拨的初始奖金。 */
    record PoolRequest(String id, String eventId, String eventTitle, long amountFen, String requester,
                       String status, LocalDateTime createdAt) {}
    /** 申请单本身，只取确认时用得到的字段。 */
    record PoolRequestTarget(String eventId, long amountFen) {}
    /** 一笔已到账赞助扣除现有划拨后的余额。 */
    record AvailableDonation(long id, long availableFen) {}

    @Insert("""
        INSERT INTO community_pool_donations(submitted_by, amount_fen, public_anonymous, note, request_key)
        VALUES(#{actor}, #{amount}, #{anonymous}, #{note}, #{key})
        ON DUPLICATE KEY UPDATE id = id
        """)
    void register(long actor, long amount, boolean anonymous, String note, String key);

    @Select("""
        SELECT CAST(d.id AS CHAR) AS id, u.display_name AS name, d.amount_fen, d.public_anonymous AS anonymous,
               d.note, d.confirmed_at IS NOT NULL AS confirmed, 0 AS available_fen
        FROM community_pool_donations d JOIN app_users u ON u.id = d.submitted_by
        WHERE d.submitted_by = #{actor} AND d.request_key = #{key}
        """)
    Donation saved(long actor, String key);

    @Update("""
        UPDATE community_pool_donations SET confirmed_at = UTC_TIMESTAMP(6), confirmed_by = #{actor}
        WHERE id = #{id} AND confirmed_at IS NULL
        """)
    int confirm(long id, long actor);

    @Select("SELECT id FROM community_pool_donations WHERE id = #{id}")
    Long exists(long id);

    @Select("""
        SELECT IF(confirmed_at IS NULL, 0, amount_fen)
        FROM community_pool_donations WHERE id = #{id} FOR UPDATE
        """)
    Long lockConfirmedAmount(long id);

    @Select("""
        SELECT COALESCE(SUM(amount_fen), 0) FROM community_pool_allocations
        WHERE donation_id = #{id} AND returned_at IS NULL
        """)
    long allocated(long id);

    @Select("SELECT event_id, amount_fen FROM community_pool_allocations WHERE donation_id = #{id} AND request_key = #{key}")
    Allocation savedAllocation(long id, String key);

    @Insert("""
        INSERT INTO community_pool_allocations(donation_id, event_id, amount_fen, created_by, request_key)
        VALUES(#{id}, #{event}, #{amount}, #{actor}, #{key})
        """)
    void allocate(long id, long event, long amount, long actor, String key);

    @Update("""
        UPDATE community_pool_allocations
        SET returned_at = UTC_TIMESTAMP(6), returned_by = #{actor}, return_reason = #{reason}
        WHERE event_id = #{event} AND returned_at IS NULL
        """)
    void returnForCancellation(long event, long actor, String reason);

    @Select("""
        SELECT d.confirmed_fen, d.confirmed_count, a.allocated_fen, a.supported_events,
               a.returned_fen, d.pending_fen, d.pending_count
        FROM (
            SELECT COALESCE(SUM(CASE WHEN confirmed_at IS NOT NULL THEN amount_fen END), 0) AS confirmed_fen,
                   COUNT(confirmed_at) AS confirmed_count,
                   COALESCE(SUM(CASE WHEN confirmed_at IS NULL THEN amount_fen END), 0) AS pending_fen,
                   COUNT(*) - COUNT(confirmed_at) AS pending_count
            FROM community_pool_donations
        ) d CROSS JOIN (
            SELECT COALESCE(SUM(CASE WHEN returned_at IS NULL THEN amount_fen END), 0) AS allocated_fen,
                   COUNT(DISTINCT CASE WHEN returned_at IS NULL THEN event_id END) AS supported_events,
                   COALESCE(SUM(CASE WHEN returned_at IS NOT NULL THEN amount_fen END), 0) AS returned_fen
            FROM community_pool_allocations
        ) a
        """)
    Summary summary();

    @Insert("""
        INSERT INTO community_pool_requests(event_id, amount_fen, requested_by, request_key)
        VALUES(#{event}, #{amount}, #{actor}, #{key})
        """)
    void insertRequest(long event, long amount, long actor, String key);

    @Select("""
        SELECT CAST(r.id AS CHAR) AS id, CAST(r.event_id AS CHAR) AS eventId, e.title AS eventTitle,
               r.amount_fen AS amountFen, u.display_name AS requester, r.status, r.created_at
        FROM community_pool_requests r JOIN events e ON e.id = r.event_id
        JOIN app_users u ON u.id = r.requested_by
        WHERE r.status = 'pending' ORDER BY r.id LIMIT 50 OFFSET #{offset}
        """)
    List<PoolRequest> pendingRequests(int offset);

    @Select("""
        SELECT CAST(event_id AS CHAR) AS eventId, amount_fen AS amountFen
        FROM community_pool_requests WHERE id = #{id}
        """)
    PoolRequestTarget findRequest(long id);

    /** 申请状态以锁内读到的为准，避免两位运营同时确认同一笔。 */
    @Select("SELECT status FROM community_pool_requests WHERE id = #{id} AND event_id = #{event} FOR UPDATE")
    String lockRequest(long id, long event);

    @Update("""
        UPDATE community_pool_requests
        SET status = #{status}, resolved_at = UTC_TIMESTAMP(6), resolved_by = #{actor}
        WHERE id = #{id} AND status = 'pending'
        """)
    int resolveRequest(long id, String status, long actor);

    /** 赛事取消时一并关闭还没处理的申请。 */
    @Update("""
        UPDATE community_pool_requests
        SET status = 'rejected', resolved_at = UTC_TIMESTAMP(6), resolved_by = #{actor}
        WHERE event_id = #{event} AND status = 'pending'
        """)
    int rejectPendingRequests(long event, long actor);

    /** 持有公共池互斥锁后再读取可划拨余额。 */
    @Select("""
        SELECT d.id, d.amount_fen - COALESCE(
                   (SELECT SUM(a.amount_fen) FROM community_pool_allocations a
                     WHERE a.donation_id = d.id AND a.returned_at IS NULL), 0) AS available_fen
        FROM community_pool_donations d
        WHERE d.confirmed_at IS NOT NULL ORDER BY d.confirmed_at, d.id
        """)
    List<AvailableDonation> availableDonations();

    @Select("""
        SELECT o.place, u.display_name AS name, o.amount_fen, o.donation_count
        FROM community_sponsor_order o JOIN app_users u ON u.id=o.user_id
        ORDER BY o.place LIMIT 10
        """)
    List<SponsorRank> leaderboard();

    @Select("""
        SELECT CAST(d.id AS CHAR) AS id, u.display_name AS name, d.amount_fen, d.public_anonymous AS anonymous,
               d.note, d.confirmed_at IS NOT NULL AS confirmed,
               IF(d.confirmed_at IS NULL, 0, d.amount_fen - COALESCE(a.fen, 0)) AS available_fen
        FROM community_pool_donations d JOIN app_users u ON u.id = d.submitted_by
        LEFT JOIN (SELECT donation_id, SUM(amount_fen) AS fen FROM community_pool_allocations
                   WHERE returned_at IS NULL GROUP BY donation_id) a ON a.donation_id = d.id
        WHERE d.confirmed_at IS NULL OR d.amount_fen > COALESCE(a.fen, 0)
        ORDER BY d.id DESC LIMIT 50 OFFSET #{offset}
        """)
    List<Donation> actionableDonations(int offset);

    List<EventChoice> eligibleEvents(@Param("statuses") List<String> statuses);

    @Select("""
        SELECT b.initial_fen, b.additional_fen, b.community_fen,
               (SELECT NULLIF(TRIM(s.sponsor_label), '') FROM event_sponsorships s
                 WHERE s.event_id = b.event_id AND s.kind = 'initial') AS initialSponsor,
               (SELECT COALESCE(SUM(r.amount_fen), 0) FROM community_pool_requests r
                 WHERE r.event_id = b.event_id AND r.status = 'pending') AS pendingFen
        FROM event_prize_balances b WHERE b.event_id = #{id}
        """)
    Sources eventSources(long id);

    List<Entry> ledger(boolean admin, long viewer, String kind, int offset);
}
