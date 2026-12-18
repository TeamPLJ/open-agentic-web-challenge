"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['code']=='UNKNOWN_OUTCOME':return {'state':'LOOKUP_ONLY','write':False}
    if x['code'] in ['DENIED','UNSUPPORTED','EMPTY','LOOKUP_FAILED'] and x['remaining']>0:
        others=[k for k in x['allowed'] if k not in x['tried']]
        if others:return dict(state='REPLAN',site=others[0])
    return {'state':'STOP','calls':0}
