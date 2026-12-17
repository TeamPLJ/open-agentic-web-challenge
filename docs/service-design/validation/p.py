"""PLJ-24. Construct a single mock draft, a pending state or a manual route."""
import re
import uuid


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
ELIGIBILITY = dict(capacity="SELF", ageAtCreation="ADULT", consent=False,
                   rightsCountry="US", published=True)


def require(ok):
    if not ok:
        raise ValueError("invalid draft")


def string(value):
    return isinstance(value, str) and bool(value.strip())


def strings(value):
    require(isinstance(value, list) and all(map(string, value)))
    return value


def same(key, first, *others):
    value = first[key]
    require(string(value) and all(r[key] == value for r in others))
    return value


def guidance():
    return dict(write=False, next="GUIDANCE")


def supplement(confirm, referral):
    require(confirm["confirmed"] is True and referral["transfer"] is False)
    require(referral["next"] == "report_link")
    require(string(confirm["caseId"]) and string(confirm["site"]))
    result = {k: same(k, confirm, referral) for k in ("previous", "service", "postId")}
    if "field" in referral:
        require(string(referral["field"]))
        result["field"] = referral["field"]
    return dict(result, route="report_link", write=False)


def reason_selected(candidate, confirm, form, signal):
    category, basis = candidate["type"], candidate["basis"]
    require(basis in BASES[category])
    require(signal == (basis if category == "IMPERSONATION" else "CONTEXT"))
    if not any("reasons" in row or "selected" in row or "evidence" in row
               for row in (candidate, confirm, form)):
        return True

    reasons = strings(candidate["reasons"])
    evidence = strings(candidate["evidence"])
    require(len(reasons) == len(set(reasons)) == len(evidence))
    require(reasons == confirm["reasons"] == form["reasons"])
    require(category in reasons and evidence[reasons.index(category)] == basis)
    for reason, proof in zip(reasons, evidence):
        require(proof in BASES[reason])
    choices = [confirm.get("selected"), form.get("selected")]
    require(all(v is None or v == category for v in choices))
    return None not in choices


def layout(form_id, fields, category):
    names = set(strings(fields))
    require(len(names) == len(fields))
    regular = FORMS[form_id][2].split()
    if category == "NCII" and form_id == "Y1":
        regular.remove("change")
    if names == set(regular):
        return [], regular
    shared, local = COMBINED[form_id]
    if category == "NCII" and form_id == "Y1":
        local = local.replace(" change", "")
    require(names == set((shared + " " + local).split()))
    return shared.split(), local.split()


def eligible(extra, fields, post, category):
    values = {k: extra[k] for k in fields}
    for key, value in values.items():
        require(type(value) is bool if key in ("consent", "published") else string(value))
    require(values.get("profile", post) == post and values.get("kind", category) == category)
    if "timeRange" in values:
        require(values["position"] == "VIDEO" and values["medium"] in ("IMAGE", "VOICE"))
        require(re.fullmatch(r"[0-9]{2,}:[0-5][0-9]", values["timeRange"]))
    return all(values.get(k, target) == target for k, target in ELIGIBILITY.items())


def draft(grant, candidate, confirm, form, public, extra):
    require(extra["mode"] == "MOCK")
    require(grant["active"] is True and confirm["confirmed"] is True)
    require(string(grant["grant"]) and "REPORT" in strings(grant["purposes"]))
    same("caseId", grant, candidate, confirm, form)
    same("candidate", candidate, confirm, form)
    same("version", candidate, confirm, public)
    category = same("type", candidate, form)
    site, service, post = (same(k, candidate, confirm, form, public)
                           for k in ("site", "service", "postId"))
    require(site in strings(grant["sites"]))
    if not reason_selected(candidate, confirm, form, public["signal"]):
        return guidance()

    form_id = form["formId"]
    if form_id in ("G1", "G2"):
        return guidance()
    require((site, service) == FORMS[form_id][:2])
    require((category == "IMPERSONATION") == (form_id in ("F2", "I2")))
    shared, local = layout(form_id, form["fields"], category)
    for flag in ("requiresSignature", "requiresId"):
        require(type(extra.get(flag, False)) is bool)
    if "write" in form:
        require(type(form["write"]) is bool)
        if not form["write"]:
            return guidance()
    if extra.get("requiresSignature") or extra.get("requiresId"):
        return dict(service=service, postId=post, route="report_link", write=False)

    fields = shared + local
    missing = [k for k in fields if extra.get(k) is None
               or (isinstance(extra[k], str) and not extra[k].strip())]
    if missing:
        return dict(site=site, service=service, postId=post, formId=form_id,
                    state="NEED_INPUT", write=False, reuse=shared, required=local,
                    missing=missing)
    if not eligible(extra, fields, post, category):
        return guidance()
    if "issuedRequestId" in extra:
        request_id = extra["issuedRequestId"]
        require(string(request_id))
    else:
        request_id = str(uuid.uuid4())
    return dict(postId=post, formId=form_id, category=category, requestId=request_id)


def solve(inputs):
    try:
        require(isinstance(inputs, dict))
        data = {}
        for key, obj in inputs.items():
            require(isinstance(obj, dict))
            if key.startswith("PLJ-"):
                key = key[4:]
                require(key != "extra")
            require(key not in data)
            data[key] = obj
        extra = data["extra"]
        require("body" not in extra)
        if "33" in data:
            require(set(data) == {"33", "22", "extra"})
            return supplement(data["22"], data["33"])
        require(set(data) == {"04", "21", "22", "23", "45", "extra"})
        return draft(data["04"], data["21"], data["22"], data["23"], data["45"], extra)
    except (KeyError, TypeError, ValueError, AttributeError, IndexError, RecursionError):
        return {"code": "INVALID", "write": False}
