package cn.jiuguan.dto;

import java.util.List;

/** 冠军队：队名加队员昵称，队员按昵称排序。 */
public record EventChampionTeam(String name, List<String> members) {}
