"""PLJ-32. Build a portable request list, or validate and reopen one."""


def _identifier(value):
    return type(value) is str and bool(value.strip())


def _version(value):
    return type(value) is int and value == 1


def _valid_entry(row):
    # UNKNOWN_OUTCOME in the reference input has no receipt or revision.
    if type(row.get("code")) is not str or type(row.get("next")) is not str:
        return False
    if row["code"] == "PENDING" and not {"receiptId", "revision"} <= row.keys():
        return False
    if "receiptId" in row and not _identifier(row["receiptId"]):
        return False
    if "revision" in row and type(row["revision"]) is not int:
        return False
    return True


def solve(inputs):
    invalid = {"code": "INVALID"}
    if type(inputs) is not dict or type(inputs.get("extra")) is not dict:
        return invalid
    extra = inputs["extra"]
    saving = extra.get("save")
    if saving is True:
        if set(inputs) not in ({"PLJ-31", "extra"}, {"31", "extra"}):
            return invalid
        if set(extra) != {"save", "version"} or not _version(extra["version"]):
            return invalid
        source = inputs.get("PLJ-31", inputs.get("31"))
        if type(source) is not dict or type(source.get("deletionVerified")) is not bool:
            return invalid
        if "waiting" in source and type(source["waiting"]) is not list:
            return invalid
        rows = source.get("entries")
    elif saving is False:
        if set(inputs) != {"extra"} or set(extra) != {"save", "file"}:
            return invalid
        source = extra["file"]
        if type(source) is not dict or set(source) != {"version", "caseId", "requests"}:
            return invalid
        if not _version(source["version"]):
            return invalid
        rows = source["requests"]
    else:
        return invalid

    if not _identifier(source.get("caseId")) or type(rows) is not list:
        return invalid
    seen = set()
    requests = []
    for row in rows:
        if type(row) is not dict:
            return invalid
        if saving:
            if not _valid_entry(row):
                return invalid
        elif set(row) != {"site", "requestId"}:
            return invalid
        site = row.get("site")
        number = row.get("requestId")
        if site not in ("META", "YOUTUBE", "REDDIT") or not _identifier(number):
            return invalid
        pair = (site, number)
        if pair in seen:
            if not saving:
                return invalid
            continue
        seen.add(pair)
        requests.append({"site": site, "requestId": number})

    result = {"caseId": source["caseId"], "requests": requests}
    if saving:
        result["version"] = 1
    return result
