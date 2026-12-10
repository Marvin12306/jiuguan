package cn.jiuguan.dto;

import java.util.List;

/** 战队：ID、名称和已确认队员昵称。 */
public record EventTeam(String id, String name, List<String> members) {}
