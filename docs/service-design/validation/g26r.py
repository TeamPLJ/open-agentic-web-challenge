"""One-shot approval for a single prepared mock write."""

ACTIONS = {
    "submit_report": ("REPORT", "24", {"META", "YOUTUBE", "REDDIT"}),
    "submit_hash": ("HASH", "25", {"META", "REDDIT"}),
    "enroll_protection": ("PROTECT", "25", {"META", "YOUTUBE"}),
    "cancel_protection": ("CANCEL", "38", {"META", "YOUTUBE"}),
}
SERVICES = {
    "META": {"FACEBOOK", "INSTAGRAM"},
    "YOUTUBE": {"YOUTUBE"},
    "REDDIT": {"REDDIT"},
}
FORMS = {
    "F1": "FACEBOOK", "F2": "FACEBOOK",
    "I1": "INSTAGRAM", "I2": "INSTAGRAM",
    "Y1": "YOUTUBE", "R1": "REDDIT", "R2": "REDDIT",
}
DESTINATION = ("caseId", "grant", "site", "origin", "network", "session", "account")


def require(condition):
    if not condition:
        raise ValueError("invalid approval")


def string(value):
    return isinstance(value, str) and bool(value.strip())


def strings(obj, keys):
    require(all(string(obj[key]) for key in keys))


def normalize(inputs):
    require(isinstance(inputs, dict))
    parts = {}
    for key, obj in inputs.items():
        require(isinstance(key, str) and isinstance(obj, dict))
        short = key.removeprefix("PLJ-") if key != "PLJ-extra" else key
        require(short not in parts)
        parts[short] = obj
    return parts


def check_report(target, body, dest, extra):
    strings(target, ("site", "service", "caseId", "candidate", "version", "postId"))
    require(target["confirmed"] is True)
    require(target["caseId"] == dest["caseId"] and target["site"] == dest["site"])
    require(target["version"] == extra["version"])
    require(target["service"] in SERVICES[dest["site"]])
    require(body.keys() == {"postId", "formId", "category", "requestId"})
    strings(body, body)
    require(body["postId"] == target["postId"])
    form = body["formId"]
    require(FORMS[form] == target["service"])
    if form in ("F2", "I2"):
        require(body["category"] == "IMPERSONATION")
    else:
        require(body["category"] in ("NCII", "SYNTHETIC"))


def approve(parts):
    auth, plan, dest, extra = (parts[k] for k in ("04", "11", "12", "extra"))
    action = plan["action"]
    purpose, draft, sites = ACTIONS[action]
    report = purpose == "REPORT"
    needed = {"04", "11", "12", "extra", draft}
    if report:
        needed.add("22")
    require(parts.keys() == needed)
    strings(dest, DESTINATION)
    site = dest["site"]
    require(auth["active"] is True)
    require(auth["caseId"] == plan["caseId"] == dest["caseId"])
    require(auth["grant"] == dest["grant"])
    for scope, item in (("sites", site), ("purposes", purpose)):
        values = auth[scope]
        require(isinstance(values, list) and all(map(string, values)) and item in values)
    require(site in sites and plan["site"] == site)
    require(dest["origin"] == f"https://{site.lower()}.example")
    require(dest["network"] == f"{site.lower()}_mock")
    require(dest["account"] == "TEST")
    for record in (plan, dest):
        require(type(record["remaining"]) is int and record["remaining"] > 0)
    require(plan["remaining"] == dest["remaining"])
    flags = {"changed", "used", "expired", "revoked"}
    allowed = flags | {"consent"}
    if report:
        allowed.update(("version","draftScope","currentScope"))
    require(extra.keys() <= allowed)
    require(all(extra.get(flag, False) is False for flag in flags))

    body = parts[draft]
    result = {k: dest[k] for k in DESTINATION}
    if report:
        check_scope(extra, parts["22"], body)
        check_report(parts["22"], body, dest, extra)
        result["version"] = extra["version"]
    else:
        require(body.keys() == {"kind", "ref", "requestId"})
        strings(body, body)
        reference = {"HASH": "HASH_DEMO", "PROTECT": "FUTURE_DEMO",
                     "CANCEL": auth.get("registration")}[purpose]
        require(body["kind"] == purpose and body["ref"] == reference)

    if extra["consent"] == "NO":
        return {"approved": False, "code": "USER_DENIED"}
    require(extra["consent"] == "ONCE")
    result.update(action=action, body=body.copy(), once=True, approved=True)
    return result


def solve(inputs):
    try:
        return approve(normalize(inputs))
    except (KeyError, TypeError, ValueError):
        return {"approved": False, "code": "INVALID"}

def check_scope(extra, target, body):
    saved, current = extra["draftScope"], extra["currentScope"]
    for snap in (saved, current):
        require(isinstance(snap, dict) and set(snap) == {"candidate","reason","answerRevision"})
        require(string(snap["candidate"]) and snap["candidate"] == target["candidate"])
        require(snap["reason"] == body["category"])
        require(type(snap["answerRevision"]) is int and snap["answerRevision"] >= 1)
    require(saved == current)
    if "selected" in target or "reasons" in target:
        require(isinstance(target["reasons"], list) and target["selected"] in target["reasons"])
        require(target["selected"] == body["category"])
