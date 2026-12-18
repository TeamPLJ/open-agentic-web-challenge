"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['subject']!='SELF_ADULT' or x['region'] not in ('US','KR'):return {'state':'GUIDANCE','calls':0}
    types=x.get('types',[x['type']])
    if not types or x['type'] not in types or set(types)-{'NCII','SYNTHETIC','IMPERSONATION'}:return {'state':'GUIDANCE','calls':0}
    return dict({k:x[k] for k in ('caseId','type','subject','region','clue')},types=list(dict.fromkeys(types)),intimate=x.get('intimate') if type(x.get('intimate')) is bool else None)
