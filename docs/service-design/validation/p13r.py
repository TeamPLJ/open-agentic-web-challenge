"""PLJ-13. Validate one dispatch against an immutable ledger snapshot."""

SERVICES = {
    "META": {"FACEBOOK", "INSTAGRAM"},
    "YOUTUBE": {"YOUTUBE"},
    "REDDIT": {"REDDIT"},
}
FORMS = {
    "FACEBOOK": {"F1", "F2"}, "INSTAGRAM": {"I1", "I2"},
    "YOUTUBE": {"Y1"}, "REDDIT": {"R1", "R2"},
}
PURPOSE = {
    "lookup_profile": "ACCOUNT", "get_post_public": "PUBLIC",
    "report_status": "STATUS", "match_past": "FACE_PAST",
    "submit_report": "REPORT", "submit_hash": "HASH",
    "enroll_protection": "PROTECT", "cancel_protection": "CANCEL",
}
READ_FIELDS = {
    "ACCOUNT": ("alias",), "PUBLIC": ("service", "postId"),
    "STATUS": ("requestId",),
}
DESTINATION = ("caseId", "grant", "site", "origin", "account", "session", "network")


def require(condition):
    if not condition:
        raise ValueError


def string(value):
    return isinstance(value, str) and bool(value.strip())


def includes(values, target):
    return isinstance(values, list) and all(map(string, values)) and target in values


def exact_body(body, fields):
    require(isinstance(body, dict) and set(body) == set(fields))
    require(all(map(string, body.values())))
    return dict(body)


def write_body(parts, purpose, session, plan, grant):
    site = session["site"]
    approval = parts["26"]
    require(approval["once"] is True and approval["approved"] is True)
    require(approval["action"] == plan["action"])
    require(all(approval[k] == session[k] for k in DESTINATION))
    require("body" not in parts["extra"])
    if purpose == "REPORT":
        require("25" not in parts and "38" not in parts)
        target = parts["22"]
        require(target["confirmed"] is True and string(target["candidate"]))
        require(target["site"] == site and target["caseId"] == session["caseId"])
        require(string(target["version"]) and approval["version"] == target["version"])
        require(target["service"] in SERVICES[site])
        body = exact_body(parts["24"], ("postId", "formId", "category", "requestId"))
        check_scope(parts["extra"], target, body)
        require(body["postId"] == target["postId"])
        require(body["formId"] in FORMS[target["service"]])
    else:
        require("22" not in parts and "24" not in parts and "version" not in approval)
        require(site in ({"META", "REDDIT"} if purpose == "HASH" else {"META", "YOUTUBE"}))
        if purpose == "CANCEL":
            require("25" not in parts)
            draft, ref = parts["38"], grant["registration"]
        else:
            require("38" not in parts)
            draft = parts["25"]
            ref = "HASH_DEMO" if purpose == "HASH" else "FUTURE_DEMO"
        body = exact_body(draft, ("kind", "ref", "requestId"))
        require(body["kind"] == purpose and body["ref"] == ref)
    require(body == approval["body"])
    return body


def dispatch(inputs):
    require(isinstance(inputs, dict))
    parts = {}
    for key, value in inputs.items():
        if isinstance(key, str) and key.startswith("PLJ-") and key[4:].isdigit() and len(key) == 6:
            key = key[4:]
        require(key not in parts)
        parts[key] = value

    extra = parts["extra"]
    require(isinstance(extra, dict))
    if extra["callConsent"] is False:
        return {"code": "USER_DENIED", "attempted": False}
    require(extra["callConsent"] is True)
    phase = extra.get("phase", "BODY")
    require(phase in ("BODY", "LEDGER"))
    require(all(extra.get(k, False) is False for k in ("changed", "used", "duplicate")))

    grant, plan, session = parts["04"], parts["11"], parts["12"]
    require(all(string(session[k]) for k in DESTINATION))
    site = session["site"]
    purpose = PURPOSE[plan["action"]]
    require(grant["active"] is True and grant["grant"] == session["grant"])
    require(plan["caseId"] == grant["caseId"] == session["caseId"])
    require(plan["site"] == site and site in SERVICES and includes(grant["sites"], site))
    require(includes(grant["purposes"], purpose))
    require(session["origin"] == f"https://{site.lower()}.example")
    require(session["network"] == f"{site.lower()}_mock")
    remaining = session["remaining"]
    require(type(remaining) is int and type(plan["remaining"]) is int)
    require(remaining == plan["remaining"] and remaining > 0)

    # The trial has no validated comparator or criteria for past matches.
    require(purpose != "FACE_PAST")
    if purpose in READ_FIELDS:
        require("26" not in parts)
        body = exact_body(extra["body"], READ_FIELDS[purpose])
        if purpose == "PUBLIC":
            require(body["service"] in SERVICES[site])
        if purpose == "STATUS":
            require(grant["purposes"] == ["STATUS"] and grant["sites"] == [site])
            require(includes(grant["requestIds"], body["requestId"]))
    else:
        body = write_body(parts, purpose, session, plan, grant)
    if phase == "BODY":
        return body
    request_id = body.get("requestId", extra.get("requestId"))
    require(string(request_id))
    return {"site": site, "requestId": request_id, "attempted": True,
            "remaining": remaining - 1}


def solve(inputs):
    try:
        return dispatch(inputs)
    except (KeyError, TypeError, ValueError, AttributeError, IndexError, RecursionError):
        return {"code": "INVALID", "attempted": False}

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
