"""Independent PLJ-24 draft construction. All responses are local JSON values."""
import re
import uuid


# Each variant has common fields followed by fields unique to the target.
FORMS = {
    "F2": ("META", "FACEBOOK", "displayName profile capacity"),
    "I2": ("META", "INSTAGRAM", "profile userName capacity"),
    "F1": ("META", "FACEBOOK", "consent kind ageAtCreation"),
    "I1": ("META", "INSTAGRAM", "subject relationship position"),
    "Y1": ("YOUTUBE", "YOUTUBE", "medium change position timeRange"),
    "R1": ("REDDIT", "REDDIT", "region violation position"),
    "R2": ("REDDIT", "REDDIT", "consent kind position"),
}
COMBINED = {
    "F1": ("capacity kind consent", "ageAtCreation"),
    "Y1": ("capacity description", "position medium change timeRange"),
    "R2": ("capacity kind consent description", "position rightsCountry published"),
}
BASES = {
    "IMPERSONATION": ("FALSE_BIO", "FALSE_ACCOUNT"),
    "NCII": ("NO_CONSENT",),
    "SYNTHETIC": ("CHANGE_DESCRIPTION",),
}
ELIGIBLE = {"capacity": "SELF", "ageAtCreation": "ADULT", "consent": False,
            "rightsCountry": "US", "published": True}


def require(ok):
    if not ok:
        raise ValueError("invalid input")


def string(value):
    return isinstance(value, str) and bool(value.strip())


def strings(values):
    require(isinstance(values, list) and all(map(string, values)))
    return values


def match(key, *sources):
    value = sources[0][key]
    require(string(value) and all(s[key] == value for s in sources[1:]))
    return value


def guidance():
    return {"write": False, "next": "GUIDANCE"}


def normalize(inputs):
    require(isinstance(inputs, dict))
    result = {}
    for key, value in inputs.items():
        name = key.removeprefix("PLJ-")
        require(name in ("04", "21", "22", "23", "33", "45") or key == "extra")
        require(name not in result and isinstance(value, dict))
        result[name] = value
    require("body" not in result["extra"])
    return result


def supplement(data):
    require(set(data) == {"22", "33", "extra"})
    selected, instruction = data["22"], data["33"]
    require(selected["confirmed"] is True and instruction["transfer"] is False)
    require(instruction["next"] == "report_link")
    require(string(selected["caseId"]) and string(selected["site"]))
    result = {key: match(key, selected, instruction)
              for key in ("previous", "service", "postId")}
    if "field" in instruction:
        result["field"] = match("field", instruction)
    return dict(result, route="report_link", write=False)


def check_reason(candidate, selected, form, clue):
    category = match("type", candidate, form)
    basis = candidate["basis"]
    require(basis in BASES[category])
    require(clue["signal"] == (basis if category == "IMPERSONATION" else "CONTEXT"))
    if ("evidence" in candidate or "selected" in selected or "selected" in form
            or any("reasons" in s for s in (candidate, selected, form))):
        reasons = strings(candidate["reasons"])
        evidence = strings(candidate["evidence"])
        require(reasons == selected["reasons"] == form["reasons"])
        require(len(reasons) == len(set(reasons)) == len(evidence))
        require(category in reasons and evidence[reasons.index(category)] == basis)
        for reason, proof in zip(reasons, evidence):
            require(proof in BASES[reason])
        choices = (selected.get("selected"), form.get("selected"))
        if None in choices:
            return None
        require(choices[0] == choices[1] == category)
    return category


def layout(form_id, site, service, category, fields):
    origin, platform, standard = FORMS[form_id]
    require((site, service) == (origin, platform))
    require((category == "IMPERSONATION") == (form_id in ("I2", "F2")))
    require(len(fields) == len(set(fields)))
    if form_id == "Y1" and category == "NCII":
        standard = standard.replace(" change", "")
    if set(fields) == set(standard.split()):
        return [], standard.split()
    shared, local = COMBINED[form_id]
    if form_id == "Y1" and category == "NCII":
        local = local.replace(" change", "")
    require(set(fields) == set(shared.split() + local.split()))
    return shared.split(), local.split()


def check_answers(keys, extra, category, post_id):
    eligible = True
    for key in keys:
        value = extra[key]
        if key in ("consent", "published"):
            require(type(value) is bool)
        else:
            require(string(value))
        if key in ELIGIBLE and value != ELIGIBLE[key]:
            eligible = False
        if key == "profile":
            require(value == post_id)
        if key == "kind":
            require(value == category)
        if key == "medium":
            require(value in ("IMAGE", "VOICE"))
        if key == "timeRange":
            require(extra["position"] == "VIDEO")
            require(re.fullmatch(r"[0-9]{2,}:[0-5][0-9]", value))
    return eligible


def draft(data):
    grant, candidate, selected, form, clue, extra = (
        data[k] for k in ("04", "21", "22", "23", "45", "extra"))
    require(extra["mode"] == "MOCK")
    require(grant["active"] is True and selected["confirmed"] is True)
    require(string(grant["grant"]) and "REPORT" in strings(grant["purposes"]))
    match("caseId", grant, candidate, selected, form)
    match("candidate", candidate, selected, form)
    match("version", candidate, selected, clue)
    sources = candidate, selected, form, clue
    site = match("site", *sources)
    require(site in strings(grant["sites"]))
    service = match("service", *sources)
    post_id = match("postId", *sources)
    category = check_reason(candidate, selected, form, clue)
    form_id = match("formId", form)
    fields = strings(form["fields"])
    if category is None or form_id in ("G1", "G2"):
        return guidance()
    reuse, required = layout(form_id, site, service, category, fields)
    flags = [extra.get(k, False) for k in ("requiresSignature", "requiresId")]
    require(all(type(v) is bool for v in flags))
    if any(flags):
        return dict(service=service, postId=post_id, route="report_link", write=False)
    keys = reuse + required
    missing = [k for k in keys if extra.get(k) is None or
               (isinstance(extra[k], str) and not extra[k].strip())]
    if missing:
        return dict(site=site, service=service, postId=post_id, formId=form_id,
                    state="NEED_INPUT", write=False, reuse=reuse,
                    required=required, missing=missing)
    if not check_answers(keys, extra, category, post_id):
        return guidance()
    request_id = (match("issuedRequestId", extra) if "issuedRequestId" in extra
                  else str(uuid.uuid4()))
    return dict(postId=post_id, formId=form_id, category=category, requestId=request_id)


def solve(inputs):
    try:
        data = normalize(inputs)
        return supplement(data) if "33" in data else draft(data)
    except (ValueError, TypeError, KeyError):
        return {"code": "INVALID", "write": False}
