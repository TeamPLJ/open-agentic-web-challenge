"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    result=[]; asked={}
    keys=[(r['caseId'],r['person'],r['target']) for r in x['targets']]
    if len(keys)!=len(set(keys)):return dict(state='CONFLICT',field='target')
    for r in x['targets']:
        values={}; missing=[]
        for key in r['common']+r['local']:
            scope=(r['caseId'],r['person'],r['purpose'],r['facts'],r['type'],key) if key in r['common'] else (r['caseId'],r['person'],r['purpose'],r['facts'],r['type'],r['target'],key)
            value=r['answers'].get(key)
            if value is None or (isinstance(value,str) and not value.strip()):continue
            if scope in asked and asked[scope]!=value:return {'state':'CONFLICT','field':key}
            asked[scope]=value
    questions={}
    for r in x['targets']:
        values={}; missing=[]
        for key in r['common']+r['local']:
            scope=(r['caseId'],r['person'],r['purpose'],r['facts'],r['type'],key) if key in r['common'] else (r['caseId'],r['person'],r['purpose'],r['facts'],r['type'],r['target'],key)
            if scope not in asked:
                missing.append(key); questions.setdefault(scope,[]).append(r['target'])
            else:values[key]=asked[scope]
        old=x.get('previous',{}).get(r['target'])
        version=1 if not old else old['answerVersion']+int(old['answers']!=values or old['missing']!=missing or old.get('type')!=r['type'])
        result.append(dict(target=r['target'],type=r['type'],answers=values,missing=missing,answerVersion=version))
    return dict(targets=result,questions=[dict(field=k[-1],targets=v) for k,v in questions.items()])
