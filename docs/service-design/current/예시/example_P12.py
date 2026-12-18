"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if x['type'] not in x.get('types',[x['type']]) or not x['consented'] or x['purpose']!='PROTECT' or x['site'] not in ('SOCIAL','VIDEO') or not (x['type']=='SYNTHETIC' or x['type']=='IMPERSONATION' and x['site']=='SOCIAL'):return {'state':'STOP'}
    return dict(kind='PROTECT',ref=x['ref'],requestId=x['issued'])
