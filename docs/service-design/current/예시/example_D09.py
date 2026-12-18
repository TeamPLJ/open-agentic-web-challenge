"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['candidate']!=x['basisFor'] or x['version']!=x['basisVersion']:return {'state':'HOLD'}
    rules={'FALSE_ACCOUNT':'IMPERSONATION','FALSE_BIO':'IMPERSONATION','NO_CONSENT':'NCII','CHANGE_DESCRIPTION':'SYNTHETIC'}
    reasons=list(dict.fromkeys(rules[b] for b in x['facts'] if b in rules))
    if 'types' in x:reasons=[t for t in reasons if t in x['types']]
    return dict(candidate=x['candidate'],version=x['version'],reasons=reasons) if reasons else {'state':'HOLD'}
