"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    rows=deepcopy(x['targets'])
    for r in rows:
        if 'evidenceVersion' in r:r['evidence']=[r.get('facts'),r.get('evidenceVersion'),r.get('version')]
    if any(not isinstance(r.get('facts'),str) or not r['facts'].strip() or not r.get('person') or not r.get('purpose') for r in rows):return {'state':'HOLD'}
    if len({(r['caseId'],r['person'],r['target']) for r in rows})!=len(rows):return {'state':'CONFLICT','field':'target'}
    x=dict(x,targets=rows)
    groups={}
    for r in rows:groups.setdefault((r['caseId'],r['person'],r['purpose'],r['facts'],r.get('evidenceVersion'),r['type']),[]).append(r)
    if len(groups)>1:
        merged=dict(targets=[],questions=[])
        for batch in groups.values():
            piece=solve(dict(x,targets=batch))
            if 'state' in piece:
                merged.setdefault('blocked',[]).extend(r['target'] for r in batch)
            else:
                for k in ('targets','questions'):merged[k].extend(piece[k])
        return merged
    result=[]; asked={}
    keys=[(r['caseId'],r['person'],r['target']) for r in x['targets']]
    if len(keys)!=len(set(keys)):return dict(state='CONFLICT',field='target')
    for r in x['targets']:
        values={}; missing=[]
        for key in r['common']+r['local']:
            scope=(r['caseId'],r['person'],r['purpose'],r['facts'],r.get('evidenceVersion'),r['type'],key) if key in r['common'] else (r['caseId'],r['person'],r['purpose'],r['facts'],r.get('evidenceVersion'),r['type'],r['target'],key)
            value=r['answers'].get(key)
            if value is None or (isinstance(value,str) and not value.strip()):continue
            if scope in asked and asked[scope]!=value:return {'state':'CONFLICT','field':key}
            asked[scope]=value
    questions={}
    for r in x['targets']:
        values={}; missing=[]
        for key in r['common']+r['local']:
            scope=(r['caseId'],r['person'],r['purpose'],r['facts'],r.get('evidenceVersion'),r['type'],key) if key in r['common'] else (r['caseId'],r['person'],r['purpose'],r['facts'],r.get('evidenceVersion'),r['type'],r['target'],key)
            if scope not in asked:
                missing.append(key); questions.setdefault(scope,[]).append(r['target'])
            else:values[key]=asked[scope]
        old=x.get('previous',{}).get(r['target'])
        version=1 if not old else old['answerVersion']+int(old['answers']!=values or old['missing']!=missing or old.get('type')!=r['type'] or old.get('evidence')!=r.get('evidence'))
        result.append(dict(**({'evidence':r['evidence']} if 'evidence' in r else {}),target=r['target'],type=r['type'],answers=values,missing=missing,answerVersion=version))
    return dict(targets=result,questions=[dict(field=k[-1],targets=v) for k,v in questions.items()])
