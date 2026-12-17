"""PLJ-24. Validate one mock report or a request for manual follow-up."""
import re
from uuid import uuid4

# Each pair is (reusable fields, target fields) in display order.
FORMS = {
    "F2": ("FACEBOOK", [("", "displayName profile capacity")]),
    "I2": ("INSTAGRAM", [("", "profile userName capacity")]),
    "F1": ("FACEBOOK", [("", "consent kind ageAtCreation"),
                         ("capacity kind consent", "ageAtCreation")]),
    "I1": ("INSTAGRAM", [("", "subject relationship position")]),
    "Y1": ("YOUTUBE", [("", "medium change position timeRange"),
                       ("capacity description", "position medium change timeRange")]),
    "R1": ("REDDIT", [("", "region violation position")]),
    "R2": ("REDDIT", [("", "consent kind position"),
                      ("capacity kind consent description", "position rightsCountry published")]),
}
SITES = {"FACEBOOK": "META", "INSTAGRAM": "META", "REDDIT": "REDDIT", "YOUTUBE": "YOUTUBE"}
BASIS = {"IMPERSONATION": ("FALSE_BIO", "FALSE_ACCOUNT"),
         "SYNTHETIC": ("CHANGE_DESCRIPTION",), "NCII": ("NO_CONSENT",)}
ELIGIBLE = {"ageAtCreation": "ADULT", "capacity": "SELF", "consent": False,
            "rightsCountry": "US", "published": True}


def require(valid):
    if not valid:
        raise ValueError


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def strings(values):
    require(isinstance(values, list) and all(map(nonempty, values)))
    return values


def same(key, *items):
    value = items[0][key]
    require(nonempty(value) and all(item[key] == value for item in items[1:]))
    return value


def guidance():
    return {"write": False, "next": "GUIDANCE"}


def link(service, post):
    return {"service": service, "postId": post, "route": "report_link", "write": False}


def supplement(confirm, follow):
    require(follow["next"] == "report_link" and follow["transfer"] is False)
    require(confirm["confirmed"] is True and nonempty(confirm["caseId"]))
    service = same("service", confirm, follow)
    require(SITES[service] == confirm["site"])
    output = link(service, same("postId", confirm, follow))
    output["previous"] = same("previous", confirm, follow)
    if "field" in follow:
        require(nonempty(follow["field"]))
        output["field"] = follow["field"]
    return output


def check_reasons(candidate, confirm, form, clue, category):
    basis = candidate["basis"]
    require(basis in BASIS[category])
    require(clue["signal"] == (basis if category == "IMPERSONATION" else "CONTEXT"))
    if not ("evidence" in candidate or "selected" in confirm or "selected" in form
            or any("reasons" in item for item in (candidate, confirm, form))):
        return True

    reasons = strings(candidate["reasons"])
    evidence = strings(candidate["evidence"])
    require(reasons == confirm["reasons"] == form["reasons"])
    require(len(set(reasons)) == len(reasons) == len(evidence) and category in reasons)
    require(all(proof in BASIS[reason] for reason, proof in zip(reasons, evidence)))
    require(evidence[reasons.index(category)] == basis)
    for item in (confirm, form):
        choice = item.get("selected")
        if choice is not None:
            require(choice == category)
    return confirm.get("selected") is not None and form.get("selected") is not None


def layout(form, service, site, category):
    expected_service, variants = FORMS[form["formId"]]
    require(service == expected_service and SITES[service] == site)
    require((category == "IMPERSONATION") == (form["formId"] in ("F2", "I2")))
    fields = strings(form["fields"])
    for common, local in variants:
        reuse, required = common.split(), local.split()
        if form["formId"] == "Y1" and category == "NCII":
            required.remove("change")
        if sorted(fields) == sorted(reuse + required):
            return reuse, required
    raise ValueError


def check_answers(answers, fields, post, category):
    eligible = True
    for key in fields:
        value = answers[key]
        if key in ("consent", "published"):
            require(type(value) is bool)
        else:
            require(nonempty(value))
        if key in ELIGIBLE and value != ELIGIBLE[key]:
            eligible = False
    if "profile" in fields:
        require(answers["profile"] == post)
    if "kind" in fields:
        require(answers["kind"] == category)
    if "timeRange" in fields:
        require(answers["position"] == "VIDEO" and answers["medium"] in ("IMAGE", "VOICE"))
        require(re.fullmatch(r"[0-9]{2,}:[0-5][0-9]", answers["timeRange"]))
    return eligible


def draft(grant, candidate, confirm, form, clue, extra):
    require(extra["mode"] == "MOCK")
    require(grant["active"] is True and confirm["confirmed"] is True)
    require(nonempty(grant["grant"]) and "REPORT" in strings(grant["purposes"]))
    same("caseId", grant, candidate, confirm, form)
    same("candidate", candidate, confirm, form)
    same("version", candidate, confirm, clue)
    site = same("site", candidate, confirm, form, clue)
    require(site in strings(grant["sites"]))
    service = same("service", candidate, confirm, form, clue)
    post = same("postId", candidate, confirm, form, clue)
    category = same("type", candidate, form)
    if not check_reasons(candidate, confirm, form, clue, category):
        return guidance()

    form_id = form["formId"]
    if form_id in ("G1", "G2"):
        strings(form["fields"])
        return guidance()
    reuse, required = layout(form, service, site, category)
    flags = [extra.get(key, False) for key in ("requiresSignature", "requiresId")]
    require(all(type(flag) is bool for flag in flags))
    if any(flags):
        return link(service, post)

    fields = reuse + required
    missing = [key for key in fields if extra.get(key) is None or
               (isinstance(extra[key], str) and not extra[key].strip())]
    if missing:
        return {"site": site, "service": service, "postId": post, "formId": form_id,
                "write": False, "state": "NEED_INPUT", "reuse": reuse,
                "required": required, "missing": missing}
    if not check_answers(extra, fields, post, category):
        return guidance()
    if "issuedRequestId" in extra:
        request_id = extra["issuedRequestId"]
        require(nonempty(request_id))
    else:
        request_id = str(uuid4())
    return {"postId": post, "formId": form_id, "category": category, "requestId": request_id}


def solve(inputs):
    try:
        require(isinstance(inputs, dict))
        items = {}
        for key, value in inputs.items():
            require(isinstance(key, str) and isinstance(value, dict))
            name = key[4:] if re.fullmatch(r"PLJ-[0-9]{2}", key) else key
            require(name not in items)
            items[name] = value
        extra = items["extra"]
        require("body" not in extra)
        if "33" in items:
            require(set(items) == {"22", "33", "extra"})
            return supplement(items["22"], items["33"])
        require(set(items) == {"04", "21", "22", "23", "45", "extra"})
        return draft(items["04"], items["21"], items["22"], items["23"], items["45"], extra)
    except (KeyError, ValueError, TypeError, OSError):
        return {"code": "INVALID", "write": False}
