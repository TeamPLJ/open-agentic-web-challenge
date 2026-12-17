"""Offline adapters for PLJ-23, 27, 28, 30, 31, 36 and the browser ledger.
Only synthetic examples. The receipt and card adapters exercise the report path.
"""
from copy import deepcopy
from threading import Lock
from uuid import uuid4


def check(condition):
    if not condition:
        raise ValueError("contract mismatch")


def text(value):
    return type(value) is str and bool(value.strip())


def keys(obj):
    result = {}
    for key, value in obj.items():
        name = key.removeprefix("PLJ-")
        check(name not in result and type(value) is dict)
        result[name] = value
    return result


def select(obj):
    row = keys(obj)
    case, clue, pick, x = (row[k] for k in ("02", "21", "22", "extra"))
    ident = ("caseId", "candidate", "site", "service", "postId", "version")
    check(all(text(clue[k]) and clue[k] == pick[k] for k in ident))
    reason, svc = clue["type"], clue["service"]
    check(case["caseId"] == clue["caseId"] and reason == case["type"])
    check(clue["site"] == ("META" if svc in ("FACEBOOK", "INSTAGRAM") else svc))
    out = {k: clue[k] for k in ident[:-1]}
    guidance = {"route": "GUIDANCE", "write": False}
    if not (pick["confirmed"] is True and x["supported"] is True and
            case["subject"] == "SELF_ADULT" and text(case["region"])):
        return guidance, []
    if "reasons" in clue or "reasons" in pick:
        check(clue["reasons"] == pick["reasons"])
        if not pick.get("selected"):
            return guidance, []
        check(reason == pick["selected"] and reason in pick["reasons"])
        out.update(selected=reason, reasons=list(pick["reasons"]))
    us = case["region"] == "US" and x.get("intimate") is True
    if reason == "IMPERSONATION":
        form = {"FACEBOOK": "F2", "INSTAGRAM": "I2"}.get(svc)
    elif reason in ("SYNTHETIC", "NCII"):
        form = {"FACEBOOK": "F1" if us else None, "INSTAGRAM": "I1",
                "YOUTUBE": "Y1", "REDDIT": "R2" if us else "R1" if case["region"] == "KR" else None}.get(svc)
    else:
        form = None
    if not form:
        return guidance, []
    change = " change" if reason == "SYNTHETIC" else ""
    local = {"F2": "displayName profile capacity", "I2": "profile userName capacity",
             "I1": "subject relationship position", "F1": "consent kind ageAtCreation",
             "R1": "region violation position", "R2": "consent kind position",
             "Y1": "medium" + change + " position timeRange"}[form]
    shared = ""
    if x.get("integrated") is True:
        shared, local = {"F1": ("capacity kind consent", "ageAtCreation"),
                         "Y1": ("capacity description", "position medium" + change + " timeRange"),
                         "R2": ("capacity kind consent description", "position rightsCountry published")
                         }.get(form, ("", local))
    return dict(out, type=reason, formId=form, fields=shared.split() + local.split()), shared.split()


def intake(obj):
    try:
        if "batch" not in obj["extra"]:
            return select(obj)[0]
        rows = obj["extra"]["batch"]
        check(set(obj) == {"extra"} and type(rows) is list and rows)
        targets, groups, seen, locations = [], {}, set(), set()
        for row in rows:
            source = row["source"]
            check(source["extra"]["integrated"] is True)
            form, shared = select(source)
            if "formId" not in form:
                return form
            who = form["candidate"]
            loc = tuple(form[k] for k in ("caseId", "site", "service", "postId"))
            check(who not in seen and loc not in locations)
            seen.add(who)
            locations.add(loc)
            scope = (form["caseId"], row["person"], row["purpose"], row["facts"], form["type"])
            check(all(text(v) for v in scope))
            targets.append({"PLJ-23": form, "extra": {"mode": "MOCK"}})
            answers = row["answers"]
            check(type(answers) is dict and set(answers) <= set(form["fields"]))
            for k in form["fields"]:
                group = scope + (k, None if k in shared else who)
                members, values = groups.setdefault(group, ([], []))
                members.append(len(targets)-1)
                value = answers.get(k)
                if value is None or isinstance(value, str) and not value.strip():
                    continue
                check(type(value) is bool if k in ("consent", "published") else text(value))
                check(not values or values[0] == value)
                values.append(value)
        questions = []
        for (*_, field, single), (members, values) in groups.items():
            if values:
                for i in members:
                    targets[i]["extra"][field] = values[0]
            else:
                questions.append(dict(field=field, candidates=[targets[i]["PLJ-23"]["candidate"]
                                                            for i in members]))
        return dict(questions=questions, targets=targets)
    except (KeyError, AttributeError, TypeError, ValueError):
        return {"code": "INVALID", "write": False}


def grant(obj):
    try:
        data = keys(obj)
        case, x = data["02"]["caseId"], data["extra"]
        check(text(case) and type(x["agree"]) is bool)
        if not x["agree"]:
            return dict(caseId=case, active=False)
        check(all(type(x[k]) is list and x[k] and all(map(text,x[k])) for k in ("sites","purposes")))
        sites, purposes = (list(dict.fromkeys(x[k])) for k in ("sites", "purposes"))
        check(set(sites) <= {"META","YOUTUBE","REDDIT"})
        check(set(purposes) <= set("ACCOUNT PUBLIC REPORT STATUS HASH FACE_PAST PROTECT NOTICE CANCEL".split()))
        out = dict(caseId=case, sites=sites, purposes=purposes, active=True)
        if purposes == ["STATUS"]:
            ids = x["requestIds"]
            check(len(sites)==1 and type(ids) is list and ids and all(map(text,ids)))
            out["requestIds"] = list(dict.fromkeys(ids))
        if set(purposes) & {"CANCEL","NOTICE"}:
            check(text(x["registration"]))
            out["registration"] = x["registration"]
        out["grant"] = x.get("issuedGrant",str(uuid4()))
        check(text(out["grant"]))
        return out
    except (KeyError, TypeError, AttributeError, ValueError):
        return dict(code="INVALID", write=False)


def status(obj):
    try:
        data = keys(obj)
        lost, grant, plan, session, x = (data[k] for k in ("28", "04", "11", "12", "extra"))
        if x["recheck"] is False:
            return dict(code="USER_DENIED", attempted=False)
        rid = lost["requestId"]
        ids = grant["requestIds"]
        check(x["recheck"] is True and grant["active"] is True and grant["purposes"] == ["STATUS"])
        check(type(ids) is list and all(map(text, ids)) and rid in ids)
        check(grant["sites"] == [lost["site"]] and session["site"] == plan["site"] == lost["site"])
        check(session["grant"] == grant["grant"] and session["caseId"] == grant["caseId"] == plan["caseId"])
        check(plan["action"] == "report_status")
        if any(type(r["remaining"]) is not int or r["remaining"] <= 0 for r in (plan, session)):
            return dict(code="OVER_BUDGET", attempted=False)
        check(plan["remaining"] == session["remaining"])
        return dict(requestId=rid)
    except (KeyError, TypeError, AttributeError, ValueError):
        return dict(code="INVALID", write=False)


def scope(target, reason, revision):
    return dict(candidate=target["candidate"], reason=reason, answerRevision=revision)


class Revisions:
    """Ephemeral snapshots of the *effective* inputs after question sharing."""
    def __init__(self):
        self.history = {}

    def observe(self, batch, targets):
        snapshots = {}
        rows = batch["extra"]["batch"]
        check(len(rows) == len(targets))
        for row, unit in zip(rows, targets):
            form = unit["PLJ-23"]
            pick = row["source"]["PLJ-22"]
            key = form["caseId"], form["candidate"]
            check(key == (pick["caseId"], pick["candidate"]))
            value = (unit, pick, row["person"], row["purpose"], row["facts"])
            prior, revision = self.history.get(key,(None,0))
            revision += int(prior != value)
            self.history[key] = (deepcopy(value), revision)
            snapshots[key[1]] = scope(form,form["type"],revision)
        return snapshots


class Ledger:
    """One in-memory tab. Snapshot inputs come from the tab, never the language model."""
    def __init__(self, budget):
        self.lock, self.left, self.entries, self.sent = Lock(), budget, {}, set()
        self.attempts = {}

    def remember(self, draft, frozen):
        with self.lock:
            rid = draft["requestId"]
            check(rid not in self.entries)
            self.entries[rid] = deepcopy((draft, frozen, None))

    def approve(self, solve, context, current):
        with self.lock:
            rid = context["PLJ-24"]["requestId"]
            draft, frozen, old = self.entries[rid]
            if old or draft != context["PLJ-24"] or rid in self.sent:
                return dict(approved=False, code="INVALID")
            args = deepcopy(context)
            args["extra"].update(draftScope=frozen, currentScope=current)
            result = solve(args)
            if result.get("approved") is True:
                self.entries[rid] = deepcopy((draft, frozen, result))
            return result

    def commit(self, solve, context, current, consent=True):
        with self.lock:
            rid = context["PLJ-24"]["requestId"]
            draft, frozen, approval = self.entries[rid]
            loc = (context["PLJ-12"]["site"], context["PLJ-22"]["service"], draft["postId"])
            if (not approval or draft != context["PLJ-24"] or loc in self.sent or
                    rid in self.sent or self.left <= 0 or self.left != context["PLJ-12"]["remaining"]):
                return dict(code="INVALID", attempted=False)
            args = deepcopy(context)
            args["PLJ-26"] = deepcopy(approval)
            args["extra"] = dict(callConsent=consent, draftScope=frozen, currentScope=current)
            body = solve(args)
            if body != draft:
                return body
            args["extra"]["phase"] = "LEDGER"
            attempt = solve(args)
            check(attempt.get("attempted") is True and attempt["remaining"] == self.left - 1)
            self.left -= 1
            self.attempts[rid] = deepcopy(attempt)
            self.sent.update((rid, loc))
            return body


class Inbox:
    def __init__(self):
        self.records = {}

    def receipt(self, site, body, catalog, owner="TEST"):
        check(set(body) == {"postId", "formId", "category", "requestId"})
        service = {"F1":"FACEBOOK", "F2":"FACEBOOK", "Y1":"YOUTUBE",
                   "I1":"INSTAGRAM", "I2":"INSTAGRAM", "R1":"REDDIT", "R2":"REDDIT"}[body["formId"]]
        check(site == ("META" if service in ("FACEBOOK","INSTAGRAM") else service))
        check(body["postId"] in catalog[service])
        rid = body["requestId"]
        key = (site, owner, "submit_report", rid)
        if key in self.records:
            check(self.records[key][0] == body)
            return deepcopy(self.records[key][1])
        value = dict(site=site, requestId=rid, service=service, postId=body["postId"],
                     code="PENDING", revision=1, receiptId="T-" + rid)
        self.records[key] = deepcopy((body, value))
        return value

    def lookup(self, site, request, owner="TEST"):
        key = (site, owner, "submit_report", request["requestId"])
        if key not in self.records:
            return dict(site=site, code="NOT_FOUND")
        return deepcopy(self.records[key][1])


def lost_reply(attempt, approval):
    check(attempt["attempted"] is True and approval["approved"] is True and approval["once"] is True)
    check(attempt["site"] == approval["site"] and attempt["requestId"] == approval["body"]["requestId"])
    return dict(site=attempt["site"], requestId=attempt["requestId"], code="UNKNOWN_OUTCOME")


def merge(card, response):
    check(response["code"] in ("PENDING", "UNKNOWN_OUTCOME"))
    pair = lambda item: (item["site"], item["requestId"])
    rows = {pair(entry): entry for entry in card["entries"]}
    if pair(response) not in rows or rows[pair(response)].get("revision",0) < response.get("revision",0):
        rows[pair(response)] = dict(response, next="STATUS" if response["code"] == "PENDING" else "STATUS_ONLY")
    waiting = [w for w in card["waiting"] if (w["service"], w["postId"]) !=
               (response.get("service"), response.get("postId"))]
    return dict(caseId=card["caseId"], entries=list(rows.values()), waiting=waiting, deletionVerified=False)
