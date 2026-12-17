"""Run from an extracted v4 package with python3 -B validation/check.py."""
import base64, hashlib, json, re
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy as cp
import flow
from regression import names, root, read, run, fetch, outcome, canon


def schema(value):
    if isinstance(value,dict):
        return {k:schema(v) for k,v in value.items()}
    if isinstance(value,list):
        return [schema(value[0]) if value else "분기 규칙 참조"]
    return {str:"string",int:"integer",bool:"boolean",float:"number",type(None):"null"}[type(value)]


def verify(owner):
    folder = root / owner
    hand = folder / "handoff"
    dep = json.loads((folder / "contracts/dependencies.json").read_text())
    manifest = json.loads((hand / "manifest.json").read_text())
    inline = json.loads((hand / "downloads.js").read_text().split("const md=")[1].split(";const wire")[0])
    assert set(manifest) == set(dep["nodes"]) == set(inline)
    incoming = {(e["source"],e["target"]) for e in dep["edges"] if e["relation"] != "reference"}
    total = 0
    for key,meta in manifest.items():
        md = (folder/meta["file"]).read_bytes()
        assert base64.b64decode(inline[key]) == md and hashlib.sha256(md).hexdigest() == meta["sha256"]
        rows = read(owner,key)
        assert len(rows) == meta["tests"]
        base,types,*_ = [json.loads(block) for block in re.findall(
            r"```json\n(.*?)\n```",md.decode(),re.S)]
        assert base == {k:rows[0][k] for k in ("input","expected")}
        assert types == {"input":schema(base["input"]), "output":schema(base["expected"])}
        compile(re.search(r"```python\n(.*?)\n```",md.decode(),re.S)[1],"checker","exec")
        for row in rows:
            assert all((k,key) in incoming for k in row["input"] if k != "extra")
        total += len(rows)
    count = 0
    for ticket, fn in [("04", flow.grant), ("23", flow.intake), ("30", flow.status)]:
        for row in read(owner,"PLJ-"+ticket):
            assert canon(outcome(fn,row["input"])) == canon(row["expected"]), (ticket,row["name"])
            count += 1
    return len(manifest), total, count


def prepare(owner):
    seed = next(r for r in read(owner,"PLJ-23") if r["name"].startswith("같은 설명"))
    obj = cp(seed["input"])
    for i, row in enumerate(obj["extra"]["batch"]):
        for k,v in row["source"].items():
            if k!="extra":
                v["caseId"]="NEW"
            if k in ("PLJ-21","PLJ-22"):
                v["candidate"]="N"+str(i)
    return obj


def plans(s,site,action,remaining,auth):
    return {"PLJ-04":auth,
            "PLJ-11":dict(site=site,caseId="NEW",action=action,remaining=remaining),
            "PLJ-12":dict(site=site,caseId="NEW",grant=auth["grant"],session=s,account="TEST",
                          network=site.lower()+"_mock",origin="https://"+site.lower()+".example",
                          remaining=remaining)}


def make_draft(fn,row,unit):
    evidence = row["source"]["PLJ-21"]
    site = evidence["site"]
    auth = flow.grant({"PLJ-02":row["source"]["PLJ-02"],
                       "extra":dict(sites=[site],purposes=["REPORT"],agree=True)})
    signal = {k:evidence[k] for k in ("site","service","postId","version")}
    pick = row["source"]["PLJ-22"]
    body = fn({**unit,"PLJ-21":evidence,"PLJ-22":pick,"PLJ-45":dict(signal,signal="CONTEXT"),"PLJ-04":auth})
    return body,pick,auth


def restore(saved,inbox,known):
    restore_case = fetch("d32")
    opened = restore_case({"extra":dict(save=False,file=saved)})
    assert set(opened)=={"caseId","requests"} and opened["caseId"]=="NEW"
    for pair in opened["requests"]:
        assert set(pair)=={"site","requestId"}
        site,rid=pair["site"],pair["requestId"]
        auth=flow.grant({"PLJ-02":dict(caseId="NEW",type="SYNTHETIC",region="US",subject="SELF_ADULT"),
                         "extra":dict(agree=True,purposes=["STATUS"],requestIds=[rid],sites=[site])})
        ctx=plans("NEW-SESSION",site,"report_status",1,auth)
        result=flow.status({**ctx,"PLJ-28":known[rid],"extra":dict(recheck=True)})
        query=fetch("p13r")({**ctx,"extra":dict(body=result,callConsent=True)})
        assert query=={"requestId":rid}
        assert inbox.lookup(site,query,"OTHER")["code"]=="NOT_FOUND"
        yield inbox.lookup(site,query)


def journey(team,owner,variant):
    batch=prepare(owner)
    rows=batch["extra"]["batch"]
    sign,dispatch,draft,save=map(fetch,("g26r","p13r",team,"d32"))
    ledger=flow.Ledger(3)
    inbox=flow.Inbox()
    card=dict(caseId="NEW",entries=[],waiting=[],deletionVerified=False)
    catalog=read(owner,"PLJ-27")[0]["input"]["PLJ-14"]["byService"]
    result=flow.intake(batch)
    assert result["questions"]==[dict(field="description",candidates=["N0","N1","N2"]),
                                 dict(field="timeRange",candidates=["N1"])]
    if variant in ("person","purpose","facts","caseId","reorder"):
        if variant=="caseId":
            for k,v in rows[1]["source"].items():
                if k!="extra":v["caseId"]="OTHER"
        elif variant=="reorder":
            rows.reverse()
            assert flow.intake(batch)["questions"][0]["candidates"]==["N2","N1","N0"]
            return
        else:
            rows[1][variant]="OTHER"
        rows[0]["answers"]["description"]="따로 입력"
        assert flow.intake(batch)["questions"]==[dict(field=k,candidates=["N1"]) for k in ("capacity","description","timeRange")]
        return
    rows[0]["answers"]["description"]="피해 설명"
    targets=flow.intake(batch)["targets"]
    book=flow.Revisions()
    scopes=book.observe(batch,targets)
    if variant=="selective":
        rows[0]["answers"]["timeRange"]="01:14"
        changed=book.observe(batch,flow.intake(batch)["targets"])
        assert [s["answerRevision"] for s in changed.values()]==[2,1,1]
        rows[0]["answers"]["timeRange"]="00:10"
        changed=book.observe(batch,flow.intake(batch)["targets"])
        assert [s["answerRevision"] for s in changed.values()]==[3,1,1]
        rows[0]["answers"]["description"]="수정"
        changed=book.observe(batch,flow.intake(batch)["targets"])
        assert [s["answerRevision"] for s in changed.values()]==[4,2,2]
        return
    assert [q["extra"]["description"] for q in targets]==["피해 설명"]*3
    missing,_,_=make_draft(draft,rows[1],targets[1])
    assert missing["missing"]==["timeRange"] and missing["write"] is False and "requestId" not in missing
    card["waiting"].append({k:missing[k] for k in ("site","service","postId","state","missing")})
    known={}
    for i in (0,2,1):
        if i==1:
            assert len(card["entries"])==2 and len(card["waiting"])==1 and ledger.left==1
            partial=save({"PLJ-31":card,"extra":dict(save=True,version=1)})
            assert len(partial["requests"])==2
            rows[1]["answers"]["timeRange"]="01:08"
            targets=flow.intake(batch)["targets"]
            scopes=book.observe(batch,targets)
        body,pick,auth=make_draft(draft,rows[i],targets[i])
        assert set(body)=={"category","postId","formId","requestId"}
        site,rid=pick["site"],body["requestId"]
        current=scopes[pick["candidate"]]
        ledger.remember(body,current)
        ctx=plans("S"+str(i),site,"submit_report",ledger.left,auth)
        ctx.update({"PLJ-22":pick,"PLJ-24":body,"extra":dict(consent="ONCE",version=pick["version"])})
        assert ledger.commit(dispatch,ctx,current)["attempted"] is False
        approved=ledger.approve(sign,ctx,current)
        assert approved["approved"] is True
        if variant in ("revoked","changed","reason","candidate","decline"):
            if variant=="revoked":auth["active"]=False
            if variant=="changed":
                rows[0]["answers"]["description"]="수정"
                current=book.observe(batch,flow.intake(batch)["targets"])[pick["candidate"]]
            if variant=="reason":pick.update(reasons=["SYNTHETIC","NCII"],selected="NCII")
            if variant=="candidate":pick["candidate"]="replacement"
            assert ledger.commit(dispatch,ctx,current,variant!="decline")["attempted"] is False
            assert ledger.left==3 and not ledger.sent
            return
        with ThreadPoolExecutor(2) as pool:
            replies=list(pool.map(lambda _:ledger.commit(dispatch,ctx,current),range(2)))
        assert replies.count(body)==1 and sum(r.get("attempted") is False for r in replies)==1
        if variant!="before":
            receipt=inbox.receipt(site,body,catalog)
            assert inbox.receipt(site,body,catalog)==receipt
        if variant in ("before","after"):
            known[rid]=flow.lost_reply(ledger.attempts[rid],approved)
            card=flow.merge(card,known[rid])
            saved=save({"PLJ-31":card,"extra":dict(save=True,version=1)})
            response,=restore(saved,inbox,known)
            assert response["code"]==("NOT_FOUND" if variant=="before" else "PENDING")
            assert ledger.commit(dispatch,ctx,current)["attempted"] is False
            retry=dict(body,requestId="RETRY")
            ledger.remember(retry,current)
            ctx["PLJ-24"]=retry
            ctx["PLJ-11"]["remaining"]=ctx["PLJ-12"]["remaining"]=ledger.left
            if ledger.approve(sign,ctx,current)["approved"]:
                assert ledger.commit(dispatch,ctx,current)["attempted"] is False
            assert len(ledger.attempts)==1
            return
        card=flow.merge(card,receipt)
        known[rid]=receipt
    assert not card["waiting"] and len(card["entries"])==3 and ledger.left==0
    saved=save({"PLJ-31":card,"extra":dict(save=True,version=1)})
    assert len(saved["requests"])==3
    assert list(restore(saved,inbox,known))==list(known.values())

if __name__=="__main__":
    if not __debug__:
        raise RuntimeError("Run without -O")
    run()
    variants="normal before after revoked changed reason candidate decline person purpose facts caseId reorder selective".split()
    for team,owner in zip("gpd",names):
        print(owner,"specs, embedded cases, 04/23/30 passed",*verify(owner))
        for variant in variants:
            journey(team,owner,variant)
        print(owner,"journeys passed",len(variants))
