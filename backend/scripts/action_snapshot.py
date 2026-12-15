"""Read the snapshot a client displays before submitting a guarded action."""
import re


def action_path(path, method, read):
    if method == "POST" and (match := re.fullmatch(r"(/cars/\d+)/rounds/\d+/(?:confirm|disband)", path)):
        version = read(match[1]).get("scorecardVersion")
    elif method == "POST" and (match := re.fullmatch(r"(/events/\d+/scores)/desks/(\d+)/games/\d+/confirm", path)):
        desks = read(match[1])["desks"]
        version = next((d.get("scorecardVersion") for d in desks if str(d["id"]) == match[2]), None)
    elif method == "DELETE" and (match := re.fullmatch(r"(/events/\d+)/registration", path)):
        version = read(match[1]).get("withdrawalVersion")
    else:
        return path
    return path + "?snapshot=" + (version or "")
